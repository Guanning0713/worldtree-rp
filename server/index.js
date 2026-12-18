import express from 'express';
import cors from 'cors';
import multer from 'multer';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  ROOT_DIR,
  UPLOADS_DIR,
  LOGS_DIR,
  getConfig,
  getWorldTree,
  saveConfig,
  saveWorldTree,
} from './storage.js';
import { importFromSillyTavern, mergeImportedBranch, parseWorldInfoToBranch } from './importers.js';
import { getTreeStats } from './worldTree.js';
import {
  clearGatewayLogs,
  getGatewayLogs,
  handleGatewayChatCompletions,
  testThinkingParams,
} from './gateway.js';
import { handleBatchGenerateSummaries } from './summaryGenerator.js';
import {
  createTreeBackup,
  handleAiSplitBlocks,
  listTreeBackups,
  restoreTreeBackup,
  runRuleResplit,
} from './splitManager.js';

const app = express();
const PORT = Number(process.env.PORT) || 3721;

function isAllowedOrigin(origin) {
  if (!origin) return true; // Non-browser clients (curl, server-to-server)
  try {
    const u = new URL(origin);
    const h = u.hostname;
    if (h === 'localhost' || h === '127.0.0.1' || h === '::1') return true;
    if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(h)) return true;
    if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(h)) return true;
    if (/^172\.(1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3}$/.test(h)) return true;
    return false;
  } catch {
    return false;
  }
}

// B1: Strict CORS — only allow localhost and private LAN origins, reject any public/evil website
app.use(
  cors({
    origin: (origin, callback) => {
      if (isAllowedOrigin(origin)) return callback(null, true);
      return callback(null, false);
    },
  })
);
app.use(express.json({ limit: '50mb' }));

function isLoopbackRequest(req) {
  const ip = String(req.ip || req.socket?.remoteAddress || '');
  return ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';
}

function maskSecret(secret) {
  const s = String(secret || '').trim();
  if (!s) return '';
  if (s.length <= 8) return '****';
  return `${s.slice(0, 4)}****${s.slice(-4)}`;
}

function sanitizeConfigForClient(cfg) {
  const { apiKey, accessToken, subAgentApiKey, ...rest } = cfg;
  return {
    ...rest,
    hasApiKey: Boolean(apiKey),
    apiKeyMasked: maskSecret(apiKey),
    hasAccessToken: Boolean(accessToken),
    hasSubAgentApiKey: Boolean(subAgentApiKey),
    subAgentApiKeyMasked: maskSecret(subAgentApiKey),
  };
}

// Strict security middleware (B1 + M8):
// 1. Reject ANY cross-origin request from public/untrusted websites (blocks CSRF/DNS-rebinding from evil sites).
// 2. Localhost (127.0.0.1) is allowed without token for convenience.
// 3. Non-local (LAN/mobile/remote) requests to /api/, /v1/, AND /uploads/ MUST provide matching accessToken.
app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin && !isAllowedOrigin(origin)) {
    return res.status(403).json({
      ok: false,
      error: `已拦截来自不受信任来源 (${origin}) 的跨域访问`,
    });
  }

  const lowerPath = String(req.path || '').toLowerCase();
  const isProtected =
    lowerPath.startsWith('/api/') ||
    lowerPath.startsWith('/v1/') ||
    lowerPath.startsWith('/uploads/');
  if (!isProtected) return next();
  if (isLoopbackRequest(req)) return next();

  const token = String(getConfig().accessToken || '').trim();
  if (!token) {
    return res.status(403).json({
      ok: false,
      error: '安全保护：尚未设置多端访问口令，已拒绝非本机访问。请先在电脑本机 http://127.0.0.1:3721 左侧设置「多端访问口令」。',
    });
  }

  const authHeader = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
  const queryToken = String(req.query.token || '').trim();
  const customHeader = String(req.headers['x-worldtree-token'] || '').trim();
  if (authHeader === token || queryToken === token || customHeader === token) {
    return next();
  }
  return res.status(401).json({ ok: false, error: '多端访问口令无效或未提供' });
});

app.use(
  '/uploads',
  (_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    next();
  },
  express.static(UPLOADS_DIR)
);

function getLanAddresses(port) {
  const nets = os.networkInterfaces();
  const urls = [];
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) {
        urls.push(`http://${net.address}:${port}`);
      }
    }
  }
  return urls;
}

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 30 * 1024 * 1024 } });

