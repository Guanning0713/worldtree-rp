import React, { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Copy,
  Trash2,
  TreePine,
} from 'lucide-react';

function RollingNum({ value }) {
  return (
    <span className="rolling-num-wrap tabular">
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span
          key={String(value)}
          initial={{ y: -8, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: 8, opacity: 0 }}
          transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
          style={{ display: 'inline-block' }}
        >
          {value}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

export default function MonitorPanel({
  logs,
  worldTree,
  treeStats,
  config,
  onClearLogs,
  notify,
  className = '',
}) {
  const [islandExpanded, setIslandExpanded] = useState(false);

  const showZeroBranchWarn =
    (worldTree?.branches?.length || 0) > 0 && (treeStats?.activeBranchCount || 0) === 0;
  const latestLog = logs[0] || null;
  const isRunning = latestLog?.status === 'running';
  const activeCount = treeStats?.activeBranchCount || 0;
  const totalCount = treeStats?.branchCount || 0;
  const blueCount = (treeStats?.pinnedNodes || 0) + (treeStats?.pinnedBlocks || 0);
  const greenCount = treeStats?.greenLightNodes || 0;

  return (
    <main className={`chat-area ${className}`}>
      {/* Floating Dynamic Island Pill */}
      <div className="island-stage">
        <div
          className={`dynamic-island ${isRunning ? 'is-running' : ''} ${
            showZeroBranchWarn ? 'is-warn' : ''
          } ${islandExpanded ? 'is-expanded' : ''}`}
          onClick={() => setIslandExpanded((v) => !v)}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setIslandExpanded((v) => !v);
            }
          }}
          title="点击展开/收起灵动岛状态与快捷操作"
        >
          <div className="island-pill-bar">
            <div className="island-left">
              <span
                className={`island-dot ${
                  isRunning ? 'pulse' : showZeroBranchWarn ? 'warn' : 'ok'
                }`}
              />
              {isRunning ? (
                <span className="island-primary-text">
                  正在检索 · {latestLog.toolTrace?.length || 0} 次工具
                </span>
              ) : showZeroBranchWarn ? (
                <span className="island-primary-text warn">未启用世界书</span>
              ) : (
                <span className="island-primary-text">
                  {config?.defaultModel || 'WorldTree 网关'}
                </span>
              )}
            </div>

            <div className="island-divider" />

            <div className="island-metrics tabular">
              <span title="已启用世界书枝干">🌳 <RollingNum value={`${activeCount}/${totalCount}`} /></span>
              <span title="蓝灯常驻（条目+块）">🔵 <RollingNum value={blueCount} /></span>
              <span title="绿灯关键词触发条目">🟢 <RollingNum value={greenCount} /></span>
              {latestLog?.stats && (
                <span className="island-metric-accent" title="上一轮缓存命中率">
                  ⚡<RollingNum value={`${latestLog.stats.cacheHitRate}%`} />
                </span>
              )}
            </div>

            <ChevronDown size={13} className="island-chevron" />
          </div>

          {/* Smoothly expanding Dynamic Island body */}
          <div className="island-expand-wrap" onClick={(e) => e.stopPropagation()}>
            <div className="island-expand-inner">
              <div className="island-expand-content">
                <div className="island-sub-row">
                  <span className="muted-xs">酒馆接入地址</span>
                  <div className="row-xs">
                    <code>http://127.0.0.1:3721/v1</code>
                    <button
                      type="button"
                      className="ghost sm"
                      onClick={() => {
                        navigator.clipboard?.writeText('http://127.0.0.1:3721/v1');
                        notify?.('已复制酒馆接入地址');
                      }}
                    >
                      <Copy size={12} /> 复制
                    </button>
                  </div>
                </div>

                {latestLog?.stats && (
                  <div className="island-stat-chips">
                    <span>耗时 {(latestLog.stats.durationMs / 1000).toFixed(1)}s</span>
                    <span>读取 {latestLog.stats.readPercent}%</span>
                    <span>工具 {latestLog.stats.toolCalls} 次</span>
                    {latestLog.stats.greenLightHits > 0 && (
                      <span>🟢 绿灯 {latestLog.stats.greenLightHits}</span>
                    )}
                    {latestLog.stats.subAgentRounds > 0 && (
                      <span>🤖 子代理 {latestLog.stats.subAgentRounds} 轮</span>
                    )}
                  </div>
                )}

                <div className="island-actions">
                  <span className="muted-xs">
                    共记录 {logs.length} 轮监控轨迹
                  </span>
                  <button
                    type="button"
                    className="danger sm"
                    disabled={logs.length === 0}
                    onClick={() => {
                      onClearLogs();
                      setIslandExpanded(false);
                    }}
                  >
                    <Trash2 size={12} /> 清空日志
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {showZeroBranchWarn && (
        <div className="danger-banner">
          <AlertTriangle size={16} />
          <span>当前没有启用任何世界树枝干！网关不会注入任何知识库，请在右侧勾选至少 1 本世界书。</span>
        </div>
      )}

      <div className="chat-messages">
        {logs.length === 0 ? (
          <div className="empty-monitor">
            <div className="empty-icon empty-breathe">
              <TreePine size={32} />
            </div>
            <h3>等待酒馆 1.18 发来第一条请求…</h3>
            <div className="empty-steps">
              <p className="empty-step" style={{ animationDelay: '60ms' }}>
                1. 左侧填好上游 API Base URL 与 Key，点「思考控制 → 实测哪个参数能真正关思考」。
              </p>
              <p className="empty-step" style={{ animationDelay: '150ms' }}>
                2. 如想省贵模型额度，可点开左侧「🤖 子代理查树」开启便宜模型专职查树。
              </p>
              <p className="empty-step" style={{ animationDelay: '240ms' }}>
                3. 在酒馆把 Custom Endpoint 设为 <code>http://127.0.0.1:3721/v1</code> 发一句剧情，这里会自动做防双份体检并实时展示检索轨迹。
              </p>
            </div>
          </div>
        ) : (
          logs.map((log) => (
            <article className="log-card" key={log.id}>
              <div className="log-card-head">
                <div className="row-xs">
                  <span className="log-time">{log.time}</span>
                  <span className="trace-tag">{log.model}</span>
                  <span className={`status-pill ${log.status}`}>
                    {log.status === 'done'
                      ? '完成'
                      : log.status === 'error'
                        ? '出错'
                        : log.status === 'aborted'
                          ? '已停止'
                          : '处理中…'}
                  </span>
                </div>
                {log.stats && (
                  <span className="muted-xs">{(log.stats.durationMs / 1000).toFixed(1)}s</span>
                )}
              </div>

              <div className={`audit-box ${log.audit?.hasDuplicateWarning ? 'warn' : 'ok'}`}>
                {log.audit?.hasDuplicateWarning ? (
                  <AlertTriangle size={15} className="audit-ico warn" />
                ) : (
                  <CheckCircle2 size={15} className="audit-ico ok" />
                )}
                <div>
                  <div>
                    <strong>Prompt 体检：</strong>
                    收到酒馆 {log.audit?.messageCount} 条消息（共 {log.audit?.totalChars} 字，System {log.audit?.systemChars} 字）
                    {log.passthroughStTools > 0 && ` · 已透传酒馆 ${log.passthroughStTools} 个工具`}
                    {log.ignoredStTools > 0 && ` · 已拦截酒馆 ${log.ignoredStTools} 个冲突工具`}
                  </div>
                  {log.audit?.hasDuplicateWarning ? (
                    <div className="text-danger-soft">
                      ⚠️ 检测到酒馆仍在发送已启用世界书内容（请检查全局/角色卡/聊天绑定三层）：
                      {log.audit.duplicateHits.join('、')}
                    </div>
                  ) : (
                    <div className="muted-xs">未检测到重复的世界书正文注入（干净）。</div>
                  )}
                </div>
              </div>

              {log.error && <div className="error-line">错误：{log.error}</div>}

              {log.toolTrace?.length > 0 && (
                <div className="stack-xs">
                  {log.toolTrace.map((t, idx) => (
                    <div className="trace-card" key={idx}>
                      <div className="row-between">
                        <span className="trace-tag">
                          {String(t.round).startsWith('子') ? t.round : `第${t.round}轮`} · {t.tool}
                        </span>
                        <span className="muted-xs">累计读取 {t.readPercent}%</span>
                      </div>
                      <div className="mono-args">{JSON.stringify(t.args)}</div>
                      {t.resultPreview && <pre className="trace-pre">{t.resultPreview}</pre>}
                    </div>
                  ))}
                </div>
              )}

              {log.stats && (
                <div className="stat-chips">
                  <span>主模型 {log.stats.rounds} 轮</span>
                  {log.stats.subAgentRounds > 0 && (
                    <span className="blue">🤖 子代理 {log.stats.subAgentRounds} 轮</span>
                  )}
                  {log.stats.greenLightHits > 0 && (
                    <span className="accent">🟢 绿灯 {log.stats.greenLightHits}</span>
                  )}
                  <span>工具 {log.stats.toolCalls} 次</span>
                  <span className="accent">
                    读取 {log.stats.readPercent}% ({log.stats.readChars} 字)
                  </span>
                  {log.stats.attachedImages > 0 && (
                    <span className="blue">🖼️ 图 {log.stats.attachedImages} 张</span>
                  )}
                  <span className="blue">
                    缓存 {log.stats.cacheHitRate}% ({log.stats.cachedTokens}/{log.stats.promptTokens})
                  </span>
                  <span>输出 {log.stats.completionTokens} tok</span>
                </div>
              )}
            </article>
          ))
        )}
      </div>
    </main>
  );
}
