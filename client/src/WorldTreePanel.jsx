import React, { useRef, useState } from 'react';
import {
  TreePine,
  ChevronRight,
  ChevronDown,
  Plus,
  Save,
  Upload,
  Sparkles,
  Pin,
  Wand2,
  Scissors,
  History,
} from 'lucide-react';
import SplitDrawer from './components/SplitDrawer.jsx';
import BackupDrawer from './components/BackupDrawer.jsx';
import BatchSummaryDrawer from './components/BatchSummaryDrawer.jsx';
import NodeEditor from './components/NodeEditor.jsx';

export default function WorldTreePanel({
  tree,
  stats,
  onSaveTree,
  onUploadWorld,
  onReloadTree,
  notify,
  className = '',
}) {
  const [expandedBranches, setExpandedBranches] = useState({});
  const [selectedRef, setSelectedRef] = useState(null);
  const [activeDrawer, setActiveDrawer] = useState(''); // '' | 'skill' | 'split' | 'backup' | 'batch'
  const [skillDraft, setSkillDraft] = useState(tree?.skillPrompt || '');
  const [searchFilter, setSearchFilter] = useState('');

  // Batch summary state
  const [batchTargetBranchId, setBatchTargetBranchId] = useState('');
  const [batchForceAll, setBatchForceAll] = useState(false);
  const [batchRunning, setBatchRunning] = useState(false);
  const [batchProgress, setBatchProgress] = useState(null);
  const batchAbortRef = useRef(null);

  // Split & backup state
  const [splitBranchId, setSplitBranchId] = useState('');
  const [splitMinChars, setSplitMinChars] = useState(1000);
  const [splitAiMode, setSplitAiMode] = useState('anchor');
  const [splitRunning, setSplitRunning] = useState(false);
  const [splitProgress, setSplitProgress] = useState(null);
  const splitAbortRef = useRef(null);
  const [backups, setBackups] = useState([]);

  const branches = tree?.branches || [];
  const selectedBranch = selectedRef ? branches.find((b) => b.id === selectedRef.branchId) : null;
  const selectedNode =
    selectedBranch && selectedRef
      ? (selectedBranch.nodes || []).find((n) => n.id === selectedRef.nodeId)
      : null;

  const updateTree = (mutator) => {
    const cloned = structuredClone(tree);
    mutator(cloned);
    onSaveTree(cloned);
  };

  const loadBackups = async () => {
    try {
      const res = await fetch('/api/worldtree/backups');
      const data = await res.json();
      setBackups(data.backups || []);
    } catch {
      // ignore
    }
  };

  const toggleDrawer = (name) => {
    const next = activeDrawer === name ? '' : name;
    setActiveDrawer(next);
    if (next === 'skill') setSkillDraft(tree?.skillPrompt || '');
    if (next === 'backup') loadBackups();
  };

  const runRuleSplit = async (overrideBranchId = null, overrideNodeId = '') => {
    const branchId = overrideBranchId !== null ? overrideBranchId : splitBranchId;
    try {
      const res = await fetch('/api/worldtree/split/rule', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ branchId, nodeId: overrideNodeId, minChars: Number(splitMinChars) || 1000 }),
      });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error);
      notify(`规则切块完成：处理 ${data.affectedNodes} 条，共 ${data.totalBlocks} 块（已自动备份）`);
      onReloadTree?.();
      loadBackups();
    } catch (err) {
      notify(`规则切块失败：${err.message}`);
    }
  };

  const startAiSplit = async (overrideBranchId = null, overrideNodeId = '') => {
    if (splitRunning) return;
    const branchId = overrideBranchId !== null ? overrideBranchId : splitBranchId;
    setActiveDrawer('split');
    setSplitRunning(true);
    setSplitProgress({ completed: 0, failed: 0, total: 0, lastPath: '', lastDetail: '正在自动备份并准备切块…' });

    const controller = new AbortController();
    splitAbortRef.current = controller;
    try {
      const res = await fetch('/api/worldtree/split/ai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          branchId,
          nodeId: overrideNodeId,
          aiMode: splitAiMode,
          minChars: Number(splitMinChars) || 1000,
          concurrency: 3,
        }),
        signal: controller.signal,
      });
      const reader = res.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buf = '';
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        const parts = buf.split('\n\n');
        buf = parts.pop() || '';
        for (const part of parts) {
          const line = part.trim();
          if (!line.startsWith('data:')) continue;
          const ev = JSON.parse(line.slice(5).trim());
          if (ev.type === 'start') {
            setSplitProgress({
              completed: 0,
              failed: 0,
              total: ev.total,
              lastPath: `已自动备份：${ev.backupId}`,
              lastDetail: ev.total === 0 ? '没有超过门槛字数的条目' : `模型 ${ev.model} 开始智能切块…`,
            });
          } else if (ev.type === 'progress') {
            setSplitProgress({
              completed: ev.completed,
              failed: ev.failed,
              total: ev.total,
              lastPath: ev.path,
              lastDetail: ev.detail,
            });
          } else if (ev.type === 'item_error') {
            setSplitProgress((prev) => ({
              ...(prev || {}),
              completed: ev.completed,
              failed: ev.failed,
              total: ev.total,
              lastPath: `${ev.path} (失败)`,
              lastDetail: ev.error,
            }));
          } else if (ev.type === 'done') {
            notify(`AI 智能切块完成：成功 ${ev.completed} 条，失败 ${ev.failed} 条`);
            onReloadTree?.();
            loadBackups();
          } else if (ev.type === 'error') {
            throw new Error(ev.message);
          }
        }
      }
    } catch (err) {
      if (err.name === 'AbortError') {
        notify('已暂停 AI 切块（已完成部分已落盘）');
        onReloadTree?.();
      } else {
        notify(`AI 切块出错：${err.message}`);
      }
    } finally {
      setSplitRunning(false);
      splitAbortRef.current = null;
    }
  };

  const startBatchGenerate = async () => {
    if (batchRunning) return;
    setActiveDrawer('batch');
    setBatchRunning(true);
    setBatchProgress({ completed: 0, failed: 0, total: 0, lastPath: '', lastSummary: '准备中…' });

    const controller = new AbortController();
    batchAbortRef.current = controller;
    try {
      const res = await fetch('/api/worldtree/generate-summaries', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ branchId: batchTargetBranchId, forceAll: batchForceAll, concurrency: 4 }),
        signal: controller.signal,
      });
      const reader = res.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buf = '';
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        const parts = buf.split('\n\n');
        buf = parts.pop() || '';
        for (const part of parts) {
          const line = part.trim();
          if (!line.startsWith('data:')) continue;
          const ev = JSON.parse(line.slice(5).trim());
          if (ev.type === 'start') {
            setBatchProgress({
              completed: 0,
              failed: 0,
              total: ev.total,
              lastPath: '',
              lastSummary: ev.total === 0 ? '所有目标条目已有合规备注，无需重写' : `使用模型 ${ev.model} 开始生成…`,
            });
          } else if (ev.type === 'progress') {
            setBatchProgress({
              completed: ev.completed,
              failed: ev.failed,
              total: ev.total,
              lastPath: ev.path,
              lastSummary: ev.summary,
            });
          } else if (ev.type === 'item_error') {
            setBatchProgress((prev) => ({
              ...(prev || {}),
              completed: ev.completed,
              failed: ev.failed,
              total: ev.total,
              lastPath: `${ev.path} (失败)`,
              lastSummary: ev.error,
            }));
          } else if (ev.type === 'done') {
            notify(`类比备注生成完成：成功 ${ev.completed} 条，失败 ${ev.failed} 条`);
            onReloadTree?.();
          } else if (ev.type === 'error') {
            throw new Error(ev.message);
          }
        }
      }
    } catch (err) {
      if (err.name === 'AbortError') {
        notify('已暂停批量生成（已完成部分已自动保存）');
        onReloadTree?.();
      } else {
        notify(`批量生成出错：${err.message}`);
      }
    } finally {
      setBatchRunning(false);
      batchAbortRef.current = null;
    }
  };

  return (
    <aside className={`rightbar ${className}`}>
      <div className="panel-header">
        <div className="panel-title">
          <div className="icon-badge accent">
            <TreePine size={15} />
          </div>
          <span>世界树仓库</span>
        </div>
        <div className="toolbar-icons">
          <button
            className={`ghost icon-btn ${activeDrawer === 'split' ? 'active-blue' : ''}`}
            title="双模式切块（本地规则 / AI 智能切块）"
            onClick={() => toggleDrawer('split')}
          >
            <Scissors size={14} />
          </button>
          <button
            className={`ghost icon-btn ${activeDrawer === 'backup' ? 'active-warn' : ''}`}
            title="历史备份与多端导出"
            onClick={() => toggleDrawer('backup')}
          >
            <History size={14} />
          </button>
          <button
            className={`ghost icon-btn ${activeDrawer === 'batch' ? 'active-accent' : ''}`}
            title="一键 AI 批量生成一句话类比备注"
            onClick={() => toggleDrawer('batch')}
          >
            <Wand2 size={14} />
          </button>
          <button
            className={`ghost icon-btn ${activeDrawer === 'skill' ? 'active-accent' : ''}`}
            title="编辑仓库 Skill 规则提示词"
            onClick={() => toggleDrawer('skill')}
          >
            <Sparkles size={14} />
          </button>
          <label className="ghost icon-btn" title="导入单个酒馆世界书 JSON">
            <Upload size={14} />
            <input
              type="file"
              accept=".json"
              hidden
              onChange={(e) => {
                if (e.target.files?.[0]) onUploadWorld(e.target.files[0]);
                e.target.value = '';
              }}
            />
          </label>
          <button
            className="ghost icon-btn"
            title="新建枝干"
            onClick={() => {
              const name = window.prompt('请输入新枝干（大类）名称，例如：饮食与酒类');
              if (!name || !name.trim()) return;
              const id = `branch_${Date.now()}`;
              updateTree((t) => {
                t.branches.push({ id, name: name.trim(), description: '自定义世界树枝干', enabled: true, nodes: [] });
              });
              setExpandedBranches((prev) => ({ ...prev, [id]: true }));
            }}
          >
            <Plus size={14} />
          </button>
        </div>
      </div>

      <div className="tree-stats-bar">
        <div className="row-between">
          <span>
            启用 <strong className="text-accent">{stats?.activeBranchCount || 0}</strong>/{stats?.branchCount || 0} 枝 ·{' '}
            {stats?.activeNodes || 0} 条 · {stats?.activeBlocks || 0} 块
          </span>
          <span>{((stats?.activeChars || 0) / 10000).toFixed(2)} 万字</span>
        </div>
        <div className="row-between muted-xs">
          <span className={(stats?.pinnedNodes || 0) + (stats?.pinnedBlocks || 0) > 0 ? 'text-blue' : ''}>
            🔵 蓝灯：{stats?.pinnedNodes || 0} 条{stats?.pinnedBlocks ? `+${stats.pinnedBlocks}块` : ''} ({stats?.pinnedChars || 0} 字)
          </span>
          <span className={(stats?.greenLightNodes || 0) > 0 ? 'text-accent' : ''}>
            🟢 绿灯：{stats?.greenLightNodes || 0} 条{stats?.alwaysIncludeBlocks ? ` · 🔒必带 ${stats.alwaysIncludeBlocks} 块` : ''}
          </span>
        </div>
        <input
          placeholder="筛选条目名 / 概述..."
          value={searchFilter}
          onChange={(e) => setSearchFilter(e.target.value)}
        />
      </div>

      {branches.length > 0 && (stats?.activeBranchCount || 0) === 0 && (
        <div className="danger-banner sm">
          ⚠️ 当前没有启用任何枝干，世界树不会生效！请勾选至少 1 本世界书。
        </div>
      )}

      {activeDrawer === 'split' && (
        <SplitDrawer
          branches={branches}
          splitBranchId={splitBranchId}
          setSplitBranchId={setSplitBranchId}
          splitMinChars={splitMinChars}
          setSplitMinChars={setSplitMinChars}
          splitAiMode={splitAiMode}
          setSplitAiMode={setSplitAiMode}
          splitRunning={splitRunning}
          splitProgress={splitProgress}
          onRunRuleSplit={runRuleSplit}
          onStartAiSplit={startAiSplit}
          onAbortAiSplit={() => splitAbortRef.current?.abort()}
          onClose={() => setActiveDrawer('')}
        />
      )}

      {activeDrawer === 'backup' && (
        <BackupDrawer
          backups={backups}
          onReloadBackups={loadBackups}
          onReloadTree={onReloadTree}
          notify={notify}
          onClose={() => setActiveDrawer('')}
        />
      )}

      {activeDrawer === 'batch' && (
        <BatchSummaryDrawer
          branches={branches}
          stats={stats}
          targetBranchId={batchTargetBranchId}
          setTargetBranchId={setBatchTargetBranchId}
          forceAll={batchForceAll}
          setForceAll={setBatchForceAll}
          running={batchRunning}
          progress={batchProgress}
          onStart={startBatchGenerate}
          onAbort={() => batchAbortRef.current?.abort()}
          onClose={() => setActiveDrawer('')}
        />
      )}

      {activeDrawer === 'skill' && (
        <div className="drawer drawer-accent">
          <div className="drawer-head">
            <span className="drawer-title accent">Skill 规则提示词（教 AI 如何使用仓库）</span>
            <button className="ghost sm" onClick={() => setActiveDrawer('')}>收起</button>
          </div>
          <textarea rows={6} value={skillDraft} onChange={(e) => setSkillDraft(e.target.value)} />
          <div className="row-end" style={{ marginTop: 8 }}>
            <button onClick={() => setActiveDrawer('')}>取消</button>
            <button
              className="primary"
              onClick={() => {
                updateTree((t) => {
                  t.skillPrompt = skillDraft;
                });
                setActiveDrawer('');
                notify('已保存 Skill 规则提示词');
              }}
            >
              <Save size={13} /> 保存
            </button>
          </div>
        </div>
      )}

      <div className="scroll">
        {selectedNode ? (
          <NodeEditor
            node={selectedNode}
            branchId={selectedRef.branchId}
            splitRunning={splitRunning}
            onBack={() => setSelectedRef(null)}
            onChangeField={(field, val) => {
              updateTree((t) => {
                const b = t.branches.find((x) => x.id === selectedRef.branchId);
                const n = b?.nodes.find((x) => x.id === selectedRef.nodeId);
                if (n) n[field] = val;
              });
            }}
            onDeleteNode={() => {
              if (!window.confirm(`确定删除条目「${selectedNode.name}」？`)) return;
              updateTree((t) => {
                const b = t.branches.find((x) => x.id === selectedRef.branchId);
                if (b) b.nodes = b.nodes.filter((x) => x.id !== selectedRef.nodeId);
              });
              setSelectedRef(null);
            }}
            onRunRuleSplit={runRuleSplit}
            onStartAiSplit={startAiSplit}
            notify={notify}
          />
        ) : (
          branches.map((branch) => {
            const q = searchFilter.trim().toLowerCase();
            const filteredNodes = q
              ? (branch.nodes || []).filter(
                  (n) =>
                    n.name.toLowerCase().includes(q) ||
                    (n.summary || '').toLowerCase().includes(q)
                )
              : branch.nodes || [];

            if (q && filteredNodes.length === 0) return null;
            const isOpen = Boolean(q) || Boolean(expandedBranches[branch.id]);
            const isEnabled = branch.enabled !== false;

            return (
              <div className={`branch-card ${isEnabled ? '' : 'disabled'}`} key={branch.id}>
                <div
                  className="branch-head"
                  onClick={() => setExpandedBranches((p) => ({ ...p, [branch.id]: !p[branch.id] }))}
                >
                  <div className="row-xs">
                    <input
                      type="checkbox"
                      className="inline-check"
                      checked={isEnabled}
                      title="勾选启用该世界书参与检索"
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) =>
                        updateTree((t) => {
                          const b = t.branches.find((x) => x.id === branch.id);
                          if (b) b.enabled = e.target.checked;
                        })
                      }
                    />
                    {isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                    <span className="branch-name">{branch.name}</span>
                    <span className="muted-xs">({filteredNodes.length})</span>
                  </div>
                  <button
                    className="ghost sm"
                    title="在此枝干下新增条目"
                    onClick={(e) => {
                      e.stopPropagation();
                      const name = window.prompt('请输入新条目名称，例如：维斯酒');
                      if (!name || !name.trim()) return;
                      const nodeId = `node_${Date.now()}`;
                      updateTree((t) => {
                        const b = t.branches.find((x) => x.id === branch.id);
                        if (b) {
                          b.nodes.push({
                            id: nodeId,
                            name: name.trim(),
                            aliases: [],
                            summary: '一句简短类比概述，让 AI 一眼判断是否需要展开',
                            summaryGenerated: false,
                            content: '',
                            blocks: [],
                            pinned: false,
                            greenLight: false,
                            images: [],
                          });
                        }
                      });
                      setExpandedBranches((prev) => ({ ...prev, [branch.id]: true }));
                      setSelectedRef({ branchId: branch.id, nodeId });
                    }}
                  >
                    <Plus size={13} />
                  </button>
                </div>

                {isOpen &&
                  filteredNodes.map((node) => {
                    const imgTotal =
                      (node.images?.length || 0) +
                      (node.blocks || []).reduce((s, b) => s + (b.images?.length || 0), 0);
                    return (
                      <div
                        key={node.id}
                        className="node-row"
                        onClick={() => setSelectedRef({ branchId: branch.id, nodeId: node.id })}
                      >
                        <div className="node-name">
                          <span>{node.name}</span>
                          <div className="row-xs">
                            {node.blocks?.length >= 2 && (
                              <span className="badge blue">{node.blocks.length}块</span>
                            )}
                            {imgTotal > 0 && <span className="badge">图×{imgTotal}</span>}
                            <button
                              className={`pin-btn ${node.greenLight && !node.pinned ? 'pinned' : ''}`}
                              style={
                                node.greenLight && !node.pinned
                                  ? { color: '#22c55e', borderColor: 'rgba(34,197,94,0.45)', background: 'rgba(34,197,94,0.12)' }
                                  : undefined
                              }
                              title={
                                node.greenLight
                                  ? '🟢 绿灯已开启：命中关键词时交子代理判断是否展开（点击关闭）'
                                  : '点击开启 🟢 绿灯（命中关键词时交子代理判断是否展开）'
                              }
                              onClick={(e) => {
                                e.stopPropagation();
                                updateTree((t) => {
                                  const b = t.branches.find((x) => x.id === branch.id);
                                  const n = b?.nodes.find((x) => x.id === node.id);
                                  if (n) n.greenLight = !n.greenLight;
                                });
                                notify(node.greenLight ? `已关闭「${node.name}」绿灯` : `已开启「${node.name}」🟢 绿灯触发`);
                              }}
                            >
                              <span style={{ fontSize: 10, lineHeight: 1 }}>{node.greenLight && !node.pinned ? '🟢' : '⚪'}</span>
                            </button>
                            <button
                              className={`pin-btn ${node.pinned ? 'pinned' : ''}`}
                              style={
                                node.pinned
                                  ? { color: '#38bdf8', borderColor: 'rgba(56,189,248,0.45)', background: 'rgba(56,189,248,0.14)' }
                                  : undefined
                              }
                              title={node.pinned ? '🔵 蓝灯常驻中：每轮系统直接注入（点击取消）' : '点击设为 🔵 蓝灯常驻（每轮直接注入）'}
                              onClick={(e) => {
                                e.stopPropagation();
                                updateTree((t) => {
                                  const b = t.branches.find((x) => x.id === branch.id);
                                  const n = b?.nodes.find((x) => x.id === node.id);
                                  if (n) n.pinned = !n.pinned;
                                });
                                notify(node.pinned ? `已取消「${node.name}」蓝灯常驻` : `已将「${node.name}」设为 🔵 蓝灯常驻`);
                              }}
                            >
                              <span style={{ fontSize: 10, lineHeight: 1 }}>{node.pinned ? '🔵' : '○'}</span>
                            </button>
                          </div>
                        </div>
                        <div className="node-summary">{node.summary || '（无概述）'}</div>
                      </div>
                    );
                  })}
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
}
