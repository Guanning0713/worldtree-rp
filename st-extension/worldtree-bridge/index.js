/**
 * WorldTree Bridge Extension for SillyTavern
 * Lightweight real-time status bar & gateway console launcher (PC + Mobile ready).
 * Zero modification to SillyTavern's generation hooks — safe with MVU, Regex, EJS, and all presets.
 */
(() => {
  const LS_KEY = 'worldtree_bridge_settings_v1';

  // M6: Strictly escape any dynamic/model-generated text before inserting into HTML
  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function getDefaultGatewayUrl() {
    const host = window.location.hostname || '127.0.0.1';
    const proto = window.location.protocol === 'https:' ? 'https:' : 'http:';
    return `${proto}//${host}:3721`;
  }

  function loadSettings() {
    try {
      const saved = JSON.parse(localStorage.getItem(LS_KEY) || '{}');
      return {
        gatewayUrl: saved.gatewayUrl || getDefaultGatewayUrl(),
        accessToken: saved.accessToken || '',
      };
    } catch {
      return { gatewayUrl: getDefaultGatewayUrl(), accessToken: '' };
    }
  }

  function saveSettings(next) {
    localStorage.setItem(LS_KEY, JSON.stringify(next));
  }

  function mountBridgeUI() {
    if (document.getElementById('wt-bridge-bar')) return;

    const settings = loadSettings();

    const root = document.createElement('div');
    root.id = 'wt-bridge-bar';
    root.innerHTML = `
      <div id="wt-bridge-card">
        <div class="wt-row">
          <strong style="color:#4ade80;">🌳 WorldTree 实时状态栏</strong>
          <button class="wt-btn" id="wt-close-card">收起</button>
        </div>

        <div class="wt-box" id="wt-status-body">正在连接网关…</div>

        <div class="wt-box" id="wt-latest-body" style="display:none;"></div>

        <div class="wt-row" style="margin-bottom:6px;">
          <button class="wt-btn primary" id="wt-open-console" style="flex:1;">🌳 打开世界树管理台</button>
          <button class="wt-btn" id="wt-copy-v1" title="复制酒馆 Custom Endpoint 地址">复制 /v1</button>
        </div>

        <details style="margin-top:6px;">
          <summary style="cursor:pointer;color:#8c96ad;">网关连接设置（PC / 手机多端）</summary>
          <div style="margin-top:6px;">
            <label style="color:#8c96ad;">网关地址（默认自动跟随当前酒馆 IP:3721）</label>
            <input class="wt-input" id="wt-url-input" value="${settings.gatewayUrl}" />
            <label style="color:#8c96ad;display:block;margin-top:6px;">访问口令（若服务端未设口令请留空）</label>
            <input class="wt-input" id="wt-token-input" type="password" value="${settings.accessToken}" />
            <div style="display:flex;justify-content:flex-end;gap:6px;margin-top:6px;">
              <button class="wt-btn" id="wt-reset-url">自动推导</button>
              <button class="wt-btn primary" id="wt-save-cfg">保存并刷新</button>
            </div>
          </div>
        </details>
      </div>

      <div id="wt-bridge-pill">
        <span class="wt-dot" id="wt-dot"></span>
        <span id="wt-pill-text">🌳 世界树连接中…</span>
      </div>
    `;

    const modal = document.createElement('div');
    modal.id = 'wt-console-modal';
    modal.innerHTML = `
      <div id="wt-console-frame-wrap">
        <div class="wt-row" style="padding:8px 12px;margin:0;background:#161922;border-bottom:1px solid #2a3142;">
          <strong style="color:#4ade80;">🌳 WorldTree 世界树管理台</strong>
          <div style="display:flex;gap:8px;">
            <a id="wt-open-newtab" target="_blank" class="wt-btn" style="text-decoration:none;">新标签打开</a>
            <button class="wt-btn" id="wt-close-modal">✕ 关闭</button>
          </div>
        </div>
        <iframe id="wt-console-iframe" src="about:blank"></iframe>
      </div>
    `;

    document.body.appendChild(root);
    document.body.appendChild(modal);

    const pill = document.getElementById('wt-bridge-pill');
    const card = document.getElementById('wt-bridge-card');
    const dot = document.getElementById('wt-dot');
    const pillText = document.getElementById('wt-pill-text');
    const statusBody = document.getElementById('wt-status-body');
    const latestBody = document.getElementById('wt-latest-body');
    const urlInput = document.getElementById('wt-url-input');
    const tokenInput = document.getElementById('wt-token-input');
    const iframe = document.getElementById('wt-console-iframe');
    const openNewTab = document.getElementById('wt-open-newtab');

    pill.addEventListener('click', () => card.classList.toggle('open'));
    document.getElementById('wt-close-card').addEventListener('click', () => card.classList.remove('open'));

    document.getElementById('wt-open-console').addEventListener('click', () => {
      const cfg = loadSettings();
      const base = cfg.gatewayUrl.replace(/\/+$/, '');
      const url = cfg.accessToken ? `${base}/?token=${encodeURIComponent(cfg.accessToken)}` : base;
      iframe.src = url;
      openNewTab.href = url;
      modal.classList.add('open');
      card.classList.remove('open');
    });

    document.getElementById('wt-close-modal').addEventListener('click', () => {
      modal.classList.remove('open');
    });

    document.getElementById('wt-copy-v1').addEventListener('click', () => {
      const cfg = loadSettings();
      const v1 = `${cfg.gatewayUrl.replace(/\/+$/, '')}/v1`;
      navigator.clipboard?.writeText(v1);
      alert(`已复制网关 API 地址：\n${v1}\n\n请在酒馆 API 设置 → Chat Completion → Custom 中粘贴。`);
    });

    document.getElementById('wt-reset-url').addEventListener('click', () => {
      urlInput.value = getDefaultGatewayUrl();
    });

    document.getElementById('wt-save-cfg').addEventListener('click', () => {
      saveSettings({
        gatewayUrl: urlInput.value.trim() || getDefaultGatewayUrl(),
        accessToken: tokenInput.value.trim(),
      });
      pollStatus();
    });

    async function pollStatus() {
      const cfg = loadSettings();
      const base = cfg.gatewayUrl.replace(/\/+$/, '');
      try {
        const headers = {};
        if (cfg.accessToken) headers['x-worldtree-token'] = cfg.accessToken;
        const res = await fetch(`${base}/api/gateway/status`, { headers });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();

        const activeBranches = data.stats?.activeBranchCount || 0;
        const activeNodes = data.stats?.activeNodes || 0;
        const activeBlocks = data.stats?.activeBlocks || 0;
        const latest = data.latestLog;

        dot.className = 'wt-dot on';
        if (activeBranches === 0) {
          pill.className = 'wt-warn';
          pillText.textContent = '⚠️ 世界树：未启用任何枝干';
        } else {
          pill.className = 'wt-online';
          const cachePart = latest?.stats ? ` · 缓存 ${latest.stats.cacheHitRate}%` : '';
          const toolPart = latest?.status === 'running' ? ' · 检索中…' : '';
          pillText.textContent = `🌳 ${activeBranches}枝(${activeNodes}条)${cachePart}${toolPart}`;
        }

        const safeBranches = (data.activeBranchNames || []).map(escapeHtml).join('、');
        statusBody.innerHTML = `
          <div>状态：<strong style="color:#4ade80;">在线</strong> · 模式：${data.supportsVision ? '视觉识图' : '纯文本'}</div>
          <div>启用枝干：${safeBranches || '<span style="color:#f87171;">无（请在管理台勾选）</span>'}</div>
          <div style="color:#8c96ad;">共 ${activeNodes} 条 / ${activeBlocks} 块</div>
        `;

        if (latest) {
          latestBody.style.display = 'block';
          const warnHtml = latest.hasDuplicateWarning
            ? '<div style="color:#f87171;">⚠️ 检测到酒馆世界书双份重复！</div>'
            : '';
          const statHtml = latest.stats
            ? `<div style="color:#4ade80;">缓存 ${latest.stats.cacheHitRate}% · 查库 ${latest.stats.toolCalls} 次 · 读取 ${latest.stats.readPercent}% · ${(latest.stats.durationMs / 1000).toFixed(1)}s</div>`
            : `<div style="color:#fbbf24;">${latest.status === 'running' ? '正在检索世界树…' : escapeHtml(latest.error || '')}</div>`;
          const toolsHtml =
            latest.toolSummary && latest.toolSummary.length > 0
              ? `<div style="color:#93c5fd;font-size:11px;margin-top:4px;word-break:break-all;">${latest.toolSummary.slice(-3).map(escapeHtml).join('<br/>')}</div>`
              : '';
          latestBody.innerHTML = `
            <div style="color:#8c96ad;">最近一轮 (${escapeHtml(latest.time)} · ${escapeHtml(latest.model)})</div>
            ${warnHtml}
            ${statHtml}
            ${toolsHtml}
          `;
        } else {
          latestBody.style.display = 'none';
        }
      } catch (err) {
        dot.className = 'wt-dot';
        pill.className = 'wt-warn';
        pillText.textContent = '🌳 世界树网关离线';
        statusBody.innerHTML = `<div style="color:#f87171;">无法连接网关 (${escapeHtml(base)})</div><div style="color:#8c96ad;">请确认已启动 WorldTreeRP，或在下方核对网关地址。</div>`;
        latestBody.style.display = 'none';
      }
    }

    pollStatus();
    setInterval(pollStatus, 3000);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountBridgeUI);
  } else {
    mountBridgeUI();
  }
})();
