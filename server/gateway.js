import fs from 'fs';
import path from 'path';
import {
  buildWorldTreeSkillPrompt,
  executeWorldTreeTool,
  formatDeliveredLoreForMain,
  getActiveBranches,
  getPinnedEntriesText,
  getWorldTreeTools,
  scanGreenLightEntries,
} from './worldTree.js';
import { UPLOADS_DIR, LOGS_DIR, getConfig } from './storage.js';

// Keep recent gateway request logs in memory for the live monitor UI
const MAX_LOGS = 30;
const gatewayLogs = [];

export function getGatewayLogs() {
  return gatewayLogs;
}

export function clearGatewayLogs() {
  gatewayLogs.length = 0;
}

/**
 * 每次请求结束后，把这条记录追加到 data/logs/gateway-YYYY-MM-DD.jsonl
 * 这样重启网关不会丢历史，也方便导出排查。
 */
function persistLog(entry) {
  try {
    // 可在控制台关闭（默认开启）。关闭后本进程内存里仍保留最近日志，
    // 但不再写入 data/logs/，也不会记录任何检索关键词或世界书内容。
    if (!getConfig().enableGatewayLogs) return;
    // 落盘前剥掉预览类字段，只留可审计的元数据（轮数/字数/token/工具名）
    const safe = { ...entry };
    if (Array.isArray(safe.toolTrace)) {
      safe.toolTrace = safe.toolTrace.map((t) => {
        const copy = { ...t };
        delete copy.resultPreview;
        return copy;
      });
    }
    if (safe.audit) {
      const a = { ...safe.audit };
      delete a.previews;
      delete a.roles;
      safe.audit = a;
    }
    const day = new Date().toISOString().slice(0, 10);
    const file = path.join(LOGS_DIR, `gateway-${day}.jsonl`);
    fs.appendFileSync(file, JSON.stringify(safe) + '\n', 'utf8');
  } catch {
    // 落盘失败绝不影响主流程
  }
}

function recordLog(entry) {
  gatewayLogs.unshift(entry);
  if (gatewayLogs.length > MAX_LOGS) gatewayLogs.pop();
}

function extractTextFromContent(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .filter((p) => p && p.type === 'text' && typeof p.text === 'string')
      .map((p) => p.text)
      .join('\n');
  }
  return '';
}

/**
 * Audit incoming SillyTavern messages for accidental duplicate World Info injection
 * (Global / Character-bound / Chat-bound 3-layer check).
 */
export function auditIncomingPrompt(messages, worldTree) {
  const list = Array.isArray(messages) ? messages : [];
  let totalChars = 0;
  let systemChars = 0;
  const fullTextParts = [];

  for (const m of list) {
    const txt = extractTextFromContent(m?.content);
    totalChars += txt.length;
    if (m?.role === 'system') systemChars += txt.length;
    fullTextParts.push(txt);
  }

  const combinedText = fullTextParts.join('\n');
  const duplicateHits = [];

  for (const branch of getActiveBranches(worldTree)) {
    for (const node of branch.nodes || []) {
      const body = String(node.content || '').trim();
      if (body.length < 40) continue;
      // Check a distinctive 30-char slice from the entry body
      const fingerprint = body.slice(0, 35);
      if (combinedText.includes(fingerprint)) {
        duplicateHits.push(`${branch.name}/${node.name}`);
      }
    }
  }

  return {
    messageCount: list.length,
    systemChars,
    totalChars,
    duplicateHits,
    hasDuplicateWarning: duplicateHits.length > 0,
    // 只记录每条消息的角色与长度，不保存任何正文内容
    roles: list.map((m) => `${m?.role}:${extractTextFromContent(m?.content).length}`),
  };
}

function loadImageAsDataUrl(urlPath) {
  try {
    const fileName = path.basename(urlPath);
    const fullPath = path.join(UPLOADS_DIR, fileName);
    if (!fs.existsSync(fullPath)) return null;
    const ext = path.extname(fileName).toLowerCase().replace('.', '') || 'png';
    const mime = ext === 'jpg' ? 'image/jpeg' : `image/${ext}`;
    const b64 = fs.readFileSync(fullPath).toString('base64');
    return `data:${mime};base64,${b64}`;
  } catch {
    return null;
  }
}

function applyThinkingParams(body, mode, disableJsonStr) {
  if (mode === 'passthrough') return;
  if (mode === 'low') {
    body.reasoning_effort = 'low';
    return;
  }
  if (mode === 'disabled') {
    try {
      const extra = JSON.parse(disableJsonStr || '{}');
      if (extra && typeof extra === 'object') {
        Object.assign(body, extra);
      }
    } catch {
      // Fallback if user wrote invalid JSON
      body.thinking = { type: 'disabled' };
    }
  }
}

/**
 * Inject static pinned lore + WorldTree Skill prompt into the FIRST system message
 * (appended at its tail so SillyTavern's primary preset ALWAYS remains at position 0,
 * preserving preset priority & prefix caching).
 */
function injectWorldTreeIntoMessages(incomingMessages, worldTree, supportsVision, includeSkill = true) {
  const pinnedText = getPinnedEntriesText(worldTree);
  const skillText = includeSkill ? buildWorldTreeSkillPrompt(worldTree, supportsVision) : '';
  const block = [pinnedText, skillText].filter(Boolean).join('\n\n');

  const msgs = (incomingMessages || []).map((m) => ({ ...m }));
  if (!block) return msgs;

  const firstSysIdx = msgs.findIndex((m) => m && m.role === 'system');
  if (firstSysIdx >= 0) {
    const orig = msgs[firstSysIdx].content;
    if (typeof orig === 'string') {
      msgs[firstSysIdx].content = orig ? `${orig}\n\n${block}` : block;
    } else if (Array.isArray(orig)) {
      msgs[firstSysIdx].content = [...orig, { type: 'text', text: `\n\n${block}` }];
    } else {
      msgs[firstSysIdx].content = block;
    }
    return msgs;
  }

  msgs.unshift({ role: 'system', content: block });
  return msgs;
}

