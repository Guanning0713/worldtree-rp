import React from 'react';
import { Wand2, Square } from 'lucide-react';
import CustomSelect from './CustomSelect.jsx';

export default function BatchSummaryDrawer({
  branches,
  stats,
  targetBranchId,
  setTargetBranchId,
  forceAll,
  setForceAll,
  running,
  progress,
  onStart,
  onAbort,
  onClose,
}) {
  const pct =
    progress && progress.total > 0
      ? Math.round(((progress.completed + progress.failed) / progress.total) * 100)
      : 0;

  return (
    <div className="drawer drawer-accent">
      <div className="drawer-head">
        <span className="drawer-title accent">✨ 一键 AI 生成一句话类比备注</span>
        <button className="ghost sm" onClick={onClose}>收起</button>
      </div>

      <div className="stack-sm">
        <CustomSelect
          value={targetBranchId}
          disabled={running}
          onChange={setTargetBranchId}
          options={[
            { value: '', label: `全部枝干 (${stats?.totalNodes || 0} 条)` },
            ...branches.map((b) => ({
              value: b.id,
              label: `仅《${b.name}》(${(b.nodes || []).length} 条)`,
            })),
          ]}
        />

        <label className="check-row">
          <input
            type="checkbox"
            disabled={running}
            checked={forceAll}
            onChange={(e) => setForceAll(e.target.checked)}
          />
          <span>强制重写所有条目（不勾选则自动跳过已生成好的，支持断点续跑）</span>
        </label>

        {!running ? (
          <button className="primary full-btn" onClick={() => onStart()}>
            <Wand2 size={13} /> 开始生成（自动备份 · 关思考 · 4并发）
          </button>
        ) : (
          <button className="danger full-btn" onClick={onAbort}>
            <Square size={12} /> 暂停（已完成部分已保存）
          </button>
        )}

        {progress && (
          <div className="progress-card">
            <div className="progress-row">
              <span>
                进度：{progress.completed + progress.failed} / {progress.total}
                {progress.failed > 0 && `（失败 ${progress.failed}）`}
              </span>
              <span className="text-accent">{pct}%</span>
            </div>
            <div className="progress-track">
              <div className="progress-fill" style={{ width: `${pct}%` }} />
            </div>
            {progress.lastPath && <div className="progress-path">{progress.lastPath}</div>}
            <div className="progress-detail">{progress.lastSummary}</div>
          </div>
        )}
      </div>
    </div>
  );
}
