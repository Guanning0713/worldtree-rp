import React from 'react';
import { Scissors, Sparkles, Square } from 'lucide-react';
import CustomSelect from './CustomSelect.jsx';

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
          <CustomSelect
            value={splitBranchId}
            options={[
              { value: '', label: '全部枝干' },
              ...branches.map((b) => ({
                value: b.id,
                label: `仅《${b.name}》(${(b.nodes || []).length}条)`,
              })),
            ]}
            onChange={(val) => {
              if (!splitRunning) setSplitBranchId(val);
            }}
          />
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
          <CustomSelect
            value={splitAiMode}
            options={[
              { value: 'anchor', label: '模式 2A：AI 无损锚点切块（推荐 · 原文不改）' },
              { value: 'yaml_organize', label: '模式 2B：AI 中文 YAML 重排（适合乱散文）' },
            ]}
            onChange={(val) => {
              if (!splitRunning) setSplitAiMode(val);
            }}
          />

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