/**
 * Insert a helper reminder BEFORE the last user message so it never displaces
 * a trailing assistant prefill or end-of-prompt preset directive.
 */
function insertReminderBeforeLastUser(messages, reminderMsg) {
  if (!reminderMsg) return messages;
  const out = [...messages];
  for (let i = out.length - 1; i >= 0; i--) {
    if (out[i]?.role === 'user') {
      out.splice(i, 0, reminderMsg);
      return out;
    }
  }
  out.push(reminderMsg);
  return out;
}

/**
 * Build a lightweight, focused prompt for the Sub-Agent retriever:
 * - Deterministic context extraction: first 800 chars of system context + last N user/assistant turns (capped at 1200 chars each).
 * - Never sends image bytes to the sub-agent (only image metadata/captions if main model supports vision).
 */
function buildGreenLightPromptBlock(greenLightHits) {
  if (!Array.isArray(greenLightHits) || greenLightHits.length === 0) return '';
  const lines = greenLightHits.map(
    (h) =>
      `- ${h.path}（命中词：「${h.matchedKeyword}」| ${h.hasBlocks ? `${h.blockCount} 块` : '短条目'} | 短概括：${h.shortSummary}）`
  );
  return [
    '=== 🟢 本轮绿灯关键词命中清单（网关已自动扫描，请优先判断） ===',
    '以下条目在最近对话中被绿灯关键词触发。请你逐条判断：',
    '1. 若只是顺口一提或与当前剧情无关，直接忽略、不要展开；',
    '2. 若与当前剧情相关，请调用 read_nodes(["枝干/条目"]) 查看其分块目录，并进一步挑选需要展开的具体块（标有 alwaysInclude 的随行固定块系统会自动注入，无需重复担心）。',
    ...lines,
    '=== 结束 ===',
  ].join('\n');
}

function extractLongToolDescriptions(incomingStTools = []) {
  if (!Array.isArray(incomingStTools) || incomingStTools.length === 0) return '';
  const snippets = [];
  for (const t of incomingStTools) {
    const candidates = [];
    if (typeof t?.function?.description === 'string') {
      candidates.push(t.function.description.trim());
    }
    const props = t?.function?.parameters?.properties;
    if (props && typeof props === 'object') {
      for (const propVal of Object.values(props)) {
        if (typeof propVal?.description === 'string') {
          candidates.push(propVal.description.trim());
        }
      }
    }
    for (const desc of candidates) {
      if (desc.length < 400) continue;
      if (desc.length <= 12000) {
        snippets.push(desc);
      } else {
        // Keep head (world/character framing) + generous 11k tail (covers dialogue even before long post-history preset rules)
        snippets.push(`${desc.slice(0, 1000)}\n…(中间省略)…\n${desc.slice(-11000)}`);
      }
    }
  }
  const joined = snippets.join('\n\n---\n\n');
  return joined.length > 13000 ? joined.slice(-13000) : joined;
}

function buildSubAgentMessages(
  incomingMessages,
  worldTree,
  config,
  greenLightHits = [],
  incomingStTools = []
) {
  const list = Array.isArray(incomingMessages) ? incomingMessages : [];
  const historyLimit = Math.max(2, Number(config.subAgentHistoryTurns) || 6);
  const supportsVisionForMain = Boolean(config.supportsVision);

  // Extract a compact character/scene snippet from system messages (deterministic rule: first 800 chars)
  const sysText = list
    .filter((m) => m?.role === 'system')
    .map((m) => extractTextFromContent(m.content))
    .join('\n')
    .trim()
    .slice(0, 800);

  // Also extract plot/context wrapped inside long ST tool descriptions (e.g. tool-wrapped presets)
  const toolDescContext = extractLongToolDescriptions(incomingStTools);

  // Extract recent dialogue turns (allow longer last user message so plot details aren't clipped)
  const rawRecent = list.filter((m) => m?.role === 'user' || m?.role === 'assistant').slice(-historyLimit);
  const recentChat = rawRecent
    .map((m, idx) => {
      const txt = extractTextFromContent(m.content).trim();
      const cap = idx === rawRecent.length - 1 ? 4000 : 1600;
      const clipped = txt.length > cap ? `${txt.slice(0, cap)}…` : txt;
      return { role: m.role, content: clipped };
    })
    .filter((m) => m.content);

  const skillPrompt = buildWorldTreeSkillPrompt(worldTree, supportsVisionForMain);
  const greenLightBlock = buildGreenLightPromptBlock(greenLightHits);
  const subSystem = [
    '你是专职的「世界树知识检索子代理」。你的唯一任务是：根据下方最近对话与用户最新发言，调用工具从世界树仓库中找齐主模型写正文所需的全部设定块。',
    '严格规则：',
    '1. 你【不要】写小说正文、不要扮演角色！你只需要专心调用 search_tree / browse_tree / read_nodes 把相关条目和具体分块原文查全。',
    '2. 若下方存在「🟢 绿灯关键词命中清单」，先逐条判断是否与当前剧情真正相关；相关的条目直接调 read_nodes 展开并挑块，无关的忽略。同时仍需对未命中绿灯但剧情涉及的其他概念主动用 search_tree / browse_tree 检索。',
    '3. 看到大条目的长概括（块目录）后，必须继续调用 read_nodes(["枝干/条目#块名"]) 读取所有与本轮剧情相关的块原文；若读到的正文里出现新的关键专有名词，请继续追查。',
    supportsVisionForMain
      ? '4. 主模型支持识图：若遇到与当前场景/人物外貌相关的附带图片，也可一并调用 read_nodes(["枝干/条目@img:图片名"]) 标记，网关会自动把图片转交给主模型。'
      : '',
    '5. 当所有必要设定块都已读取完毕后，直接回复一句 "DONE" 即可结束检索。',
    '',
    sysText ? `=== 当前角色与基础背景节选 ===\n${sysText}\n=== 结束 ===\n` : '',
    toolDescContext
      ? `=== 酒馆工具壳中封装的剧情与设定上下文（重点提取其中涉及的人物/地点/物品/势力去查树） ===\n${toolDescContext}\n=== 结束 ===\n`
      : '',
    greenLightBlock ? `${greenLightBlock}\n` : '',
    skillPrompt,
  ]
    .filter(Boolean)
    .join('\n');

  return [{ role: 'system', content: subSystem }, ...recentChat];
}