// ============================================================
// OpenAI-compatible Gateway Endpoints (For SillyTavern 1.18)
// ============================================================

// Pitfall ②: Provide /v1/models so SillyTavern's "Connect / Fetch Models" works seamlessly
app.get('/v1/models', async (_req, res) => {
  const config = getConfig();
  if (config.apiKey && config.apiBaseUrl) {
    try {
      const upstreamUrl = `${config.apiBaseUrl.replace(/\/+$/, '')}/models`;
      const upstreamRes = await fetch(upstreamUrl, {
        headers: { Authorization: `Bearer ${config.apiKey}` },
        signal: AbortSignal.timeout(25000),
      });
      if (upstreamRes.ok) {
        const data = await upstreamRes.json();
        return res.json(data);
      }
    } catch {
      // Fallback below
    }
  }

  const fallbackId = config.defaultModel || 'worldtree-agent';
  res.json({
    object: 'list',
    data: [
      {
        id: fallbackId,
        object: 'model',
        created: Math.floor(Date.now() / 1000),
        owned_by: 'worldtree-gateway',
      },
    ],
  });
});

app.post('/v1/chat/completions', async (req, res) => {
  const config = getConfig();
  const worldTree = getWorldTree();
  await handleGatewayChatCompletions(req, res, { config, worldTree });
});

// ============================================================
// WorldTree Console & Monitor APIs
// ============================================================

app.get('/api/config', (_req, res) => {
  res.json(sanitizeConfigForClient(getConfig()));
});

app.post('/api/config', (req, res) => {
  const body = { ...(req.body || {}) };
  // Never overwrite existing secrets with empty/masked placeholders unless user enters a new value
  if (!body.apiKey || String(body.apiKey).trim() === '') {
    delete body.apiKey;
  }
  if (!body.subAgentApiKey || String(body.subAgentApiKey).trim() === '') {
    delete body.subAgentApiKey;
  }
  if (body.accessToken === undefined) {
    delete body.accessToken;
  }
  delete body.hasApiKey;
  delete body.apiKeyMasked;
  delete body.hasAccessToken;
  delete body.hasSubAgentApiKey;
  delete body.subAgentApiKeyMasked;
  const updated = saveConfig(body);
  res.json(sanitizeConfigForClient(updated));
});

async function fetchUpstreamModelsHandler(req, res) {
  const saved = getConfig();
  const useSub = Boolean(req.body?.useSubAgent);
  const savedBaseUrl = String(useSub ? saved.subAgentBaseUrl : saved.apiBaseUrl || '').trim();
  const requestedBaseUrl = String(req.body?.apiBaseUrl || '').trim();
  const requestedApiKey = String(req.body?.apiKey || '').trim();

  // Prevent sending the saved API key to an arbitrary unsaved base URL (SSRF / key exfiltration guard)
  if (
    requestedBaseUrl &&
    savedBaseUrl &&
    requestedBaseUrl.replace(/\/+$/, '') !== savedBaseUrl.replace(/\/+$/, '') &&
    !requestedApiKey
  ) {
    return res.status(400).json({
      ok: false,
      error: '更换新 Base URL 拉取模型时，请同时填入对应的 API Key 或先保存配置，以防旧 Key 发送到其他地址',
    });
  }

  const baseUrl = requestedBaseUrl || savedBaseUrl;
  const apiKey = requestedApiKey || String(useSub ? saved.subAgentApiKey : saved.apiKey || '').trim();
  if (!baseUrl) {
    return res.status(400).json({ ok: false, error: '请先填写上游 API Base URL' });
  }
  if (!apiKey) {
    return res.status(400).json({ ok: false, error: '请先填写上游 API Key' });
  }
  try {
    const upstreamUrl = `${baseUrl.replace(/\/+$/, '')}/models`;
    const r = await fetch(upstreamUrl, {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(25000),
    });
    if (!r.ok) {
      const txt = await r.text();
      return res.status(r.status).json({ ok: false, error: txt.slice(0, 300) });
    }
    const json = await r.json();
    const ids = Array.isArray(json.data) ? json.data.map((m) => m.id).filter(Boolean) : [];
    res.json({ ok: true, models: ids });
  } catch (err) {
    res.status(502).json({ ok: false, error: err.message });
  }
}

