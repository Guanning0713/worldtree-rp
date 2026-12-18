import fs from 'fs';
import path from 'path';
import { DATA_DIR, getWorldTree, readJson, saveWorldTree, writeJson } from './storage.js';
import { splitEntryIntoBlocks } from './blockSplitter.js';

export const BACKUPS_DIR = path.join(DATA_DIR, 'worldtree', 'backups');
fs.mkdirSync(BACKUPS_DIR, { recursive: true });

const MAX_BACKUPS = 25;

/**
 * Create a timestamped snapshot of tree.json before any destructive/batch split operation.
 */
export function createTreeBackup(reason = '手动备份') {
  const tree = getWorldTree();
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  const id = `bak_${stamp}_${Math.random().toString(36).slice(2, 6)}`;
  const filePath = path.join(BACKUPS_DIR, `${id}.json`);

  let nodeCount = 0;
  let blockCount = 0;
  for (const b of tree.branches || []) {
    for (const n of b.nodes || []) {
      nodeCount += 1;
      blockCount += Array.isArray(n.blocks) ? n.blocks.length : 0;
    }
  }

  const meta = {
    id,
    createdAt: now.toISOString(),
    displayTime: now.toLocaleString('zh-CN', { hour12: false }),
    reason,
    nodeCount,
    blockCount,
  };

  writeJson(filePath, { ...meta, tree });
  writeJson(path.join(BACKUPS_DIR, `${id}.meta.json`), meta);

  // Prune oldest backups beyond MAX_BACKUPS (including paired .meta.json files)
  const all = listTreeBackups();
  if (all.length > MAX_BACKUPS) {
    for (const old of all.slice(MAX_BACKUPS)) {
      for (const fName of [`${old.id}.json`, `${old.id}.meta.json`]) {
        try {
          const p = path.join(BACKUPS_DIR, fName);
          if (fs.existsSync(p)) fs.unlinkSync(p);
        } catch {
          // ignore
        }
      }
    }
  }

  return { id, reason, nodeCount, blockCount };
}

export function listTreeBackups() {
  if (!fs.existsSync(BACKUPS_DIR)) return [];
  return fs
    .readdirSync(BACKUPS_DIR)
    .filter((f) => f.endsWith('.json') && !f.endsWith('.meta.json'))
    .map((f) => {
      const id = path.basename(f, '.json');
      const metaPath = path.join(BACKUPS_DIR, `${id}.meta.json`);
      const data = fs.existsSync(metaPath)
        ? readJson(metaPath, null)
        : readJson(path.join(BACKUPS_DIR, f), null);
      if (!data) return null;
      return {
        id: data.id || id,
        createdAt: data.createdAt || '',
        displayTime: data.displayTime || '',
        reason: data.reason || '自动备份',
        nodeCount: data.nodeCount || 0,
        blockCount: data.blockCount || 0,
      };
    })
    .filter(Boolean)
    .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
}

export function restoreTreeBackup(backupId) {
  const safeId = String(backupId || '').replace(/[^a-zA-Z0-9_-]/g, '');
  const filePath = path.join(BACKUPS_DIR, `${safeId}.json`);
  if (!fs.existsSync(filePath)) {
    throw new Error(`找不到备份文件: ${safeId}`);
  }
  const snap = readJson(filePath, null);
  if (
    !snap?.tree ||
    !Array.isArray(snap.tree.branches) ||
    snap.tree.branches.length === 0 ||
    snap.tree.branches.some((b) => !b || typeof b !== 'object' || !Array.isArray(b.nodes))
  ) {
    throw new Error('备份文件已损坏或不包含有效枝干，已拒绝还原以防清库');
  }

  // Auto-backup current state before restoring, so restore itself is reversible!
  createTreeBackup(`还原 ${safeId} 前自动保护`);
  saveWorldTree(snap.tree);
  return snap.tree;
}

// ============================================================
// AI Semantic Block Splitting (Anchor-based & Structured YAML Rules)
// ============================================================

const AI_ANCHOR_SPLIT_PROMPT = `你是世界书结构化切块专家。
任务：阅读用户的设定条目，根据实际内容的主题逻辑，把它划分成 3~12 个语义独立的分块（不套死板模板，相关内容归为一块），并为每一块写一句短概括。

严格要求：
1. 必须输出合法 JSON（不要 markdown 代码块，不要解释文字），格式如下：
{"shortSummary":"条目级一句话类比短概括(15-32字)","blocks":[{"title":"块名称(2-10字中文)","summary":"该块的一句话类比短概括(15-30字，不重复块名)","startSnippet":"该块在原文中开头的12到20个连续原字符(必须与原文逐字完全一致)"}]}
2. 必须覆盖整条设定从头到尾的所有内容，startSnippet 按原文先后顺序排列，第一块的 startSnippet 必须是原文最开头。
3. 严禁改写或编造原文，只做切分点定位与短概括提炼。`;