/**
 * Append retrieved lore blocks + optional images INSIDE the last user message
 * using strong XML delimiters so:
 *  - Main model's prefix cache (system + prior history) stays 100% intact.
 *  - Lore is never mistaken for a separate user turn.
 */
function attachRetrievedLoreToLastUserMessage(messages, loreSnippets, collectedImages, supportsVision) {
  const out = messages.map((m) => ({ ...m }));
  let lastUserIdx = -1;
  for (let i = out.length - 1; i >= 0; i--) {
    if (out[i].role === 'user') {
      lastUserIdx = i;
      break;
    }
  }
  if (lastUserIdx < 0) return { messages: out, attachedCount: 0 };

  const loreText =
    loreSnippets.length > 0
      ? `\n\n<worldtree_retrieved_lore>\n【系统交付的世界观设定参考——仅供创作正文时严格遵循，非用户发言，严禁在正文中提及此标签】\n${loreSnippets.join('\n\n---\n\n')}\n</worldtree_retrieved_lore>`
      : '';

  const validImages = [];
  if (supportsVision && collectedImages.length > 0) {
    for (const img of collectedImages.slice(0, 12)) {
      const dataUrl = loadImageAsDataUrl(img.url);
      if (dataUrl) validImages.push({ ...img, dataUrl });
    }
  }

  if (!loreText && validImages.length === 0) {
    return { messages: out, attachedCount: 0 };
  }

  const orig = out[lastUserIdx].content;
  if (validImages.length === 0) {
    if (typeof orig === 'string') {
      out[lastUserIdx].content = `${orig}${loreText}`;
    } else if (Array.isArray(orig)) {
      out[lastUserIdx].content = [...orig, { type: 'text', text: loreText }];
    }
    return { messages: out, attachedCount: 0 };
  }

  // Upgrade last user message to multimodal array with text + attached images
  const parts =
    typeof orig === 'string'
      ? [{ type: 'text', text: `${orig}${loreText}` }]
      : [...(Array.isArray(orig) ? orig : []), ...(loreText ? [{ type: 'text', text: loreText }] : [])];

  for (const img of validImages) {
    parts.push({
      type: 'text',
      text: `[世界树参考图 ${img.nodePath}] ${img.title || ''} — ${img.caption || ''}`,
    });
    parts.push({ type: 'image_url', image_url: { url: img.dataUrl } });
  }
  out[lastUserIdx].content = parts;
  return { messages: out, attachedCount: validImages.length };
}

function buildRecencyReminder(worldTree, supportsVision, greenLightHits = []) {
  const names = getActiveBranches(worldTree).map((b) => b.name).join('、');
  if (!names) return null;
  const imgHint = supportsVision
    ? '；若条目附带相关图片，也可同步用 "枝干/条目@img:图片名" 按需查看'
    : '';
  const glBlock = buildGreenLightPromptBlock(greenLightHits);
  return {
    role: 'system',
    content: [
      glBlock,
      `[世界树参考提示] 若本轮剧情涉及地名、人物、物品或势力（可用枝干：${names}），建议先用 search_tree / browse_tree 查短概括，再用 read_nodes(["枝干/条目"]) 看分块目录，最后按需 read_nodes(["枝干/条目#块名"]) 读取相关文字块原文${imgHint}后再动笔。`,
    ]
      .filter(Boolean)
      .join('\n\n'),
  };
}

const WORLDTREE_TOOL_NAMES = new Set(['search_tree', 'browse_tree', 'read_nodes']);

/**
 * Stream one upstream OpenAI-compatible Chat Completion call.
 */
