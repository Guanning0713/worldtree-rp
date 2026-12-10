import React from 'react';
import { Scissors, Sparkles, Square } from 'lucide-react';

export default function SplitDrawer({
  branches,
  splitBranchId,
  setSplitBranchId,
  splitMinChars,
  setSplitMinChars,
  splitAiMode,
  setSplitAiMode,
  splitRunning,
  splitProgress,
  onRunRuleSplit,
  onStartAiSplit,
  onAbortAiSplit,
  onClose,
}) {
  const pct =
    splitProgress && splitProgress.total > 0
      ? Math.round(((splitProgress.completed + splitProgress.failed) / splitProgress.total) * 100)
      : 0;

  return (
    <div className="drawer drawer-blue">
      <div className="drawer-head">
        <span className="drawer-title blue">✂️ 双模式切块（切块前自动备份）</span>
        <button className="ghost sm" onClick={onClose}>收起</button>
      </div>

      <div className="stack-sm">
        <div className="grid-branch-num">
          <select
            value={splitBranchId}
            disabled={splitRunning}
            onChange={(e) => setSplitBranchId(e.target.value)}
          >
            <option value="">全部枝干</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                仅《{b.name}》({(b.nodes || []).length}条)
              </option>
            ))}
          </select>
          <input
            type="number"
            min={200}
            step={100}
            value={splitMinChars}
            disabled={splitRunning}
            title="超过多少字才切块"
            onChange={(e) => setSplitMinChars(e.target.value)}
          />
        </div>

        <button className="full-btn" disabled={splitRunning} onClick={() => onRunRuleSplit()}>
          <Scissors size={13} /> 模式 1：本地规则自动切块（免费 · 秒切）
        </button>

        <div className="divider-top stack-xs">
          <select
            value={splitAiMode}
            disabled={splitRunning}
            onChange={(e) => setSplitAiMode(e.target.value)}
          >
            <option value="anchor">模式 2A：AI 无损锚点切块（推荐 · 原文一字不改 + 自动写短概括）</option>
            <option value="yaml_organize">模式 2B：AI 中文 YAML 重排切块（适合极乱纯散文）</option>
          </select>

          {!splitRunning ? (
            <button className="primary full-btn" onClick={() => onStartAiSplit()}>
              <Sparkles size={13} /> 启动 AI 智能切块（自动备份 · 关思考）
            </button>
          ) : (
            <button className="danger full-btn" onClick={onAbortAiSplit}>
              <Square size={12} /> 暂停 AI 切块
            </button>
          )}
        </div>

        {splitProgress && (
          <div className="progress-card">
            <div className="progress-row">
              <span>
                进度：{splitProgress.completed + splitProgress.failed} / {splitProgress.total}
                {splitProgress.failed > 0 && `（失败 ${splitProgress.failed}）`}
              </span>
              <span className="text-blue">{pct}%</span>
            </div>
            <div className="progress-track">
              <div className="progress-fill blue" style={{ width: `${pct}%` }} />
            </div>
            {splitProgress.lastPath && <div className="progress-path">{splitProgress.lastPath}</div>}
            <div className="progress-detail">{splitProgress.lastDetail}</div>
          </div>
        )}
      </div>
    </div>
  );
}
