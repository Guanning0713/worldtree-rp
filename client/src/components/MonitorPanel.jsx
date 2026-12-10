import React from 'react';
import { Activity, AlertTriangle, CheckCircle2, Trash2, TreePine } from 'lucide-react';

export default function MonitorPanel({ logs, worldTree, treeStats, onClearLogs, className = '' }) {
  const showZeroBranchWarn =
    (worldTree?.branches?.length || 0) > 0 && (treeStats?.activeBranchCount || 0) === 0;

  return (
    <main className={`chat-area ${className}`}>
      <div className="chat-header">
        <div className="row-sm">
          <div className="icon-badge accent">
            <Activity size={16} />
          </div>
          <div>
            <div className="header-title">酒馆请求实时监控 & 防双份体检台</div>
            <div className="muted-xs">实时追踪每一轮查树路径、缓存命中率、子代理轮数与图片交付</div>
          </div>
        </div>
        <button className="danger sm" onClick={onClearLogs}>
          <Trash2 size={13} /> 清空日志
        </button>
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
            <div className="empty-icon">
              <TreePine size={32} />
            </div>
            <h3>等待酒馆 1.18 发来第一条请求…</h3>
            <p>
              1. 左侧填好上游 API Base URL 与 Key，点「实测哪个参数能真正关思考」。<br />
              2. 如想省贵模型额度，可勾选开启「🤖 子代理查树模式」。<br />
              3. 在酒馆把 Custom Endpoint 设为 <code>http://127.0.0.1:3721/v1</code> 发一句剧情，这里会自动做防双份体检并实时展示检索轨迹。
            </p>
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

              {log.toolTrace && log.toolTrace.length > 0 && (
                <div className="trace-list">
                  {log.toolTrace.map((s, i) => (
                    <div className="trace-step" key={i}>
                      <div className="trace-step-head">
                        <span className="trace-tag">
                          {String(s.round).startsWith('子') ? s.round : `R${s.round}`} · {s.tool}
                        </span>
                        <span className="mono-args">{JSON.stringify(s.args)}</span>
                      </div>
                      <div className="trace-preview">{s.resultPreview}</div>
                    </div>
                  ))}
                </div>
              )}

              {log.stats && (
                <div className="stats-pills">
                  <span className="pill green">
                    缓存命中 {log.stats.cacheHitRate}% ({log.stats.cachedTokens}/{log.stats.promptTokens})
                  </span>
                  {log.stats.subAgentRounds > 0 && (
                    <span className="pill blue">
                      🤖 子代理 {log.stats.subAgentRounds} 轮 · 主模型 {log.stats.rounds} 轮
                    </span>
                  )}
                  <span className="pill">工具调用 {log.stats.toolCalls} 次</span>
                  <span className="pill">
                    读取仓库 {log.stats.readPercent}% ({log.stats.readChars} 字)
                  </span>
                  {(log.stats.attachedImages || 0) > 0 && (
                    <span className="pill green">🖼️ 已发图片 {log.stats.attachedImages} 张</span>
                  )}
                  <span className="pill">输出 {log.stats.completionTokens} tok</span>
                </div>
              )}
            </article>
          ))
        )}
      </div>
    </main>
  );
}