async function callUpstreamStreaming({
  apiBaseUrl,
  apiKey,
  body,
  signal,
  onDeltaContent,
  onDeltaReasoning,
  onToolCallStart,
  onDeltaToolCalls,
}) {
  const endpoint = `${apiBaseUrl.replace(/\/+$/, '')}/chat/completions`;
  const timeoutSignal = AbortSignal.timeout(120000);
  const combinedSignal = signal && AbortSignal.any ? AbortSignal.any([signal, timeoutSignal]) : signal || timeoutSignal;
  let res;
  try {
    res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(body),
      signal: combinedSignal,
    });
  } catch (err) {
    const causeDetail = err?.cause?.code || err?.cause?.message || '';
    const extra = causeDetail ? ` (${causeDetail})` : '';
    throw new Error(`${err?.message || 'fetch failed'}${extra}`);
  }

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`上游 API 报错 (${res.status}): ${errText.slice(0, 400)}`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';

  let content = '';
  let reasoning = '';
  let finishReason = null;
  let usage = null;
  const toolCallsMap = new Map();

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const lines = buffer.split('\n');
    buffer = lines.pop() || '';

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line || !line.startsWith('data:')) continue;
      const dataStr = line.slice(5).trim();
      if (dataStr === '[DONE]') continue;

      let chunk;
      try {
        chunk = JSON.parse(dataStr);
      } catch {
        continue;
      }

      if (chunk.usage) usage = chunk.usage;
      const choice = chunk.choices?.[0];
      if (!choice) continue;
      if (choice.finish_reason) finishReason = choice.finish_reason;

      const delta = choice.delta || {};
      if (delta.reasoning_content) {
        reasoning += delta.reasoning_content;
        onDeltaReasoning?.(delta.reasoning_content);
      }
      if (delta.content) {
        content += delta.content;
        onDeltaContent?.(delta.content);
      }
      if (Array.isArray(delta.tool_calls)) {
        onToolCallStart?.();
        for (const tc of delta.tool_calls) {
          const idx = tc.index ?? 0;
          if (!toolCallsMap.has(idx)) {
            toolCallsMap.set(idx, {
              id: tc.id || `call_${Date.now()}_${idx}`,
              type: 'function',
              function: { name: '', arguments: '' },
            });
          }
          const entry = toolCallsMap.get(idx);
          if (tc.id) entry.id = tc.id;
          if (tc.function?.name) entry.function.name += tc.function.name;
          if (tc.function?.arguments) entry.function.arguments += tc.function.arguments;
        }
        onDeltaToolCalls?.(delta.tool_calls, toolCallsMap);
      }
    }
  }

  const toolCalls = Array.from(toolCallsMap.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([, v]) => v)
    .filter((tc) => tc.function.name);

  return { content, reasoning, toolCalls, finishReason, usage };
}

function makeSseChunk(id, model, delta, finishReason = null, usage = null) {
  const payload = {
    id,
    object: 'chat.completion.chunk',
    created: Math.floor(Date.now() / 1000),
    model,
    choices: [{ index: 0, delta, finish_reason: finishReason }],
  };
  if (usage) payload.usage = usage;
  return `data: ${JSON.stringify(payload)}\n\n`;
}

/**
 * Main OpenAI-compatible /v1/chat/completions handler for SillyTavern.
 */
