import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

// 自动定位到项目根目录（server/ 的上一级）。
// 这样整个文件夹拷到任何盘符、任何设备（含 Termux / 云服务器）都能直接跑。
const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(__dirname, '..');
export const DATA_DIR = path.join(ROOT_DIR, 'data');
export const CHARS_DIR = path.join(DATA_DIR, 'characters');
export const PRESETS_DIR = path.join(DATA_DIR, 'presets');
export const TREE_DIR = path.join(DATA_DIR, 'worldtree');
export const BRANCHES_DIR = path.join(TREE_DIR, 'branches');
export const TREE_META_FILE = path.join(TREE_DIR, 'meta.json');
export const LEGACY_TREE_FILE = path.join(TREE_DIR, 'tree.json');
export const CONFIG_FILE = path.join(DATA_DIR, 'config.json');
export const CHATS_DIR = path.join(DATA_DIR, 'chats');
export const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
export const LOGS_DIR = path.join(DATA_DIR, 'logs');

for (const dir of [DATA_DIR, CHARS_DIR, PRESETS_DIR, TREE_DIR, BRANCHES_DIR, CHATS_DIR, UPLOADS_DIR, LOGS_DIR]) {
  fs.mkdirSync(dir, { recursive: true });
}

const DEFAULT_CONFIG = {
  // Upstream LLM API (OpenAI-compatible: DeepSeek, proxy, OpenRouter, Gemini OAI, etc.)
  apiBaseUrl: 'https://api.deepseek.com/v1',
  apiKey: '',
  defaultModel: '',
  overrideModel: false,
  maxToolRounds: 8,
  sillyTavernDataDir: 'C:\\Tavern\\SillyTavern-1.18.0\\data\\default-user',
  supportsVision: false,
  autoAttachImages: true,
  // 是否把每次请求的审计日志写到 data/logs/（可在控制台关闭）。
  // 关闭后不写入任何磁盘日志；开启时也只记录轮数/字数/token/工具名等元数据，
  // 不记录对话正文，也不记录世界书原文。
  enableGatewayLogs: true,

  // Thinking / reasoning control
  toolThinkingMode: 'disabled', // 'disabled' | 'low' | 'passthrough'
  finalThinkingMode: 'disabled', // 'disabled' | 'low' | 'passthrough'
  disableThinkingParamsJson: '{"thinking": {"type": "disabled"}}',
  toolMaxTokens: 512,
  overrideFinalMaxTokens: 0,

  // Optional Sub-Agent Mode
  subAgentEnabled: false,
  subAgentBaseUrl: 'https://api.deepseek.com/v1',
  subAgentApiKey: '',
  subAgentModel: '',
  subAgentMaxRounds: 6,
  subAgentHistoryTurns: 6,
  mainMaxRoundsAfterSubAgent: 1,

  // Green Light (keyword scan -> sub-agent / AI judgment) & Delivery View
  greenLightEnabled: true,
  greenLightScanDepth: 2,
  greenLightScanScope: 'user', // 'user' | 'both'
  greenLightMaxHits: 12,
  includeSiblingBlockSummaries: true,

  // Multi-device LAN & security (default localhost-only; user can opt in to LAN in UI)
  allowLan: false,
  accessToken: '',

  // Stream UX inside SillyTavern
  streamTraceToReasoning: true,

  // Preset / Prefill compatibility: never attach tools to the main model
  disableMainTools: false,
};

