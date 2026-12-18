import { getWorldTree, saveWorldTree } from './storage.js';
import { createTreeBackup } from './splitManager.js';

const SUMMARY_SYSTEM_PROMPT = `你是世界书索引整理专家。请把用户给你的设定条目或分块浓缩成**一句极短的备注**，供 AI 在检索时一眼判断定位与该不该展开。

严格遵守以下规则：
1. 长度控制在 15~32 个中文字之间，绝对不超过 38 字，只输出这一句话。
2. 禁止在开头重复条目名称或块名称（比如叫「巽州」，绝对不要写「巽州：……」），不要引号、不要前缀（禁止写"本条目介绍了"、"该块说明了"）、不要换行、不要任何 Markdown 或 {{char}}/{{user}} 宏。
3. **优先用现实世界类比来写**，让人/AI 扫一眼就秒懂定位和气质：
   - 交通/物品类比示例：「这个世界的高铁，连接五大主城」「类似带草药味的黄酒，工人常喝」
   - 地理/城市类比示例：「类似赛博不夜城+政治中枢，九州技术与权力的中心」「类似西南丝绸之路丹霞商道门户」
   - 人物类比示例：「长安城警局局长，铁面无私的律法守望者」「表面温柔秘书，实为暗线情报头子」
4. 信息密度高、准确不瞎编，只提炼最核心的定位、功能或剧情作用。`;

function buildExtraThinkingParams(config) {
  if (config.toolThinkingMode === 'low') return { reasoning_effort: 'low' };
  if (config.toolThinkingMode === 'disabled') {
    try {
      const parsed = JSON.parse(config.disableThinkingParamsJson || '{}');
      if (parsed && typeof parsed === 'object') return parsed;
    } catch {
      return { thinking: { type: 'disabled' } };
    }
  }
  return {};
}

async function generateOneSummary({ config, model, labelPath, nameToStrip, contentText, aliases = [] }) {
  const endpoint = `${config.apiBaseUrl.replace(/\/+$/, '')}/chat/completions`;
  const snippet = String(contentText || '').slice(0, 2500);
  const aliasStr = aliases.slice(0, 8).join('、');

  const userText = [
    `位置：${labelPath}`,
    aliasStr ? `别名：${aliasStr}` : '',
    `正文内容：\n${snippet}`,
  ]
    .filter(Boolean)
    .join('\n');

  const body = {
    model,
    messages: [
      { role: 'system', content: SUMMARY_SYSTEM_PROMPT },
      { role: 'user', content: userText },
    ],
    temperature: 0.3,
    max_tokens: 100,
    stream: false,
    ...buildExtraThinkingParams(config),
  };

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.apiKey}`,
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`HTTP ${res.status}: ${errText.slice(0, 160)}`);
  }

  const json = await res.json();
  let raw = String(json.choices?.[0]?.message?.content || '').trim();
  const escapedName = String(nameToStrip || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  raw = raw
    .replace(/^["'「『【]+|["'」』】]+$/g, '')
    .replace(/\s+/g, ' ')
    .replace(/^(本条目|该条目|该块|该角色|该地点|概述|备注)[:：]\s*/i, '')
    .replace(new RegExp(`^${escapedName}\\s*[:：—\\-|]\\s*`, 'i'), '')
    .trim();

  if (!raw) throw new Error('模型返回空备注');
  return raw.length > 48 ? raw.slice(0, 48) : raw;
}

function needsSummary(obj, forceAll) {
  if (forceAll) return true;
  if (obj.summaryGenerated) return false;
  const s = String(obj.summary || '').trim();
  if (!s) return true;
  if (s.endsWith('…') || s.endsWith('...')) return true;
  if (s.length > 48) return true;
  if (/\{\{[^}]+\}\}/.test(s)) return true;
  return false;
}

/**
 * Batch generate BOTH entry-level short summaries AND block-level summaries.
 */
export async function handleBatchGenerateSummaries(req, res, { config }) {
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');

  const send = (obj) => {
    if (!res.writableEnded) res.write(`data: ${JSON.stringify(obj)}\n\n`);
  };

  try {
    if (!config.apiKey) {
      throw new Error('请先在左侧填写上游 API Key 并保存');
    }
    const model = req.body?.model || config.defaultModel;
    if (!model) {
      throw new Error('请先在左侧选择或填写默认模型名称');
    }

    const branchId = req.body?.branchId || '';
    const forceAll = Boolean(req.body?.forceAll);
    const includeBlocks = req.body?.includeBlocks !== false;
    const concurrency = Math.min(6, Math.max(1, Number(req.body?.concurrency) || 4));

    const tree = getWorldTree();
    const tasks = [];

    for (const branch of tree.branches || []) {
      if (branchId && branch.id !== branchId) continue;
      for (const node of branch.nodes || []) {
        if (needsSummary(node, forceAll)) {
          tasks.push({
            kind: 'entry',
            labelPath: `${branch.name}/${node.name}`,
            nameToStrip: node.name,
            target: node,
            contentText: node.content,
            aliases: node.aliases || [],
          });
        }
        if (includeBlocks && Array.isArray(node.blocks)) {
          for (const blk of node.blocks) {
            if (needsSummary(blk, forceAll)) {
              tasks.push({
                kind: 'block',
                labelPath: `${branch.name}/${node.name}#${blk.title}`,
                nameToStrip: blk.title,
                target: blk,
                contentText: blk.content,
                aliases: [],
              });
            }
          }
        }
      }
    }

    const total = tasks.length;
    if (total > 0) {
      // M4: Always snapshot before batch-overwriting summaries
      createTreeBackup('批量生成类比备注前自动保护');
    }
    send({ type: 'start', total, model });

    if (total === 0) {
      send({ type: 'done', completed: 0, failed: 0, total: 0 });
      return res.end();
    }

    let cursor = 0;
    let completed = 0;
    let failed = 0;
    let aborted = false;
    let dirty = false;
    let saveTimer = null;

    const flushSave = () => {
      if (saveTimer) {
        clearTimeout(saveTimer);
        saveTimer = null;
      }
      if (!dirty) return;
      dirty = false;
      saveWorldTree(tree);
    };

    const scheduleSave = () => {
      dirty = true;
      if (!saveTimer) {
        saveTimer = setTimeout(flushSave, 1500);
      }
    };

    res.on('close', () => {
      if (!res.writableEnded) aborted = true;
    });

    const worker = async () => {
      while (!aborted) {
        const idx = cursor++;
        if (idx >= tasks.length) break;
        const t = tasks[idx];

        try {
          const summary = await generateOneSummary({
            config,
            model,
            labelPath: t.labelPath,
            nameToStrip: t.nameToStrip,
            contentText: t.contentText,
            aliases: t.aliases,
          });
          t.target.summary = summary;
          t.target.summaryGenerated = true;
          completed += 1;
          scheduleSave();
          send({
            type: 'progress',
            completed,
            failed,
            total,
            path: t.labelPath,
            summary,
          });
        } catch (err) {
          failed += 1;
          send({
            type: 'item_error',
            completed,
            failed,
            total,
            path: t.labelPath,
            error: err.message,
          });
        }
      }
    };

    try {
      await Promise.all(Array.from({ length: Math.min(concurrency, total) }, () => worker()));
    } finally {
      flushSave();
    }
    send({ type: 'done', completed, failed, total });
  } catch (err) {
    send({ type: 'error', message: err.message || '批量生成失败' });
  } finally {
    if (!res.writableEnded) res.end();
  }
}