export async function handleGatewayChatCompletions(req, res, { config, worldTree }) {
  const startTime = Date.now();
  const incoming = req.body || {};
  const isStream = incoming.stream !== false;
  const reqId = `chatcmpl-wt-${Date.now()}`;

  if (!config.apiKey) {
    return res.status(400).json({
      error: {
        message: 'WorldTree 网关尚未配置上游 API Key，请打开 http://127.0.0.1:3721 填写配置。',
        type: 'invalid_request_error',
      },
    });
  }

  // Preserve SillyTavern's own tools (e.g., tool-wrapped presets / MVU tools) for seamless passthrough
  const incomingStTools = Array.isArray(incoming.tools)
    ? incoming.tools.filter((t) => !WORLDTREE_TOOL_NAMES.has(t?.function?.name))
    : [];
  const ignoredStTools = 0;
  const passthroughStTools = incomingStTools.length;

  // Pitfall B: Audit incoming prompt for duplicate World Info from ST's 3 layers
  const audit = auditIncomingPrompt(incoming.messages, worldTree);

  const modelToUse =
    config.overrideModel && config.defaultModel
      ? config.defaultModel
      : incoming.model || config.defaultModel || 'deepseek-chat';

  const supportsVision = Boolean(config.supportsVision);
  const autoAttachImages = config.autoAttachImages !== false;
  const activeBranches = getActiveBranches(worldTree);

  // Gateway-side Green Light scan (keyword trigger -> sub-agent / AI judgment)
  // Also include tail of long ST tool descriptions so Green Light works with tool-wrapped presets
  const toolDescTailForGreenLight = extractLongToolDescriptions(incomingStTools).slice(-2000);
  const messagesForGreenLight = toolDescTailForGreenLight
    ? [...(incoming.messages || []), { role: 'user', content: toolDescTailForGreenLight }]
    : incoming.messages;
  const greenLightHits =
    config.greenLightEnabled !== false && activeBranches.length > 0
      ? scanGreenLightEntries(messagesForGreenLight, worldTree, {
          scanDepth: config.greenLightScanDepth,
          scanScope: config.greenLightScanScope,
          maxHits: config.greenLightMaxHits,
        })
      : [];

  const useSubAgent =
    Boolean(config.subAgentEnabled) &&
    Boolean(config.subAgentApiKey) &&
    Boolean(config.subAgentModel) &&
    activeBranches.length > 0;

  const mainMaxRounds = useSubAgent
    ? Math.min(2, Math.max(1, Number(config.mainMaxRoundsAfterSubAgent) || 1))
    : Math.max(1, Number(config.maxToolRounds) || 8);

  const mainNeedsTools =
    !config.disableMainTools && activeBranches.length > 0 && (!useSubAgent || mainMaxRounds >= 2);
  const tools = mainNeedsTools ? getWorldTreeTools(supportsVision) : [];
  let workingMessages = injectWorldTreeIntoMessages(
    incoming.messages,
    worldTree,
    supportsVision,
    mainNeedsTools
  );

  const turnState = { readNodeIds: new Set(), sentImageUrls: new Set(), readChars: 0, readPercent: 0 };
  const toolTrace = [];
  const roundUsages = [];
  let subAgentRounds = 0;
  let finalContent = '';
  let finalToolCalls = [];
  let finalFinishReason = 'stop';
  let heartbeatTimer = null;
  let emittedTraceSeparator = false;

  // M1: Abort upstream LLM requests immediately when SillyTavern user clicks "Stop"
  const abortController = new AbortController();
  let clientAborted = false;
  res.on('close', () => {
    if (!res.writableEnded) {
      clientAborted = true;
      abortController.abort();
      if (heartbeatTimer) clearInterval(heartbeatTimer);
    }
  });
  let attachedImages = 0;

  const logEntry = {
    id: reqId,
    time: new Date().toLocaleTimeString('zh-CN', { hour12: false }),
    model: modelToUse,
    status: 'running',
    ignoredStTools,
    passthroughStTools,
    audit,
    toolTrace,
    stats: null,
    error: null,
  };
  recordLog(logEntry);

  if (isStream) {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    // Pitfall ③: Send periodic SSE keepalive comments while searching WorldTree
    heartbeatTimer = setInterval(() => {
      if (!res.writableEnded) res.write(': keepalive\n\n');
    }, 1500);
  }

  const pushTraceToClient = (line) => {
    if (isStream && config.streamTraceToReasoning && !res.writableEnded) {
      res.write(makeSseChunk(reqId, modelToUse, { reasoning_content: line }));
    }
  };

  try {
    if (greenLightHits.length > 0) {
      pushTraceToClient(
        `[🟢 绿灯命中] 触发 ${greenLightHits.length} 条（${greenLightHits.map((h) => h.nodeName).join('、')}）→ 交由${useSubAgent ? '子代理' : 'AI'}判断开关与挑块\n`
      );
    }

    // ============================================================
    // Phase 0 (Optional): Sub-Agent Retrieval Loop (cheap model)
    // ============================================================
    if (useSubAgent) {
      const subMaxRounds = Math.min(10, Math.max(1, Number(config.subAgentMaxRounds) || 6));
      const subTools = getWorldTreeTools(supportsVision);
      const subMessages = buildSubAgentMessages(
        incoming.messages,
        worldTree,
        config,
        greenLightHits,
        incomingStTools
      );
      const retrievedItems = [];
      const seenLoreKeys = new Set();
      const subCollectedImages = [];

      pushTraceToClient(`[子代理检索] 启动 ${config.subAgentModel} 查树…\n`);

      for (let sr = 1; sr <= subMaxRounds; sr++) {
        if (clientAborted) break;
        subAgentRounds += 1;

        const subBody = {
          model: config.subAgentModel,
          messages: subMessages,
          stream: true,
          temperature: 0.2,
          max_tokens: 700,
          tools: subTools,
          tool_choice: 'auto',
        };
        applyThinkingParams(subBody, config.toolThinkingMode, config.disableThinkingParamsJson);

        const subRes = await callUpstreamStreaming({
          apiBaseUrl: config.subAgentBaseUrl || config.apiBaseUrl,
          apiKey: config.subAgentApiKey,
          body: subBody,
          signal: abortController.signal,
        });

        if (subRes.toolCalls.length === 0) break;

        subMessages.push({
          role: 'assistant',
          content: subRes.content || null,
          tool_calls: subRes.toolCalls,
        });

        for (const tc of subRes.toolCalls) {
          let parsedArgs = {};
          try {
            parsedArgs = JSON.parse(tc.function.arguments || '{}');
          } catch {
            parsedArgs = {};
          }

          // Sub-agent sees image metadata if main model supports vision, but NEVER receives image bytes!
          const exec = executeWorldTreeTool(worldTree, tc.function.name, parsedArgs, turnState, {
            supportsVision,
            autoAttachImages,
          });
          if (exec.images.length > 0) subCollectedImages.push(...exec.images);

          // Harvest raw block/entry text returned by read_nodes to hand off verbatim to main model
          if (tc.function.name === 'read_nodes') {
            try {
              const parsedRes = JSON.parse(exec.textResult);
              for (const item of parsedRes.results || []) {
                if (
                  item.found &&
                  (item.level === 'block_content' || item.level === 'full_entry_content') &&
                  item.content &&
                  !seenLoreKeys.has(item.path)
                ) {
                  seenLoreKeys.add(item.path);
                  retrievedItems.push({
                    path: item.path,
                    level: item.level,
                    content: item.content,
                  });
                }
              }
            } catch {
              // ignore
            }
          }

          const stepInfo = {
            round: `子R${sr}`,
            tool: tc.function.name,
            args: parsedArgs,
            resultPreview: exec.textResult.slice(0, 600),
            readPercent: turnState.readPercent,
          };
          toolTrace.push(stepInfo);
          pushTraceToClient(
            `[子代理检索] ${tc.function.name}(${JSON.stringify(parsedArgs)}) · 累计读取 ${turnState.readPercent}%\n`
          );

          subMessages.push({
            role: 'tool',
            tool_call_id: tc.id,
            content: exec.textResult,
          });
        }
      }

      // Format harvested lore: selected block full text + 🔒 alwaysInclude blocks + sibling block summaries
      const formattedSnippets = formatDeliveredLoreForMain(worldTree, retrievedItems, {
        includeSiblingSummaries: config.includeSiblingBlockSummaries !== false,
        turnState,
      });

      // Deliver formatted lore blocks & images INSIDE the last user message
      const delivered = attachRetrievedLoreToLastUserMessage(
        workingMessages,
        formattedSnippets,
        subCollectedImages,
        supportsVision
      );
      workingMessages = delivered.messages;
      attachedImages += delivered.attachedCount;

      pushTraceToClient(
        `[子代理交付] 共交付 ${formattedSnippets.length} 个条目 (${turnState.readChars} 字)${delivered.attachedCount > 0 ? ` + ${delivered.attachedCount} 张图` : ''} → 转交主模型 ${modelToUse}\n`
      );
    }

    // ============================================================
    // Phase 1: Main Model Generation (1 call direct, or up to 2 for gap-fill)
    // ============================================================
    // If SillyTavern sent a trailing assistant prefill and we will run tool rounds,
    // stash it during tool rounds (some upstreams reject tools + trailing assistant)
    // and restore it untouched on the final non-tool generation round.
    let trailingAssistantPrefill = null;
    if (
      tools.length > 0 &&
      mainMaxRounds > 1 &&
      workingMessages.length > 0 &&
      workingMessages[workingMessages.length - 1]?.role === 'assistant' &&
      !workingMessages[workingMessages.length - 1]?.tool_calls
    ) {
      trailingAssistantPrefill = workingMessages.pop();
    }

    for (let round = 1; round <= mainMaxRounds; round++) {
      if (clientAborted) break;
      const isLastAllowedRound = round === mainMaxRounds;
      const enableToolsThisRound = tools.length > 0 && !isLastAllowedRound;

      // Insert soft reminder BEFORE the last user message on round 1 when tools are available
      // (never placed after trailing assistant prefill / end-of-prompt directives)
      let messagesForThisRound = workingMessages;
      if (round === 1 && enableToolsThisRound) {
        const reminder = useSubAgent
          ? {
              role: 'system',
              content:
                '[世界树参考提示] 子代理已将部分设定放入用户消息末尾的 <worldtree_retrieved_lore>。若资料够用可直接写正文；若遗漏关键设定可再调 1 次工具补查。',
            }
          : buildRecencyReminder(worldTree, supportsVision, greenLightHits);
        if (reminder) messagesForThisRound = insertReminderBeforeLastUser(workingMessages, reminder);
      }

      if (!enableToolsThisRound && trailingAssistantPrefill) {
        messagesForThisRound = [...messagesForThisRound, trailingAssistantPrefill];
      }

      // Build clean upstream body (Pitfall A & Pitfall ④)
      const upstreamBody = {
        model: modelToUse,
        messages: messagesForThisRound,
        stream: true,
        stream_options: { include_usage: true },
      };

      // Copy full SillyTavern sampling parameters (omit `stop` on tool-enabled rounds)
      const baseSamplingKeys = [
        'temperature',
        'top_p',
        'top_k',
        'top_a',
        'min_p',
        'typical_p',
        'tfs',
        'frequency_penalty',
        'presence_penalty',
        'repetition_penalty',
        'repetition_penalty_range',
        'seed',
      ];
      const safeKeys = enableToolsThisRound ? baseSamplingKeys : [...baseSamplingKeys, 'stop'];
      for (const key of safeKeys) {
        if (incoming[key] !== undefined) upstreamBody[key] = incoming[key];
      }

      if (enableToolsThisRound) {
        upstreamBody.tools = incomingStTools.length > 0 ? [...tools, ...incomingStTools] : tools;
        upstreamBody.tool_choice = 'auto';
      } else if (incomingStTools.length > 0) {
        upstreamBody.tools = incoming.tools;
        if (incoming.tool_choice !== undefined) upstreamBody.tool_choice = incoming.tool_choice;
        if (incoming.parallel_tool_calls !== undefined) {
          upstreamBody.parallel_tool_calls = incoming.parallel_tool_calls;
        }
      }

      const effectiveThinkingMode =
        round === 1 && enableToolsThisRound ? config.toolThinkingMode : config.finalThinkingMode;

      if (config.overrideFinalMaxTokens > 0) {
        upstreamBody.max_tokens = Number(config.overrideFinalMaxTokens);
      } else if (incoming.max_tokens !== undefined) {
        upstreamBody.max_tokens = incoming.max_tokens;
      }

      applyThinkingParams(upstreamBody, effectiveThinkingMode, config.disableThinkingParamsJson);

      // First-token hold buffer: prevent leaking "让我查一下" before WorldTree tool_calls arrive,
      // while transparently streaming SillyTavern's own tool_calls (e.g. tool-wrapped presets / MVU)
      let toolCallSeen = false;
      let toolRoute = enableToolsThisRound ? 'unknown' : 'passthrough'; // 'unknown' | 'worldtree' | 'passthrough'
      let pendingToolCallDeltas = [];
      let contentBuffer = '';
      let flushedContent = false;
      const HOLD_THRESHOLD = 40;

      const writeSeparatorIfNeeded = () => {
        if (toolTrace.length > 0 && !emittedTraceSeparator && config.streamTraceToReasoning) {
          emittedTraceSeparator = true;
          res.write(makeSseChunk(reqId, modelToUse, { reasoning_content: '\n---\n' }));
        }
      };

      const flushBufferToClient = () => {
        if (!isStream || res.writableEnded || (toolCallSeen && toolRoute !== 'passthrough') || !contentBuffer) return;
        writeSeparatorIfNeeded();
        res.write(makeSseChunk(reqId, modelToUse, { content: contentBuffer }));
        contentBuffer = '';
        flushedContent = true;
      };

      const flushPassthroughToolDeltas = () => {
        if (!isStream || res.writableEnded || pendingToolCallDeltas.length === 0) return;
        writeSeparatorIfNeeded();
        if (contentBuffer) {
          res.write(makeSseChunk(reqId, modelToUse, { content: contentBuffer }));
          contentBuffer = '';
          flushedContent = true;
        }
        for (const dtc of pendingToolCallDeltas) {
          res.write(makeSseChunk(reqId, modelToUse, { tool_calls: dtc }));
        }
        pendingToolCallDeltas = [];
      };

      const isPossibleWorldTreeToolPrefix = (name) => {
        if (!name) return true;
        for (const wt of WORLDTREE_TOOL_NAMES) {
          if (wt.startsWith(name)) return true;
        }
        return false;
      };

      const roundResult = await callUpstreamStreaming({
        apiBaseUrl: config.apiBaseUrl,
        apiKey: config.apiKey,
        body: upstreamBody,
        signal: abortController.signal,
        onToolCallStart: () => {
          toolCallSeen = true;
          if (toolRoute === 'worldtree') {
            contentBuffer = '';
          }
        },
        onDeltaToolCalls: (deltaToolCalls, tcMap) => {
          if (!isStream || res.writableEnded) return;
          if (toolRoute === 'passthrough') {
            writeSeparatorIfNeeded();
            res.write(makeSseChunk(reqId, modelToUse, { tool_calls: deltaToolCalls }));
            return;
          }
          if (toolRoute === 'worldtree') return;

          pendingToolCallDeltas.push(deltaToolCalls);
          const firstEntry = tcMap.get(0) || Array.from(tcMap.values())[0];
          const firstName = firstEntry?.function?.name || '';
          const hasArgs = Boolean(firstEntry?.function?.arguments);

          if (WORLDTREE_TOOL_NAMES.has(firstName)) {
            toolRoute = 'worldtree';
            pendingToolCallDeltas = [];
            contentBuffer = '';
          } else if (firstName && (!isPossibleWorldTreeToolPrefix(firstName) || hasArgs)) {
            toolRoute = 'passthrough';
            flushPassthroughToolDeltas();
          }
        },
        onDeltaReasoning: (delta) => {
          if (isStream && !res.writableEnded) {
            writeSeparatorIfNeeded();
            res.write(makeSseChunk(reqId, modelToUse, { reasoning_content: delta }));
          }
        },
        onDeltaContent: (delta) => {
          // Pitfall ⑤: Stream final text 100% verbatim once confirmed not a WorldTree tool round
          if (!isStream || res.writableEnded || (toolCallSeen && toolRoute !== 'passthrough')) return;
          if (!enableToolsThisRound || flushedContent) {
            writeSeparatorIfNeeded();
            res.write(makeSseChunk(reqId, modelToUse, { content: delta }));
          } else {
            contentBuffer += delta;
            if (contentBuffer.length >= HOLD_THRESHOLD) {
              flushBufferToClient();
            }
          }
        },
      });

      const wtToolCalls = roundResult.toolCalls.filter((tc) => WORLDTREE_TOOL_NAMES.has(tc.function.name));
      const stToolCalls = roundResult.toolCalls.filter((tc) => !WORLDTREE_TOOL_NAMES.has(tc.function.name));

      // If the round finished with NO WorldTree tool calls, flush any buffered text / ST tool calls
      if (wtToolCalls.length === 0) {
        if (stToolCalls.length > 0) {
          toolRoute = 'passthrough';
          flushPassthroughToolDeltas();
        } else {
          flushBufferToClient();
        }
      }

      if (roundResult.usage) {
        const cached =
          roundResult.usage.prompt_cache_hit_tokens ??
          roundResult.usage.prompt_tokens_details?.cached_tokens ??
          roundResult.usage.cache_read_input_tokens ??
          0;
        roundUsages.push({
          round,
          promptTokens: roundResult.usage.prompt_tokens ?? 0,
          cachedTokens: cached,
          completionTokens: roundResult.usage.completion_tokens ?? 0,
        });
      }

      if (wtToolCalls.length > 0 && !isLastAllowedRound) {
        workingMessages.push({
          role: 'assistant',
          content: roundResult.content || null,
          tool_calls: wtToolCalls,
        });

        const pendingImages = [];

        for (const tc of wtToolCalls) {
          let parsedArgs = {};
          try {
            parsedArgs = JSON.parse(tc.function.arguments || '{}');
          } catch {
            parsedArgs = {};
          }

          const exec = executeWorldTreeTool(worldTree, tc.function.name, parsedArgs, turnState, {
            supportsVision,
            autoAttachImages,
          });
          if (exec.images.length > 0) pendingImages.push(...exec.images);

          const stepInfo = {
            round,
            tool: tc.function.name,
            args: parsedArgs,
            resultPreview: exec.textResult.slice(0, 600),
            readPercent: turnState.readPercent,
          };
          toolTrace.push(stepInfo);

          // Clear prefix so retrieval logs never mix ambiguously with real model thinking
          const argSummary = JSON.stringify(parsedArgs);
          pushTraceToClient(`[世界树检索] ${tc.function.name}(${argSummary}) · 累计读取 ${turnState.readPercent}%\n`);

          workingMessages.push({
            role: 'tool',
            tool_call_id: tc.id,
            content: exec.textResult,
          });
        }

        if (config.supportsVision && pendingImages.length > 0) {
          const contentParts = [{ type: 'text', text: '以下是你按需调取的世界树参考图片：' }];
          for (const img of pendingImages.slice(0, 12)) {
            const dataUrl = loadImageAsDataUrl(img.url);
            if (dataUrl) {
              attachedImages += 1;
              contentParts.push({
                type: 'text',
                text: `[${img.nodePath}] ${img.title || ''} — ${img.caption || ''}`,
              });
              contentParts.push({ type: 'image_url', image_url: { url: dataUrl } });
            }
          }
          if (contentParts.length > 1) {
            workingMessages.push({ role: 'user', content: contentParts });
          }
        }

        continue;
      }

      // Done!
      finalContent = roundResult.content;
      finalToolCalls = stToolCalls;
      finalFinishReason = roundResult.finishReason || (stToolCalls.length > 0 ? 'tool_calls' : 'stop');
      break;
    }

    const totalPrompt = roundUsages.reduce((s, u) => s + u.promptTokens, 0);
    const totalCached = roundUsages.reduce((s, u) => s + u.cachedTokens, 0);
    const totalCompletion = roundUsages.reduce((s, u) => s + u.completionTokens, 0);
    const cacheHitRate = totalPrompt > 0 ? Number(((totalCached / totalPrompt) * 100).toFixed(1)) : 0;

    logEntry.status = 'done';
    logEntry.stats = {
      durationMs: Date.now() - startTime,
      rounds: roundUsages.length || 1,
      subAgentRounds,
      greenLightHits: greenLightHits.length,
      toolCalls: toolTrace.length,
      readPercent: turnState.readPercent,
      readChars: turnState.readChars,
      attachedImages,
      promptTokens: totalPrompt,
      cachedTokens: totalCached,
      completionTokens: totalCompletion,
      cacheHitRate,
    };

    persistLog(logEntry);

    if (isStream) {
      if (heartbeatTimer) clearInterval(heartbeatTimer);
      res.write(makeSseChunk(reqId, modelToUse, {}, finalFinishReason));
      res.write('data: [DONE]\n\n');
      res.end();
    } else {
      const assistantMessage = {
        role: 'assistant',
        content: finalContent || (finalToolCalls.length > 0 ? null : ''),
      };
      if (finalToolCalls.length > 0) assistantMessage.tool_calls = finalToolCalls;
      res.json({
        id: reqId,
        object: 'chat.completion',
        created: Math.floor(Date.now() / 1000),
        model: modelToUse,
        choices: [
          {
            index: 0,
            message: assistantMessage,
            finish_reason: finalFinishReason,
          },
        ],
        usage: {
          prompt_tokens: totalPrompt,
          completion_tokens: totalCompletion,
          total_tokens: totalPrompt + totalCompletion,
          prompt_cache_hit_tokens: totalCached,
        },
      });
    }
  } catch (err) {
    if (heartbeatTimer) clearInterval(heartbeatTimer);
    if (clientAborted || err.name === 'AbortError') {
      logEntry.status = 'aborted';
      logEntry.error = '客户端已主动停止生成';
      persistLog(logEntry);
      if (!res.writableEnded) res.end();
      return;
    }
    logEntry.status = 'error';
    logEntry.error = err.message || String(err);
    persistLog(logEntry);

    if (isStream) {
      if (!res.writableEnded) {
        res.write(
          makeSseChunk(reqId, modelToUse, { content: `\n\n[WorldTree 网关错误: ${err.message}]` }, 'stop')
        );
        res.write('data: [DONE]\n\n');
        res.end();
      }
    } else {
      res.status(502).json({ error: { message: err.message, type: 'upstream_error' } });
    }
  }
}