export const DEFAULT_SKILL_PROMPT = `你挂载了一个名为「世界树」的分层知识仓库（Skill），采用「短概括 → 长概括（分块与图片目录）→ 精准取块/看图」三级按需检索机制。

必须严格遵守以下反偷懒规则：
1. 【先查词】只要用户输入或本轮剧情涉及任何专有名词、地点、人物、物品、组织，必须先调用 \`search_tree\` 精确检索（可一次传多个词）；若返回未找到，调用 \`browse_tree\` 查看对应枝干。此步返回的是「短概括」以及附带图片概览。
2. 【看长概括】凡是本轮剧情需要前往、互动、描写或引用设定的条目，必须调用 \`read_nodes(["枝干/条目"])\` 展开。短条目会直接返回全文（及图片清单）；大条目会返回「长概括」（该条目下所有文字分块 + 附带图片的备注清单）。
3. 【必须取块原文与按需看图】看到「长概括」后，**严禁仅凭概括就脑补细节或偷懒直接写正文**！必须挑出与当前剧情相关的所有文字块，再次调用 \`read_nodes(["枝干/条目#块名1", "枝干/条目#块名2"])\` 读取原文；如果条目附带了图片（如立绘/三视图、服装、地图、物品、场景图等）且本轮涉及外貌、服饰、环境视觉或图示细节，请同步传入 \`"枝干/条目@img:图片名"\` 按需查看对应图片！只有完全不展开描写、仅顺嘴一提的背景词才可停在概括层。
4. 【收尾输出】可以连续多次调用工具，直到所有相关文字块与图片全部取齐，最后再严格按照人设、预设与格式要求（含状态栏/变量块/标签）一次性输出完整沉浸的正文。正文中不得提及工具、仓库或检索过程。`;

export function readJson(filePath, fallback) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, 'utf-8'));
  } catch {
    return fallback;
  }
}

export function writeJson(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 6)}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf-8');
  fs.renameSync(tmpPath, filePath);
}

export function getConfig() {
  if (!fs.existsSync(CONFIG_FILE)) return { ...DEFAULT_CONFIG };
  try {
    const parsed = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf-8'));
    return { ...DEFAULT_CONFIG, ...(parsed && typeof parsed === 'object' ? parsed : {}) };
  } catch (err) {
    const corruptCopy = `${CONFIG_FILE}.corrupt.${Date.now()}.bak`;
    try {
      fs.copyFileSync(CONFIG_FILE, corruptCopy);
    } catch {
      // ignore
    }
    throw new Error(`config.json 解析失败，已保留原文件并备份至 ${corruptCopy}，拒绝静默覆盖：${err.message}`);
  }
}

export function saveConfig(partial) {
  const next = { ...getConfig(), ...partial };
  writeJson(CONFIG_FILE, next);
  return next;
}

// ============================================================
// Per-Branch WorldTree Storage + In-Memory Cache + Write Lock
// Eliminates 6.8MB monolithic sync writes and concurrent overwrites.
// ============================================================

let cachedTree = null;
const branchHashes = new Map();
let isWritingTree = false;

function branchFilePath(branchId) {
  return path.join(BRANCHES_DIR, `${sanitizeId(branchId)}.json`);
}

function quickBranchHash(branch) {
  return JSON.stringify(branch);
}

function migrateLegacyTreeIfNeeded() {
  if (fs.existsSync(TREE_META_FILE)) return;
  if (!fs.existsSync(LEGACY_TREE_FILE)) return;

  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(LEGACY_TREE_FILE, 'utf-8'));
  } catch (err) {
    const corruptCopy = `${LEGACY_TREE_FILE}.corrupt.${Date.now()}.bak`;
    try {
      fs.copyFileSync(LEGACY_TREE_FILE, corruptCopy);
    } catch {
      // ignore
    }
    throw new Error(`旧版 tree.json 解析失败，已保留原文件并备份至 ${corruptCopy}：${err.message}`);
  }

  if (raw && Array.isArray(raw.branches)) {
    const normalized = {
      skillPrompt: raw.skillPrompt || DEFAULT_SKILL_PROMPT,
      branches: raw.branches.map((b) => ({
        ...b,
        enabled: typeof b.enabled === 'boolean' ? b.enabled : true,
      })),
    };
    persistSplitTree(normalized, true);
    // Keep legacy file safely renamed as backup
    try {
      fs.renameSync(LEGACY_TREE_FILE, `${LEGACY_TREE_FILE}.migrated.bak`);
    } catch {
      // ignore
    }
  }
}