const AI_YAML_ORGANIZE_PROMPT = `你是世界书结构化整理专家（遵循中文 YAML 规范）。
任务：把杂乱无章的设定散文，整理成清晰的中文 YAML 分块结构，方便按块检索。

严格遵守以下整理原则：
1. 【绝对保真】不改写用户的核心设定、不添加新设定、不删减任何原始细节，只做结构化归类与格式整理。
2. 【灵活分类】根据实际内容逻辑划分 3~10 个一级中文主题块（如 基本信息 / 外貌气质 / 社会与势力 / 核心能力 等），不套死板模板。
3. 【YAML 中文规范】使用中文键名、冒号后空格、2 空格缩进、列表项用 \`-\`、不用引号包裹内容。
4. 必须输出合法 JSON（不要 markdown 代码块，不要额外解释），格式如下：
{"shortSummary":"条目级一句话类比短概括(15-32字)","blocks":[{"title":"一级主题块名","summary":"该块的一句话类比短概括(15-30字)","content":"该块整理后的干净中文YAML全文"}]}`;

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

function parseJsonFromLlm(rawText) {
  const cleaned = String(rawText || '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) {
      return JSON.parse(cleaned.slice(start, end + 1));
    }
    throw new Error('模型返回的不是有效 JSON');
  }
}

function sliceByAnchorSnippets(content, aiBlocks) {
  const text = String(content || '');
  const located = [];
  let searchFrom = 0;

  for (const b of aiBlocks || []) {
    const snippet = String(b.startSnippet || '').trim();
    if (!snippet) continue;
    let pos = text.indexOf(snippet, searchFrom);
    if (pos < 0 && snippet.length > 8) {
      pos = text.indexOf(snippet.slice(0, 8), searchFrom);
    }
    if (pos < 0) pos = text.indexOf(snippet);
    if (pos >= 0 && !located.some((x) => x.pos === pos)) {
      located.push({
        pos,
        title: String(b.title || '未命名块').trim(),
        summary: String(b.summary || '').trim(),
      });
      searchFrom = pos + 1;
    }
  }

  if (located.length < 2) return null;
  located.sort((a, b) => a.pos - b.pos);

  const blocks = [];
  if (located[0].pos > 60) {
    const pre = text.slice(0, located[0].pos).trim();
    blocks.push({
      id: 'blk_0',
      title: '总览与引言',
      summary: pre.slice(0, 40) + (pre.length > 40 ? '…' : ''),
      summaryGenerated: false,
      content: pre,
    });
  }

  for (let i = 0; i < located.length; i++) {
    const start = located[i].pos;
    const end = i + 1 < located.length ? located[i + 1].pos : text.length;
    const body = text.slice(start, end).trim();
    if (!body) continue;
    blocks.push({
      id: `blk_${blocks.length}`,
      title: located[i].title,
      summary: located[i].summary || body.slice(0, 40),
      summaryGenerated: Boolean(located[i].summary),
      content: body,
    });
  }

  return blocks.length >= 2 ? blocks : null;
}