app.get('/api/upstream-models', fetchUpstreamModelsHandler);
app.post('/api/upstream-models', fetchUpstreamModelsHandler);

app.post('/api/gateway/test-thinking', async (req, res) => {
  try {
    const config = getConfig();
    const report = await testThinkingParams(config, req.body?.model);
    res.json({ ok: true, ...report });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.get('/api/gateway/status', (_req, res) => {
  const config = getConfig();
  const tree = getWorldTree();
  const stats = getTreeStats(tree);
  const logs = getGatewayLogs();
  const latest = logs[0] || null;
  const activeBranchNames = (tree.branches || [])
    .filter((b) => b.enabled !== false)
    .map((b) => b.name);

  res.json({
    ok: true,
    port: PORT,
    allowLan: Boolean(config.allowLan),
    lanUrls: config.allowLan ? getLanAddresses(PORT) : [],
    hasApiKey: Boolean(config.apiKey),
    defaultModel: config.defaultModel || '',
    supportsVision: Boolean(config.supportsVision),
    stats,
    activeBranchNames,
    latestLog: latest
      ? {
          id: latest.id,
          time: latest.time,
          model: latest.model,
          status: latest.status,
          hasDuplicateWarning: Boolean(latest.audit?.hasDuplicateWarning),
          toolCalls: latest.toolTrace?.length || 0,
          toolSummary: (latest.toolTrace || []).map((t) => `${t.tool}(${JSON.stringify(t.args)})`),
          stats: latest.stats,
          error: latest.error,
        }
      : null,
  });
});

app.get('/api/gateway/logs', (_req, res) => {
  res.json({ logs: getGatewayLogs() });
});

app.delete('/api/gateway/logs', (_req, res) => {
  clearGatewayLogs();
  res.json({ ok: true });
});

// 导出落盘日志：?format=json|csv  &date=YYYY-MM-DD（留空 = 导出全部）
app.get('/api/gateway/logs/export', (req, res) => {
  try {
    const format = String(req.query.format || 'json').toLowerCase();
    const date = String(req.query.date || '').trim();

    if (!fs.existsSync(LOGS_DIR)) {
      return res.status(404).json({ ok: false, error: '还没有任何日志文件（data/logs 不存在）' });
    }

    const files = fs
      .readdirSync(LOGS_DIR)
      .filter((f) => /^gateway-\d{4}-\d{2}-\d{2}\.jsonl$/.test(f))
      .filter((f) => (date ? f.includes(date) : true))
      .sort();

    if (files.length === 0) {
      return res.status(404).json({ ok: false, error: `没有匹配的日志文件${date ? `（date=${date}）` : ''}` });
    }

    const rows = [];
    for (const f of files) {
      const raw = fs.readFileSync(path.join(LOGS_DIR, f), 'utf8');
      for (const line of raw.split('\n')) {
        const t = line.trim();
        if (!t) continue;
        try {
          rows.push(JSON.parse(t));
        } catch {
          // 跳过损坏行
        }
      }
    }

    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);

    if (format === 'csv') {
      const head = [
        'time','model','status','messageCount','systemChars','totalChars',
        'rounds','toolCalls','readPercent','readChars','attachedImages',
        'promptTokens','cachedTokens','completionTokens','cacheHitRate','durationMs',
        'duplicateHits','tools','error',
      ];
      const esc = (v) => {
        const s = v === null || v === undefined ? '' : String(v);
        return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
      };
      const lines = [head.join(',')];
      for (const r of rows) {
        const s = r.stats || {};
        const a = r.audit || {};
        lines.push(
          [
            r.time, r.model, r.status, a.messageCount, a.systemChars, a.totalChars,
            s.rounds, s.toolCalls, s.readPercent, s.readChars, s.attachedImages,
            s.promptTokens, s.cachedTokens, s.completionTokens, s.cacheHitRate, s.durationMs,
            (a.duplicateHits || []).join('|'),
            (r.toolTrace || []).map((t) => `${t.tool}(${JSON.stringify(t.args)})`).join(' | '),
            r.error,
          ].map(esc).join(',')
        );
      }
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="worldtree-logs-${stamp}.csv"`);
      // BOM 让 Excel 正确识别 UTF-8
      return res.end('\uFEFF' + lines.join('\n'));
    }

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="worldtree-logs-${stamp}.json"`);
    res.end(JSON.stringify({ exportedAt: new Date().toISOString(), files, count: rows.length, logs: rows }, null, 2));
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// 列出已落盘的日志文件
app.get('/api/gateway/logs/files', (_req, res) => {
  try {
    if (!fs.existsSync(LOGS_DIR)) return res.json({ files: [] });
    const files = fs
      .readdirSync(LOGS_DIR)
      .filter((f) => /^gateway-\d{4}-\d{2}-\d{2}\.jsonl$/.test(f))
      .sort()
      .reverse()
      .map((f) => {
        const st = fs.statSync(path.join(LOGS_DIR, f));
        return { name: f, sizeKB: Math.round((st.size / 1024) * 10) / 10, mtime: st.mtime.toISOString() };
      });
    res.json({ files });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.post('/api/import/sillytavern', (req, res) => {
  try {
    const config = getConfig();
    const stDir = req.body?.sillyTavernDataDir || config.sillyTavernDataDir;
    const report = importFromSillyTavern(stDir);
    if (req.body?.sillyTavernDataDir) {
      saveConfig({ sillyTavernDataDir: stDir });
    }
    res.json({ ok: true, report });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.get('/api/worldtree', (_req, res) => {
  const tree = getWorldTree();
  res.json({ tree, stats: getTreeStats(tree) });
});

app.put('/api/worldtree', (req, res) => {
  const body = req.body;
  // M3: Strict schema validation to prevent wiping tree.json with `{}` or invalid payloads
  if (
    !body ||
    typeof body !== 'object' ||
    !Array.isArray(body.branches) ||
    body.branches.some((b) => !b || typeof b !== 'object' || !Array.isArray(b.nodes))
  ) {
    return res.status(400).json({
      ok: false,
      error: '无效的世界树数据结构：必须包含 branches 数组且每个枝干包含 nodes 数组',
    });
  }
  const tree = saveWorldTree(body);
  res.json({ ok: true, tree, stats: getTreeStats(tree) });
});

app.post('/api/worldtree/generate-summaries', async (req, res) => {
  const config = getConfig();
  await handleBatchGenerateSummaries(req, res, { config });
});

// --- Block Splitting (Rule & AI) + Backups ---
app.post('/api/worldtree/split/rule', (req, res) => {
  try {
    const result = runRuleResplit(req.body || {});
    const tree = getWorldTree();
    res.json({ ok: true, ...result, stats: getTreeStats(tree) });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.post('/api/worldtree/split/ai', async (req, res) => {
  const config = getConfig();
  await handleAiSplitBlocks(req, res, { config });
});

app.get('/api/worldtree/backups', (_req, res) => {
  res.json({ backups: listTreeBackups() });
});

app.post('/api/worldtree/backups', (req, res) => {
  const backup = createTreeBackup(req.body?.reason || '手动备份');
  res.json({ ok: true, backup });
});

app.post('/api/worldtree/backups/:id/restore', (req, res) => {
  try {
    const tree = restoreTreeBackup(req.params.id);
    res.json({ ok: true, tree, stats: getTreeStats(tree) });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

// Multi-device Export / Import full WorldTree JSON bundle
app.get('/api/worldtree/export', (_req, res) => {
  const tree = getWorldTree();
  const stamp = new Date().toISOString().slice(0, 10);
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="worldtree-backup-${stamp}.json"`);
  res.send(JSON.stringify(tree, null, 2));
});

app.post('/api/worldtree/import-backup', upload.single('file'), (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ ok: false, error: '未选择备份 JSON 文件' });
    const parsed = JSON.parse(req.file.buffer.toString('utf-8'));
    const nextTree = parsed.tree && Array.isArray(parsed.tree.branches) ? parsed.tree : parsed;
    if (!Array.isArray(nextTree.branches)) {
      throw new Error('不是有效的 WorldTree 备份 JSON 文件');
    }
    createTreeBackup('导入外部备份前自动保护');
    saveWorldTree(nextTree);
    res.json({ ok: true, stats: getTreeStats(nextTree) });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.post('/api/worldtree/upload-world', upload.single('file'), (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: '未选择世界书 JSON 文件' });
    const origName = Buffer.from(req.file.originalname, 'latin1').toString('utf8');
    const raw = JSON.parse(req.file.buffer.toString('utf-8'));
    const branch = parseWorldInfoToBranch(raw, origName);
    branch.enabled = true;
    createTreeBackup(`导入世界书《${branch.name}》前自动保护`);
    const tree = getWorldTree();
    const idx = tree.branches.findIndex((b) => b.id === branch.id);
    if (idx >= 0) tree.branches[idx] = mergeImportedBranch(tree.branches[idx], branch);
    else tree.branches.push(branch);
    saveWorldTree(tree);
    res.json({ ok: true, branch, stats: getTreeStats(tree) });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5MB hard limit

function detectImageExtFromMagicBytes(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return '.png';
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return '.jpg';
  // GIF: GIF87a / GIF89a
  if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38) return '.gif';
  // WebP: RIFF....WEBP
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return '.webp';
  }
  return null;
}

app.post('/api/worldtree/upload-image', upload.single('file'), (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ ok: false, error: '未选择图片' });
    if (req.file.size > MAX_IMAGE_BYTES) {
      return res.status(400).json({
        ok: false,
        error: `图片过大 (${(req.file.size / 1024 / 1024).toFixed(2)}MB)，单张上限为 5MB，请压缩后再上传`,
      });
    }
    const safeExt = detectImageExtFromMagicBytes(req.file.buffer);
    if (!safeExt) {
      return res.status(400).json({
        ok: false,
        error: '文件内容校验失败：仅支持真实 PNG / JPG / GIF / WebP 图片（拒绝伪装文件）',
      });
    }
    const fileName = `img_${Date.now()}_${Math.random().toString(36).slice(2, 7)}${safeExt}`;
    fs.writeFileSync(path.join(UPLOADS_DIR, fileName), req.file.buffer);
    res.json({
      ok: true,
      url: `/uploads/${fileName}`,
      sizeKB: Math.round(req.file.size / 1024),
    });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

// Serve built frontend (compatible with BOTH Express 4 and Express 5!)
const distDir = path.join(ROOT_DIR, 'dist');
if (fs.existsSync(path.join(distDir, 'index.html'))) {
  app.use(express.static(distDir));
  app.use((req, res, next) => {
    if (
      req.method === 'GET' &&
      !req.path.startsWith('/api/') &&
      !req.path.startsWith('/v1/') &&
      !req.path.startsWith('/uploads/')
    ) {
      return res.sendFile(path.join(distDir, 'index.html'));
    }
    next();
  });
} else {
  app.get('/', (_req, res) => {
    res
      .status(503)
      .type('html')
      .send(
        '<!doctype html><meta charset="utf-8"><body style="font-family:sans-serif;background:#111;color:#eee;padding:40px;line-height:1.8"><h2>🌳 WorldTree RP 前端尚未构建</h2><p>请在项目根目录先执行一次：<code>npm run build</code>，然后刷新本页面。</p></body>'
      );
  });
}

let activeServer = null;

export function startServer() {
  if (activeServer) return Promise.resolve(activeServer);
  const bootConfig = getConfig();
  const LISTEN_HOST = bootConfig.allowLan !== false ? '0.0.0.0' : '127.0.0.1';

  return new Promise((resolve, reject) => {
    const srv = app.listen(PORT, LISTEN_HOST, () => {
      activeServer = srv;
      console.log(`[WorldTree Gateway] Listening on ${LISTEN_HOST}:${PORT}`);
      console.log(`[WorldTree Gateway] Local Console: http://127.0.0.1:${PORT}`);
      if (LISTEN_HOST === '0.0.0.0') {
        for (const u of getLanAddresses(PORT)) {
          console.log(`[WorldTree Gateway] Mobile/LAN Console: ${u}`);
        }
      }
      resolve(srv);
    });
    srv.on('error', (err) => {
      console.error(`[WorldTree Gateway] Failed to start on port ${PORT}:`, err.message);
      reject(err);
    });
  });
}

export function stopServer() {
  return new Promise((resolve) => {
    if (!activeServer) return resolve();
    const srv = activeServer;
    activeServer = null;
    srv.close(() => {
      console.log('[WorldTree Gateway] Server stopped.');
      resolve();
    });
  });
}

// Auto-start when launched directly via `node server/index.js` or `npm start`
const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isDirectRun) {
  startServer().catch(() => process.exit(1));
}
