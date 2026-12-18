import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ChevronRight, Copy, Download, FlaskConical, RefreshCw, Save, Sparkles } from 'lucide-react';
import WorldTreePanel from './WorldTreePanel.jsx';
import MonitorPanel from './components/MonitorPanel.jsx';
import SnowfallOverlay from './components/SnowfallOverlay.jsx';
import ForgeOverlay from './components/ForgeOverlay.jsx';
import RainOverlay from './components/RainOverlay.jsx';
import SpringOverlay from './components/SpringOverlay.jsx';
import SakuraOverlay from './components/SakuraOverlay.jsx';
import ThemePopover from './components/ThemePopover.jsx';
import SideFlyout from './components/SideFlyout.jsx';
import CustomSelect from './components/CustomSelect.jsx';

export default function App() {
  const [config, setConfig] = useState(null);
  const [worldTree, setWorldTree] = useState({ skillPrompt: '', branches: [] });
  const [treeStats, setTreeStats] = useState({});
  const [logs, setLogs] = useState([]);
  const [models, setModels] = useState([]);
  const [fetchingModels, setFetchingModels] = useState(false);
  const [subModels, setSubModels] = useState([]);
  const [fetchingSubModels, setFetchingSubModels] = useState(false);
  const [testingThinking, setTestingThinking] = useState(false);
  const [thinkingReport, setThinkingReport] = useState(null);
  const [importing, setImporting] = useState(false);
  const [lanUrls, setLanUrls] = useState([]);
  const [mobileTab, setMobileTab] = useState('tree');
  const [authBlocked, setAuthBlocked] = useState(null);
  const [tokenInput, setTokenInput] = useState('');
  const [newApiKey, setNewApiKey] = useState('');
  const [newSubApiKey, setNewSubApiKey] = useState('');
  const [newAccessToken, setNewAccessToken] = useState('');
  const [toast, setToast] = useState('');
  const [activeFlyout, setActiveFlyout] = useState(''); // '' | 'subagent' | 'greenlight' | 'thinking' | 'sync'
  const [flyoutAnchor, setFlyoutAnchor] = useState(null);
  const [theme, setTheme] = useState(() => {
    const saved = localStorage.getItem('worldtree_ui_theme') || 'linear';
    return ['linear', 'spring', 'sakura', 'frost', 'forge', 'rain'].includes(saved) ? saved : 'linear';
  });
  const effectRef = useRef({
    density: (() => {
      const s = Number(localStorage.getItem('worldtree_effect_density'));
      return Number.isFinite(s) && s >= 0.2 && s <= 2.2 ? s : 1.0;
    })(),
    speed: (() => {
      const s = Number(localStorage.getItem('worldtree_effect_speed'));
      return Number.isFinite(s) && s >= 0.3 && s <= 2.2 ? s : 1.0;
    })(),
  });
  const saveTreeTimerRef = useRef(null);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('worldtree_ui_theme', theme);
  }, [theme]);

  const notify = (msg) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? '' : cur)), 2200);
  };

  const toggleFlyout = (key, e) => {
    if (activeFlyout === key) {
      setActiveFlyout('');
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    setFlyoutAnchor({ top: rect.top, right: rect.right, height: rect.height });
    setActiveFlyout(key);
  };

  const loadAll = async () => {
    const cfgRes = await fetch('/api/config');
    if (cfgRes.status === 401 || cfgRes.status === 403) {
      const errData = await cfgRes.json().catch(() => ({}));
      setAuthBlocked({ status: cfgRes.status, message: errData.error || '需要输入多端访问口令' });
      return;
    }
    setAuthBlocked(null);
    const [cfg, wt, lg, st] = await Promise.all([
      cfgRes.json(),
      fetch('/api/worldtree').then((r) => r.json()),
      fetch('/api/gateway/logs').then((r) => r.json()),
      fetch('/api/gateway/status').then((r) => r.json()).catch(() => ({})),
    ]);
    setConfig(cfg);
    setWorldTree(wt.tree);
    setTreeStats(wt.stats);
    setLogs(lg.logs || []);
    setLanUrls(st.lanUrls || []);
  };

  useEffect(() => {
    loadAll();
    const timer = setInterval(() => {
      fetch('/api/gateway/logs')
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (d?.logs) setLogs(d.logs);
        })
        .catch(() => {});
    }, 2000);
    return () => clearInterval(timer);
  }, []);

  const saveConfigNow = async (nextCfg) => {
    const payload = { ...nextCfg };
    if (newApiKey.trim()) payload.apiKey = newApiKey.trim();
    if (newSubApiKey.trim()) payload.subAgentApiKey = newSubApiKey.trim();
    if (newAccessToken !== '') payload.accessToken = newAccessToken.trim();
    const res = await fetch('/api/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const saved = await res.json();
    setConfig(saved);
    if (newApiKey.trim()) setNewApiKey('');
    if (newSubApiKey.trim()) setNewSubApiKey('');
    if (newAccessToken !== '') setNewAccessToken('');
    notify('网关配置已保存（密钥已脱敏保护）');
    return saved;
  };

  const handleFetchModels = async (isSub = false) => {
    if (!config) return;
    isSub ? setFetchingSubModels(true) : setFetchingModels(true);
    try {
      const res = await fetch('/api/upstream-models', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          useSubAgent: isSub,
          apiBaseUrl: isSub ? config.subAgentBaseUrl || '' : config.apiBaseUrl || '',
          apiKey: (isSub ? newSubApiKey : newApiKey).trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error);
      if (isSub) {
        setSubModels(data.models || []);
        if (!config.subAgentModel && data.models?.length > 0) {
          setConfig({ ...config, subAgentModel: data.models[0] });
        }
      } else {
        setModels(data.models || []);
        if (!config.defaultModel && data.models?.length > 0) {
          setConfig({ ...config, defaultModel: data.models[0] });
        }
      }
      notify(`拉取成功：共 ${data.models.length} 个模型（确认无误后点上方「保存」）`);
    } catch (err) {
      notify(`拉取失败：${err.message}（你的 URL 与 Key 均未清空）`);
    } finally {
      isSub ? setFetchingSubModels(false) : setFetchingModels(false);
    }
  };

  const handleTestThinking = async () => {
    if (!config) return;
    setTestingThinking(true);
    setThinkingReport(null);
    try {
      await saveConfigNow(config);
      const res = await fetch('/api/gateway/test-thinking', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: config.defaultModel }),
      });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error);
      setThinkingReport(data);
      notify('关思考参数实测完成，请查看下方结果');
    } catch (err) {
      notify(`实测失败：${err.message}`);
    } finally {
      setTestingThinking(false);
    }
  };

  const handleImportST = async () => {
    setImporting(true);
    try {
      const res = await fetch('/api/import/sillytavern', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sillyTavernDataDir: config?.sillyTavernDataDir || '' }),
      });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error);
      await loadAll();
      notify(`同步完成：共导入 ${data.report.branches.length} 本世界书（已保留已有备注与分块）`);
    } catch (err) {
      notify(`导入失败：${err.message}`);
    } finally {
      setImporting(false);
    }
  };

  const handleSaveTree = (nextTree) => {
    setWorldTree(nextTree);
    if (saveTreeTimerRef.current) clearTimeout(saveTreeTimerRef.current);
    saveTreeTimerRef.current = setTimeout(async () => {
      try {
        const res = await fetch('/api/worldtree', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(nextTree),
        });
        const data = await res.json();
        if (data.stats) setTreeStats(data.stats);
      } catch {
        // ignore transient errors while typing
      }
    }, 450);
  };

  const handleUploadWorld = async (file) => {
    const form = new FormData();
    form.append('file', file);
    const res = await fetch('/api/worldtree/upload-world', { method: 'POST', body: form });
    const data = await res.json();
    if (data.ok) {
      await loadAll();
      notify(`已导入世界书《${data.branch.name}》(${data.branch.nodes.length} 条)`);
    } else {
      notify(`导入失败：${data.error}`);
    }
  };

  if (authBlocked) {
    return (
      <div className="auth-screen">
        <div className="auth-card">
          <h3>🔒 WorldTree 多端安全验证</h3>
          <p>{authBlocked.message}</p>
          {authBlocked.status === 401 && (
            <>
              <input
                type="password"
                placeholder="请输入你在电脑控制台设置的多端访问口令"
                value={tokenInput}
                onChange={(e) => setTokenInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    localStorage.setItem('worldtree_access_token', tokenInput.trim());
                    loadAll();
                  }
                }}
              />
              <button
                className="primary full-btn"
                style={{ marginTop: 12 }}
                onClick={() => {
                  localStorage.setItem('worldtree_access_token', tokenInput.trim());
                  loadAll();
                }}
              >
                解锁访问
              </button>
            </>
          )}
        </div>
      </div>
    );
  }

  if (!config) return null;

  return (
    <>
      {theme === 'spring' && <SpringOverlay effectRef={effectRef} />}
      {theme === 'sakura' && <SakuraOverlay effectRef={effectRef} />}
      {theme === 'frost' && <SnowfallOverlay effectRef={effectRef} />}
      {theme === 'forge' && <ForgeOverlay effectRef={effectRef} />}
      {theme === 'rain' && <RainOverlay effectRef={effectRef} />}
      <div className="mobile-tabs">
        <button className={mobileTab === 'config' ? 'active' : ''} onClick={() => setMobileTab('config')}>
          ⚙️ 网关设置
        </button>
        <button className={mobileTab === 'monitor' ? 'active' : ''} onClick={() => setMobileTab('monitor')}>
          📊 实时监控
        </button>
        <button className={mobileTab === 'tree' ? 'active' : ''} onClick={() => setMobileTab('tree')}>
          🌳 世界树
        </button>
      </div>

      <div className="layout">
        <aside className={`sidebar ${mobileTab !== 'config' ? 'mobile-hidden' : ''}`}>
          <div className="panel-header">
            <div className="panel-title">
              <div className="icon-badge accent">
                <Sparkles size={15} />
              </div>
              <span>WorldTree 网关</span>
            </div>
            <div className="row-xs">
              <ThemePopover
                theme={theme}
                onChangeTheme={setTheme}
                effectRef={effectRef}
                initialDensity={effectRef.current.density}
                initialSpeed={effectRef.current.speed}
              />
              <button className="primary sm" onClick={() => saveConfigNow(config)}>
                <Save size={13} /> 保存
              </button>
            </div>
          </div>

          <div className="scroll stack-md">
            <div className="connect-card">
              <div className="connect-title">酒馆 1.18 零侵入接入</div>
              <div className="connect-step">1. API 选 <strong>Chat Completion → Custom</strong></div>
              <div className="copy-row">
                <code>http://127.0.0.1:3721/v1</code>
                <button
                  className="ghost sm"
                  onClick={() => {
                    navigator.clipboard?.writeText('http://127.0.0.1:3721/v1');
                    notify('已复制网关地址');
                  }}
                >
                  <Copy size={12} />
                </button>
              </div>
              <div className="connect-step">2. 关闭酒馆内对应世界书（全局/卡绑/聊天三层）</div>
              {lanUrls.length > 0 && (
                <div className="lan-block">
                  <div className="text-blue" style={{ fontWeight: 500 }}>📱 局域网 / 手机访问：</div>
                  {lanUrls.slice(0, 2).map((u) => (
                    <div className="copy-row" key={u}>
                      <code className="blue">{u}</code>
                      <button
                        className="ghost sm"
                        onClick={() => {
                          navigator.clipboard?.writeText(u);
                          notify(`已复制：${u}`);
                        }}
                      >
                        <Copy size={12} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="config-section stack-sm">
              <div className="section-title">主模型上游 API</div>
              <div className="field">
                <label>Base URL</label>
                <input
                  value={config.apiBaseUrl || ''}
                  onChange={(e) => setConfig({ ...config, apiBaseUrl: e.target.value })}
                  placeholder="https://api.deepseek.com/v1"
                />
              </div>
              <div className="field">
                <label>API Key（{config.hasApiKey ? `已存 ${config.apiKeyMasked}` : '未配置'}）</label>
                <input
                  type="password"
                  value={newApiKey}
                  onChange={(e) => setNewApiKey(e.target.value)}
                  placeholder={config.hasApiKey ? `已脱敏保护，填新 Key 可更换` : 'sk-...'}
                />
              </div>
              <div className="field">
                <div className="label-row">
                  <span>默认模型名</span>
                  <button className="ghost sm text-accent" onClick={() => handleFetchModels(false)} disabled={fetchingModels}>
                    <RefreshCw size={11} /> {fetchingModels ? '拉取中…' : '拉取模型'}
                  </button>
                </div>
                {models.length > 0 ? (
                  <CustomSelect
                    value={config.defaultModel || ''}
                    placeholder="-- 选择模型 --"
                    options={models}
                    onChange={(val) => setConfig({ ...config, defaultModel: val })}
                  />
                ) : (
                  <input
                    value={config.defaultModel || ''}
                    onChange={(e) => setConfig({ ...config, defaultModel: e.target.value })}
                    placeholder="点右上角拉取或手填"
                  />
                )}
              </div>
              <div className="field">
                <label>🔒 多端访问口令（{config.hasAccessToken ? '已启用' : '未设：仅限本机'}）</label>
                <input
                  type="password"
                  value={newAccessToken}
                  onChange={(e) => setNewAccessToken(e.target.value)}
                  placeholder={config.hasAccessToken ? '已设置口令，输入新值可修改' : '设口令后允许手机/局域网连入'}
                />
                <div className="muted-xs" style={{ marginTop: 3 }}>
                  手机酒馆连局域网 /v1 时，API Key 栏填此口令即可。
                </div>
              </div>
              <label className="check-row">
                <input
                  type="checkbox"
                  checked={Boolean(config.allowLan)}
                  onChange={(e) => saveConfigNow({ ...config, allowLan: e.target.checked })}
                />
                <span>📱 允许局域网 / 手机连入（监听 0.0.0.0，修改后重启生效）</span>
              </label>
            </div>

            <div className="flyout-nav-group">
              {[
                {
                  key: 'subagent',
                  title: '🤖 子代理查树（省主模型额度）',
                  badge: (
                    <span className={`badge ${config.subAgentEnabled ? 'blue' : ''}`}>
                      {config.subAgentEnabled ? '已启用' : '未启用'}
                    </span>
                  ),
                },
                {
                  key: 'greenlight',
                  title: '🟢 绿灯扫描 · 交付设置',
                  badge: (
                    <span className={`badge tabular ${config.greenLightEnabled !== false ? 'blue' : ''}`}>
                      {config.greenLightEnabled !== false
                        ? `深${config.greenLightScanDepth ?? 2} · 限${config.greenLightMaxHits ?? 12}`
                        : '已关闭'}
                    </span>
                  ),
                },
                {
                  key: 'thinking',
                  title: '🧠 思考控制 · 识图 · 隐私日志',
                  badge: (
                    <span className="badge blue">
                      {config.supportsVision ? '视觉' : '纯文本'}
                    </span>
                  ),
                },
                {
                  key: 'sync',
                  title: '📥 从本机酒馆目录批量同步',
                  badge: <span className="muted-xs">同步</span>,
                },
              ].map((item) => {
                const active = activeFlyout === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    className={`flyout-trigger ${active ? 'active' : ''}`}
                    aria-expanded={active}
                    onClick={(e) => toggleFlyout(item.key, e)}
                  >
                    <span className="flyout-active-bar" />
                    <span className="flyout-trigger-label">{item.title}</span>
                    <span className="row-xs">
                      {item.badge}
                      <ChevronRight size={14} className="flyout-trigger-arrow" />
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="muted-xs" style={{ textAlign: 'center', padding: '4px 0 8px', opacity: 0.75 }}>
              WorldTree RP v1.2 · © 2026 Guanning0713 · MIT License
            </div>
          </div>
        </aside>

        <SideFlyout
          openKey={activeFlyout}
          anchorRect={flyoutAnchor}
          onClose={() => setActiveFlyout('')}
          title={
            activeFlyout === 'subagent'
              ? '🤖 子代理查树（省主模型额度）'
              : activeFlyout === 'greenlight'
                ? '🟢 绿灯扫描 · 交付设置'
                : activeFlyout === 'thinking'
                  ? '🧠 思考控制 · 识图 · 隐私日志'
                  : '📥 从本机酒馆目录批量同步'
          }
          badge={
            activeFlyout === 'subagent' ? (
              <span className={`badge ${config.subAgentEnabled ? 'blue' : ''}`}>
                {config.subAgentEnabled ? '已启用' : '未启用'}
              </span>
            ) : activeFlyout === 'greenlight' ? (
              <span className={`badge tabular ${config.greenLightEnabled !== false ? 'blue' : ''}`}>
                {config.greenLightEnabled !== false
                  ? `深${config.greenLightScanDepth ?? 2} · 限${config.greenLightMaxHits ?? 12}`
                  : '已关闭'}
              </span>
            ) : activeFlyout === 'thinking' ? (
              <span className="badge blue">{config.supportsVision ? '视觉' : '纯文本'}</span>
            ) : null
          }
        >
          {activeFlyout === 'subagent' && (
            <>
              <label className="check-row section-toggle">
                <input
                  type="checkbox"
                  checked={Boolean(config.subAgentEnabled)}
                  onChange={(e) => setConfig({ ...config, subAgentEnabled: e.target.checked })}
                />
                <span>开启子代理查树模式</span>
              </label>

              {config.subAgentEnabled && (
                <div className="subagent-box stack-sm">
                  <div className="field">
                    <label>子代理 Base URL</label>
                    <input
                      value={config.subAgentBaseUrl || ''}
                      onChange={(e) => setConfig({ ...config, subAgentBaseUrl: e.target.value })}
                      placeholder="https://api.deepseek.com/v1"
                    />
                  </div>
                  <div className="field">
                    <label>子代理 Key（{config.hasSubAgentApiKey ? `已存 ${config.subAgentApiKeyMasked}` : '未配置'}）</label>
                    <input
                      type="password"
                      value={newSubApiKey}
                      onChange={(e) => setNewSubApiKey(e.target.value)}
                      placeholder={config.hasSubAgentApiKey ? '已脱敏保护，填新值更换' : 'sk-...'}
                    />
                  </div>
                  <div className="field">
                    <div className="label-row">
                      <span>子代理模型</span>
                      <button className="ghost sm text-accent" onClick={() => handleFetchModels(true)} disabled={fetchingSubModels}>
                        <RefreshCw size={11} /> {fetchingSubModels ? '拉取中…' : '拉取子模型'}
                      </button>
                    </div>
                    {subModels.length > 0 ? (
                      <CustomSelect
                        value={config.subAgentModel || ''}
                        placeholder="-- 选择子模型 --"
                        options={subModels}
                        onChange={(val) => setConfig({ ...config, subAgentModel: val })}
                      />
                    ) : (
                      <input
                        value={config.subAgentModel || ''}
                        onChange={(e) => setConfig({ ...config, subAgentModel: e.target.value })}
                        placeholder="如 deepseek-flash"
                      />
                    )}
                  </div>
                  <div className="grid-2-uneven">
                    <div className="field">
                      <label>主模型轮数</label>
                      <CustomSelect
                        value={String(config.mainMaxRoundsAfterSubAgent || 1)}
                        options={[
                          { value: '1', label: '1 次（最省 · 直接写）' },
                          { value: '2', label: '2 次（可补查 1 次）' },
                        ]}
                        onChange={(val) => setConfig({ ...config, mainMaxRoundsAfterSubAgent: Number(val) })}
                      />
                    </div>
                    <div className="field">
                      <label>历史条数</label>
                      <input
                        type="number"
                        min={2}
                        max={20}
                        value={config.subAgentHistoryTurns || 6}
                        onChange={(e) => setConfig({ ...config, subAgentHistoryTurns: Number(e.target.value) || 6 })}
                      />
                    </div>
                  </div>
                </div>
              )}
              <button className="primary full-btn" onClick={() => saveConfigNow(config)}>
                <Save size={13} /> 保存子代理配置
              </button>
            </>
          )}

          {activeFlyout === 'greenlight' && (
            <>
              <label className="check-row section-toggle">
                <input
                  type="checkbox"
                  checked={config.greenLightEnabled !== false}
                  onChange={(e) => saveConfigNow({ ...config, greenLightEnabled: e.target.checked })}
                />
                <span>开启 🟢 绿灯关键词扫描（命中交 AI 判断开关）</span>
              </label>

              {config.greenLightEnabled !== false && (
                <div className="subagent-box stack-sm">
                  <div className="field">
                    <label>扫描范围</label>
                    <CustomSelect
                      value={config.greenLightScanScope || 'user'}
                      options={[
                        { value: 'user', label: '仅扫用户发言（推荐，防自激）' },
                        { value: 'both', label: '同时扫用户与 AI 回复' },
                      ]}
                      onChange={(val) => setConfig({ ...config, greenLightScanScope: val })}
                    />
                  </div>
                  <div className="grid-2">
                    <div className="field">
                      <label>扫描深度（最近条数）</label>
                      <input
                        type="number"
                        min={1}
                        max={20}
                        value={config.greenLightScanDepth ?? 2}
                        onChange={(e) =>
                          setConfig({
                            ...config,
                            greenLightScanDepth: Math.max(1, Math.min(20, Number(e.target.value) || 2)),
                          })
                        }
                      />
                    </div>
                    <div className="field">
                      <label>单轮最大候选数</label>
                      <input
                        type="number"
                        min={1}
                        max={50}
                        value={config.greenLightMaxHits ?? 12}
                        onChange={(e) =>
                          setConfig({
                            ...config,
                            greenLightMaxHits: Math.max(1, Math.min(50, Number(e.target.value) || 12)),
                          })
                        }
                      />
                    </div>
                  </div>
                  <div className="muted-xs">自动忽略 1 字短词，修改深度/上限后点下方保存生效。</div>
                </div>
              )}

              <label className="check-row">
                <input
                  type="checkbox"
                  checked={config.includeSiblingBlockSummaries !== false}
                  onChange={(e) => saveConfigNow({ ...config, includeSiblingBlockSummaries: e.target.checked })}
                />
                <span>👁️ 交付主模型时附带「同条目其余块概览」（防吃书）</span>
              </label>

              <button className="primary full-btn" onClick={() => saveConfigNow(config)}>
                <Save size={13} /> 保存绿灯与交付设置
              </button>
            </>
          )}

          {activeFlyout === 'thinking' && (
            <>
              <div className="grid-2">
                <div className="field">
                  <label>查树轮思考</label>
                  <CustomSelect
                    value={config.toolThinkingMode || 'disabled'}
                    options={[
                      { value: 'disabled', label: '强制关闭' },
                      { value: 'low', label: 'low' },
                      { value: 'passthrough', label: '不干预' },
                    ]}
                    onChange={(val) => setConfig({ ...config, toolThinkingMode: val })}
                  />
                </div>
                <div className="field">
                  <label>正文轮思考</label>
                  <CustomSelect
                    value={config.finalThinkingMode || 'disabled'}
                    options={[
                      { value: 'disabled', label: '强制关闭' },
                      { value: 'low', label: 'low' },
                      { value: 'passthrough', label: '不干预' },
                    ]}
                    onChange={(val) => setConfig({ ...config, finalThinkingMode: val })}
                  />
                </div>
              </div>
              <div className="field">
                <label>关思考附加 JSON</label>
                <input
                  className="mono"
                  value={config.disableThinkingParamsJson || ''}
                  onChange={(e) => setConfig({ ...config, disableThinkingParamsJson: e.target.value })}
                />
              </div>
              <button className="full-btn" onClick={handleTestThinking} disabled={testingThinking}>
                <FlaskConical size={14} /> {testingThinking ? '正在实测…' : '实测哪个参数能真正关思考'}
              </button>

              {thinkingReport && (
                <div className="stack-xs">
                  {thinkingReport.results.map((r, i) => (
                    <div className={`probe-card ${r.thinkingDisabled ? 'ok' : ''}`} key={i}>
                      <div className="row-between">
                        <span className={r.thinkingDisabled ? 'text-accent' : ''}>
                          {r.ok ? (r.thinkingDisabled ? '✅ 已关思考' : '⚠️ 仍在思考') : `❌ ${r.status}`} · {r.label}
                        </span>
                        {r.ok && (
                          <button
                            className="ghost sm text-accent"
                            onClick={() => saveConfigNow({ ...config, disableThinkingParamsJson: r.paramsJson })}
                          >
                            采用
                          </button>
                        )}
                      </div>
                      <div className="muted-xs tabular">{r.durationMs}ms · {r.detail}</div>
                    </div>
                  ))}
                </div>
              )}

              <label className="check-row">
                <input
                  type="checkbox"
                  checked={Boolean(config.disableMainTools)}
                  onChange={(e) => saveConfigNow({ ...config, disableMainTools: e.target.checked })}
                />
                <span>
                  🛡️ 破限强兼容：不向主模型挂载 tools
                  <span className="muted-xs">（配合子代理查树或仅蓝灯常驻）</span>
                </span>
              </label>

              <label className="check-row">
                <input
                  type="checkbox"
                  checked={Boolean(config.streamTraceToReasoning)}
                  onChange={(e) => setConfig({ ...config, streamTraceToReasoning: e.target.checked })}
                />
                <span>查树时向酒馆思考框推送 [检索] 日志</span>
              </label>

              <label className="check-row">
                <input
                  type="checkbox"
                  checked={config.enableGatewayLogs !== false}
                  onChange={(e) => saveConfigNow({ ...config, enableGatewayLogs: e.target.checked })}
                />
                <span>
                  把审计日志写入本地 <code>data/logs/</code>
                  {config.enableGatewayLogs === false && (
                    <strong className="text-accent"> （已关闭）</strong>
                  )}
                </span>
              </label>

              <label className="check-row">
                <input
                  type="checkbox"
                  checked={Boolean(config.supportsVision)}
                  onChange={(e) => saveConfigNow({ ...config, supportsVision: e.target.checked })}
                />
                <span>
                  模型支持识图（{config.supportsVision ? <strong className="text-accent">视觉模式</strong> : '纯文本：图片隐身'}）
                </span>
              </label>

              {config.supportsVision && (
                <label className="check-row indent text-blue">
                  <input
                    type="checkbox"
                    checked={config.autoAttachImages !== false}
                    onChange={(e) => saveConfigNow({ ...config, autoAttachImages: e.target.checked })}
                  />
                  <span>展开块/条目时自动附带关联图片（推荐）</span>
                </label>
              )}

              <button className="primary full-btn" onClick={() => saveConfigNow(config)}>
                <Save size={13} /> 保存思考与识图设置
              </button>
            </>
          )}

          {activeFlyout === 'sync' && (
            <>
              <div className="field">
                <label>本机酒馆 data/default-user 目录</label>
                <input
                  value={config.sillyTavernDataDir || ''}
                  onChange={(e) => setConfig({ ...config, sillyTavernDataDir: e.target.value })}
                  placeholder="例如 C:\Tavern\SillyTavern\data\default-user"
                />
              </div>
              <button className="primary full-btn" onClick={handleImportST} disabled={importing}>
                <Download size={13} /> {importing ? '同步中…' : '从酒馆目录同步世界书（保留备注）'}
              </button>
            </>
          )}
        </SideFlyout>

        <MonitorPanel
          logs={logs}
          worldTree={worldTree}
          treeStats={treeStats}
          config={config}
          notify={notify}
          className={mobileTab !== 'monitor' ? 'mobile-hidden' : ''}
          onClearLogs={async () => {
            await fetch('/api/gateway/logs', { method: 'DELETE' });
            setLogs([]);
          }}
        />

        <WorldTreePanel
          tree={worldTree}
          stats={treeStats}
          className={mobileTab !== 'tree' ? 'mobile-hidden' : ''}
          onSaveTree={handleSaveTree}
          onUploadWorld={handleUploadWorld}
          onReloadTree={loadAll}
          notify={notify}
        />

        <AnimatePresence>
          {toast && (
            <motion.div
              key="toast"
              className="snackbar"
              initial={{ opacity: 0, y: 16, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 10, scale: 0.96 }}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            >
              <span className="snackbar-dot" />
              <span>{toast}</span>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </>
  );
}