function persistSplitTree(tree, forceAll = false) {
  if (isWritingTree) {
    // Simple re-entrancy guard; since Node is single-threaded for sync I/O,
    // dirty-branch diffing makes each save fast and atomic.
  }
  isWritingTree = true;
  try {
    const branches = Array.isArray(tree.branches) ? tree.branches : [];
    const activeIds = new Set();

    for (const branch of branches) {
      const id = sanitizeId(branch.id || branch.name || `branch_${Date.now()}`);
      branch.id = id;
      activeIds.add(id);

      const serialized = quickBranchHash(branch);
      if (forceAll || branchHashes.get(id) !== serialized) {
        writeJson(branchFilePath(id), branch);
        branchHashes.set(id, serialized);
      }
    }

    // Remove deleted branch files cleanly
    if (fs.existsSync(BRANCHES_DIR)) {
      for (const file of fs.readdirSync(BRANCHES_DIR)) {
        if (!file.endsWith('.json')) continue;
        const id = file.slice(0, -5);
        if (!activeIds.has(id)) {
          try {
            fs.unlinkSync(path.join(BRANCHES_DIR, file));
          } catch {
            // ignore
          }
          branchHashes.delete(id);
        }
      }
    }

    writeJson(TREE_META_FILE, {
      version: 2,
      skillPrompt: tree.skillPrompt ?? DEFAULT_SKILL_PROMPT,
      branchOrder: branches.map((b) => b.id),
      updatedAt: new Date().toISOString(),
    });

    cachedTree = tree;
  } finally {
    isWritingTree = false;
  }
}

export function getWorldTree() {
  if (cachedTree) return cachedTree;

  migrateLegacyTreeIfNeeded();

  if (fs.existsSync(TREE_META_FILE)) {
    let meta;
    try {
      meta = JSON.parse(fs.readFileSync(TREE_META_FILE, 'utf-8'));
    } catch (err) {
      const corruptCopy = `${TREE_META_FILE}.corrupt.${Date.now()}.bak`;
      try {
        fs.copyFileSync(TREE_META_FILE, corruptCopy);
      } catch {
        // ignore
      }
      throw new Error(`worldtree/meta.json 解析失败，已备份至 ${corruptCopy}：${err.message}`);
    }

    const order = Array.isArray(meta.branchOrder) ? meta.branchOrder : [];
    const branches = [];
    const seen = new Set();

    for (const id of order) {
      const fp = branchFilePath(id);
      if (!fs.existsSync(fp)) continue;
      const b = JSON.parse(fs.readFileSync(fp, 'utf-8'));
      if (typeof b.enabled !== 'boolean') b.enabled = true;
      branches.push(b);
      branchHashes.set(b.id, quickBranchHash(b));
      seen.add(b.id);
    }

    // Also load any stray branch files not listed in branchOrder
    if (fs.existsSync(BRANCHES_DIR)) {
      for (const file of fs.readdirSync(BRANCHES_DIR)) {
        if (!file.endsWith('.json')) continue;
        const id = file.slice(0, -5);
        if (seen.has(id)) continue;
        const b = JSON.parse(fs.readFileSync(path.join(BRANCHES_DIR, file), 'utf-8'));
        if (typeof b.enabled !== 'boolean') b.enabled = true;
        branches.push(b);
        branchHashes.set(b.id, quickBranchHash(b));
      }
    }

    cachedTree = {
      skillPrompt: meta.skillPrompt ?? DEFAULT_SKILL_PROMPT,
      branches,
    };
    return cachedTree;
  }

  const initial = {
    skillPrompt: DEFAULT_SKILL_PROMPT,
    branches: [],
  };
  persistSplitTree(initial, true);
  return initial;
}

export function saveWorldTree(tree) {
  persistSplitTree(tree, false);
  return cachedTree;
}

export function listCollection(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .map((f) => readJson(path.join(dir, f), null))
    .filter(Boolean);
}

export function sanitizeId(name) {
  return String(name || 'item')
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, '_')
    .slice(0, 80);
}