/**
 * Pitfall C: Actually probe the user's configured upstream API to verify which parameter
 * truly disables thinking/reasoning (zero guessing).
 */
export async function testThinkingParams(config, testModel) {
  if (!config.apiKey) {
    throw new Error('请先填写上游 API Key');
  }
  const model = testModel || config.defaultModel;
  if (!model) {
    throw new Error('请先填写或拉取一个模型名称');
  }

  const endpoint = `${config.apiBaseUrl.replace(/\/+$/, '')}/chat/completions`;
  const candidates = [
    { label: 'thinking.disabled (DeepSeek/Claude风格)', params: { thinking: { type: 'disabled' } } },
    { label: 'reasoning_effort: none (OpenAI/新版)', params: { reasoning_effort: 'none' } },
    { label: 'reasoning_effort: low', params: { reasoning_effort: 'low' } },
    { label: 'enable_thinking: false (Qwen/部分反代)', params: { enable_thinking: false } },
  ];

  const results = [];
  for (const c of candidates) {
    const t0 = Date.now();
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.apiKey}`,
        },
        body: JSON.stringify({
          model,
          messages: [{ role: 'user', content: '请只回复数字 1，不要解释。' }],
          max_tokens: 64,
          stream: false,
          ...c.params,
        }),
        signal: AbortSignal.timeout(30000),
      });
      const text = await res.text();
      if (!res.ok) {
        results.push({
          label: c.label,
          paramsJson: JSON.stringify(c.params),
          ok: false,
          status: res.status,
          reasoningChars: null,
          durationMs: Date.now() - t0,
          detail: text.slice(0, 180),
        });
        continue;
      }
      const json = JSON.parse(text);
      const msg = json.choices?.[0]?.message || {};
      const reasoningLen = String(msg.reasoning_content || '').length;
      const content = String(msg.content || '').trim();
      results.push({
        label: c.label,
        paramsJson: JSON.stringify(c.params),
        ok: true,
        status: res.status,
        reasoningChars: reasoningLen,
        thinkingDisabled: reasoningLen === 0,
        durationMs: Date.now() - t0,
        detail: `回复: "${content.slice(0, 40)}" · 思考字数: ${reasoningLen}`,
      });
    } catch (err) {
      results.push({
        label: c.label,
        paramsJson: JSON.stringify(c.params),
        ok: false,
        status: 0,
        reasoningChars: null,
        durationMs: Date.now() - t0,
        detail: err.message,
      });
    }
  }
  return { model, results };
}