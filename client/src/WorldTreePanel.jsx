import React, { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  TreePine,
  ChevronRight,
  Plus,
  Save,
  Upload,
  Sparkles,
  Wand2,
  Scissors,
  History,
} from 'lucide-react';
import SplitDrawer from './components/SplitDrawer.jsx';
import BackupDrawer from './components/BackupDrawer.jsx';
import BatchSummaryDrawer from './components/BatchSummaryDrawer.jsx';
import NodeEditor from './components/NodeEditor.jsx';
import SideFlyout from './components/SideFlyout.jsx';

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
  const [rightAnchor, setRightAnchor] = useState(null);
  const rightbarRef = useRef(null);
  const [skillDraft, setSkillDraft] = useState(tree?.skillPrompt || '');
  const [searchFilter, setSearchFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('all'); // 'all' | 'blue' | 'green' | 'nosum'
  const [newBranchOpen, setNewBranchOpen] = useState(false);
  const [newBranchName, setNewBranchName] = useState('');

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

  const toggleDrawer = (name, e) => {
    const next = activeDrawer === name ? '' : name;
    setSelectedRef(null);
    setActiveDrawer(next);
    if (next && e?.currentTarget) {
      const btnRect = e.currentTarget.getBoundingClientRect();
      const barRect = rightbarRef.current?.getBoundingClientRect();
      setRightAnchor({
        top: btnRect.top,
        left: barRect ? barRect.left : btnRect.left,
        height: btnRect.height,
      });
    }
    if (next === 'skill') setSkillDraft(tree?.skillPrompt || '');
    if (next === 'backup') loadBackups();
  };

  const openNodeFlyout = (branchId, nodeId, e) => {
    setActiveDrawer('');
    if (selectedRef?.branchId === branchId && selectedRef?.nodeId === nodeId) {
      setSelectedRef(null);
      return;
    }
    if (e?.currentTarget) {
      const rowRect = e.currentTarget.getBoundingClientRect();
      const barRect = rightbarRef.current?.getBoundingClientRect();
      setRightAnchor({
        top: rowRect.top,
        left: barRect ? barRect.left : rowRect.left,
        height: rowRect.height,
      });
    }
    setSelectedRef({ branchId, nodeId });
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

  const rightFlyoutKey = selectedNode
    ? `node:${selectedNode.id}`
    : activeDrawer
      ? `drawer:${activeDrawer}`
      : '';

  const rightFlyoutTitle = selectedNode
    ? `📄 ${selectedNode.name}`
    : activeDrawer === 'split'
      ? '✂️ 双模式智能切块'
      : activeDrawer === 'backup'
        ? '⏪ 历史备份与多端导出'
        : activeDrawer === 'batch'
          ? '🪄 AI 批量生成一句话类比备注'
          : '✨ Skill 规则提示词';

  return (
    <aside ref={rightbarRef} className={`rightbar ${className}`}>
      <div className="panel-header">
        <div className="panel-title">
          <div className="icon-badge accent">
            <TreePine size={15} />
          </div>
          <span>世界树仓库</span>
        </div>
        <div className="toolbar-icons">
          <button
            className={`ghost icon-btn toolbar-flyout-trigger ${activeDrawer === 'split' ? 'active-blue' : ''}`}
            title="双模式切块（本地规则 / AI 智能切块）"
            onClick={(e) => toggleDrawer('split', e)}
          >
            <Scissors size={14} />
          </button>
          <button
            className={`ghost icon-btn toolbar-flyout-trigger ${activeDrawer === 'backup' ? 'active-warn' : ''}`}
            title="历史备份与多端导出"
            onClick={(e) => toggleDrawer('backup', e)}
          >
            <History size={14} />
          </button>
          <button
            className={`ghost icon-btn toolbar-flyout-trigger ${activeDrawer === 'batch' ? 'active-accent' : ''}`}
            title="一键 AI 批量生成一句话类比备注"
            onClick={(e) => toggleDrawer('batch', e)}
          >
            <Wand2 size={14} />
          </button>
          <button
            className={`ghost icon-btn toolbar-flyout-trigger ${activeDrawer === 'skill' ? 'active-accent' : ''}`}
            title="编辑仓库 Skill 规则提示词"
            onClick={(e) => toggleDrawer('skill', e)}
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
              setNewBranchName('');
              setNewBranchOpen(true);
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
        <div className="filter-pills">
          {[
            { id: 'all', label: '全部' },
            { id: 'blue', label: '🔵 蓝灯' },
            { id: 'green', label: '🟢 绿灯' },
            { id: 'nosum', label: '✏️ 待备注' },
          ].map((fp) => (
            <button
              key={fp.id}
              type="button"
              className={`filter-pill ${statusFilter === fp.id ? 'active' : ''}`}
              onClick={() => setStatusFilter(fp.id)}
            >
              {fp.label}
            </button>
          ))}
        </div>
      </div>

      {branches.length > 0 && (stats?.activeBranchCount || 0) === 0 && (
        <div className="danger-banner sm">
          ⚠️ 当前没有启用任何枝干，世界树不会生效！请勾选至少 1 本世界书。
        </div>
      )}

      <div className="scroll">
        {branches.map((branch, bIdx) => {
            const q = searchFilter.trim().toLowerCase();
            const filteredNodes = (branch.nodes || []).filter((n) => {
              if (statusFilter === 'blue' && !n.pinned && !(n.blocks || []).some((b) => b.pinned)) return false;
              if (statusFilter === 'green' && (!n.greenLight || n.pinned)) return false;
              if (statusFilter === 'nosum' && n.summaryGenerated) return false;
              if (!q) return true;
              return n.name.toLowerCase().includes(q) || (n.summary || '').toLowerCase().includes(q);
            });

            if ((q || statusFilter !== 'all') && filteredNodes.length === 0) return null;
            const isOpen = Boolean(q) || statusFilter !== 'all' || Boolean(expandedBranches[branch.id]);
            const isEnabled = branch.enabled !== false;

            return (
              <div
                className={`branch-card ${isEnabled ? '' : 'disabled'} ${isOpen ? 'is-open' : ''}`}
                key={branch.id}
                style={bIdx < 15 ? { animationDelay: `${bIdx * 20}ms` } : undefined}
              >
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
                    <ChevronRight size={14} className="branch-chevron" />
                    <span className="branch-name">{branch.name}</span>
                    <span className="muted-xs tabular">({filteredNodes.length})</span>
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
                    const isSelected = selectedRef?.branchId === branch.id && selectedRef?.nodeId === node.id;
                    return (
                      <div
                        key={node.id}
                        className={`node-row ${isSelected ? 'is-selected' : ''}`}
                        onClick={(e) => openNodeFlyout(branch.id, node.id, e)}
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
                                node.greenLight && !node.pinned
                                  ? '🟢 绿灯已开启：命中关键词时交子代理判断是否展开（点击关闭）'
                                  : '点击切换为 🟢 绿灯触发（自动关闭蓝灯）'
                              }
                              onClick={(e) => {
                                e.stopPropagation();
                                const turningOn = !(node.greenLight && !node.pinned);
                                updateTree((t) => {
                                  const b = t.branches.find((x) => x.id === branch.id);
                                  const n = b?.nodes.find((x) => x.id === node.id);
                                  if (n) {
                                    n.greenLight = turningOn;
                                    if (turningOn) n.pinned = false;
                                  }
                                });
                                notify(turningOn ? `已将「${node.name}」设为 🟢 绿灯触发` : `已关闭「${node.name}」绿灯`);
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
                              title={node.pinned ? '🔵 蓝灯常驻中：每轮系统直接注入（点击取消）' : '点击切换为 🔵 蓝灯常驻（自动关闭绿灯）'}
                              onClick={(e) => {
                                e.stopPropagation();
                                const turningOn = !node.pinned;
                                updateTree((t) => {
                                  const b = t.branches.find((x) => x.id === branch.id);
                                  const n = b?.nodes.find((x) => x.id === node.id);
                                  if (n) {
                                    n.pinned = turningOn;
                                    if (turningOn) n.greenLight = false;
                                  }
                                });
                                notify(turningOn ? `已将「${node.name}」设为 🔵 蓝灯常驻` : `已取消「${node.name}」蓝灯常驻`);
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
          })}
      </div>

      {/* Left-sliding Flyout for Right Toolbar Tools & NodeEditor */}
      <SideFlyout
        side="left"
        width={selectedNode ? 470 : 410}
        openKey={rightFlyoutKey}
        title={rightFlyoutTitle}
        anchorRect={rightAnchor}
        ignoreSelector=".toolbar-flyout-trigger, .node-row"
        onClose={() => {
          setActiveDrawer('');
          setSelectedRef(null);
        }}
      >
        {selectedNode && (
          <NodeEditor
            node={selectedNode}
            branchId={selectedRef.branchId}
            splitRunning={splitRunning}
            onBack={() => setSelectedRef(null)}
            onChangeField={(field, val) => {
              updateTree((t) => {
                const b = t.branches.find((x) => x.id === selectedRef.branchId);
                const n = b?.nodes.find((x) => x.id === selectedRef.nodeId);
                if (!n) return;
                n[field] = val;
                if (field === 'pinned' && val) n.greenLight = false;
                if (field === 'greenLight' && val) n.pinned = false;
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
        )}

        {!selectedNode && activeDrawer === 'split' && (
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

        {!selectedNode && activeDrawer === 'backup' && (
          <BackupDrawer
            backups={backups}
            onReloadBackups={loadBackups}
            onReloadTree={onReloadTree}
            notify={notify}
            onClose={() => setActiveDrawer('')}
          />
        )}

        {!selectedNode && activeDrawer === 'batch' && (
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

        {!selectedNode && activeDrawer === 'skill' && (
          <div className="stack-sm">
            <div className="muted-xs">教 AI 如何使用世界树仓库的底层指令</div>
            <textarea rows={8} value={skillDraft} onChange={(e) => setSkillDraft(e.target.value)} />
            <div className="row-end">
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
      </SideFlyout>
      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {newBranchOpen && (
              <motion.div
                key="new-branch-modal"
                className="modal-backdrop"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.18 }}
                onClick={() => setNewBranchOpen(false)}
              >
                <motion.form
                  className="app-modal"
                  initial={{ opacity: 0, scale: 0.95, y: 8 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.95, y: 6 }}
                  transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                  onClick={(e) => e.stopPropagation()}
                  onSubmit={(e) => {
                    e.preventDefault();
                    const trimmed = newBranchName.trim();
                    if (!trimmed) return;
                    const id = `branch_${Date.now()}`;
                    updateTree((t) => {
                      t.branches.push({
                        id,
                        name: trimmed,
                        description: '自定义世界树枝干',
                        enabled: true,
                        nodes: [],
                      });
                    });
                    setExpandedBranches((prev) => ({ ...prev, [id]: true }));
                    setNewBranchOpen(false);
                    notify(`已新建枝干「${trimmed}」`);
                  }}
                >
                  <div className="modal-title">新建世界树枝干</div>
                  <div className="muted-xs">给新的世界书大类起个名字，例如：饮食与酒类、势力与组织</div>
                  <input
                    autoFocus
                    placeholder="输入枝干名称…"
                    value={newBranchName}
                    onChange={(e) => setNewBranchName(e.target.value)}
                  />
                  <div className="row-end">
                    <button type="button" onClick={() => setNewBranchOpen(false)}>取消</button>
                    <button type="submit" className="primary" disabled={!newBranchName.trim()}>
                      创建枝干
                    </button>
                  </div>
                </motion.form>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </aside>
  );
}