async function splitOneEntryWithAi({ config, model, branchName, node, aiMode }) {
  const endpoint = `${config.apiBaseUrl.replace(/\/+$/, '')}/chat/completions`;
  const isYamlMode = aiMode === 'yaml_organize';
  const systemPrompt = isYamlMode ? AI_YAML_ORGANIZE_PROMPT : AI_ANCHOR_SPLIT_PROMPT;
  const maxTokens = isYamlMode
    ? Math.min(16384, Math.max(8192, Math.ceil(String(node.content || '').length * 1.6)))
    : 1200;

  const userText = `所属世界书：${branchName}\n条目名称：${node.name}\n\n设定原文：\n${node.content}`;

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.apiKey}`,
    },
    body: JSON.stringify({
      model,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userText },
      ],
      temperature: 0.2,
      max_tokens: maxTokens,
      stream: false,
      ...buildExtraThinkingParams(config),
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`HTTP ${res.status}: ${errText.slice(0, 180)}`);
  }

  const json = await res.json();
  const parsed = parseJsonFromLlm(json.choices?.[0]?.message?.content || '');

  let blocks = null;
  if (isYamlMode) {
    if (Array.isArray(parsed.blocks) && parsed.blocks.length >= 2) {
      blocks = parsed.blocks
        .filter((b) => b && String(b.content || '').trim())
        .map((b, idx) => ({
          id: `blk_${idx}`,
          title: String(b.title || `块_${idx + 1}`).trim(),
          summary: String(b.summary || '').trim(),
          summaryGenerated: Boolean(b.summary),
          content: String(b.content || '').trim(),
        }));
    }
  } else {
    blocks = sliceByAnchorSnippets(node.content, parsed.blocks);
  }

  if (!blocks || blocks.length < 2) {
    throw new Error('AI 切块结果未能匹配出至少 2 个有效分块');
  }

  // Always preserve original raw text inside the node before any YAML reorganization
  if (!node.originalContent) {
    node.originalContent = node.content;
  }
  if (isYamlMode) {
    node.content = blocks.map((b) => `${b.title}:\n${b.content}`).join('\n\n');
  }
  node.blocks = blocks;
  if (parsed.shortSummary) {
    node.summary = String(parsed.shortSummary).trim();
    node.summaryGenerated = true;
  }

  return { blockCount: blocks.length, shortSummary: node.summary };
}

/**
 * Rule-based local re-split (instant, free, auto-backed-up).
 */
export function runRuleResplit({ branchId = '', nodeId = '', minChars = 1000 }) {
  const backup = createTreeBackup(
    nodeId ? `规则重切单条前` : branchId ? `规则重切枝干前` : `规则重切全库前`
  );
  const tree = getWorldTree();
  let affectedNodes = 0;
  let totalBlocks = 0;

  for (const b of tree.branches || []) {
    if (branchId && b.id !== branchId) continue;
    for (const n of b.nodes || []) {
      if (nodeId && n.id !== nodeId) continue;
      const source = n.originalContent || n.content || '';
      if (source.length <= minChars) {
        n.blocks = [];
      } else {
        n.blocks = splitEntryIntoBlocks(source, null);
      }
      affectedNodes += 1;
      totalBlocks += n.blocks.length;
    }
  }

  saveWorldTree(tree);
  return { backup, affectedNodes, totalBlocks };
}

/**
 * SSE handler for AI-powered semantic block splitting (auto-backed-up + resumable).
 */
export async function handleAiSplitBlocks(req, res, { config }) {
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');

  const send = (obj) => {
    if (!res.writableEnded) res.write(`data: ${JSON.stringify(obj)}\n\n`);
  };

  try {
    if (!config.apiKey) throw new Error('请先在左侧填写上游 API Key 并保存');
    const model = req.body?.model || config.defaultModel;
    if (!model) throw new Error('请先在左侧选择默认模型');

    const branchId = req.body?.branchId || '';
    const nodeId = req.body?.nodeId || '';
    const aiMode = req.body?.aiMode === 'yaml_organize' ? 'yaml_organize' : 'anchor';
    const minChars = Number(req.body?.minChars) || 1000;
    const concurrency = Math.min(4, Math.max(1, Number(req.body?.concurrency) || 3));

    const backup = createTreeBackup(
      `AI切块(${aiMode === 'yaml_organize' ? 'YAML结构重排' : '无损锚点'})前`
    );
    const tree = getWorldTree();
    const tasks = [];

    for (const branch of tree.branches || []) {
      if (branchId && branch.id !== branchId) continue;
      for (const node of branch.nodes || []) {
        if (nodeId && node.id !== nodeId) continue;
        if (String(node.content || '').length > minChars || nodeId) {
          tasks.push({ branch, node });
        }
      }
    }

    const total = tasks.length;
    send({ type: 'start', total, model, backupId: backup.id });

    if (total === 0) {
      send({ type: 'done', completed: 0, failed: 0, total: 0, backupId: backup.id });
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
        const { branch, node } = tasks[idx];

        try {
          const info = await splitOneEntryWithAi({
            config,
            model,
            branchName: branch.name,
            node,
            aiMode,
          });
          completed += 1;
          scheduleSave();
          send({
            type: 'progress',
            completed,
            failed,
            total,
            path: `${branch.name}/${node.name}`,
            detail: `切分为 ${info.blockCount} 块 · ${info.shortSummary}`,
          });
        } catch (err) {
          failed += 1;
          send({
            type: 'item_error',
            completed,
            failed,
            total,
            path: `${branch.name}/${node.name}`,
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
    send({ type: 'done', completed, failed, total, backupId: backup.id });
  } catch (err) {
    send({ type: 'error', message: err.message || 'AI 切块失败' });
  } finally {
    if (!res.writableEnded) res.end();
  }
}
