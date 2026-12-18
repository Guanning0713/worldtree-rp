import React from 'react';
import { RotateCcw } from 'lucide-react';

export default function BackupDrawer({ backups, onReloadBackups, onReloadTree, notify, onClose }) {
  const handleExport = async () => {
    try {
      const res = await fetch('/api/worldtree/export');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `worldtree-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      notify('已导出完整世界树 JSON 备份包');
    } catch (err) {
      notify(`导出失败：${err.message}`);
    }
  };

  const handleImport = async (e) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f || !window.confirm('确定导入该备份包覆盖当前世界树？（导入前会自动备份当前版本）')) return;
    const form = new FormData();
    form.append('file', f);
    const res = await fetch('/api/worldtree/import-backup', { method: 'POST', body: form });
    const data = await res.json();
    if (data.ok) {
      notify(`导入恢复成功：共 ${data.stats.totalNodes} 条 / ${data.stats.totalBlocks} 块`);
      onReloadTree?.();
      onReloadBackups?.();
    } else {
      notify(`导入失败：${data.error}`);
    }
  };

  return (
    <div className="drawer drawer-warn">
      <div className="drawer-head">
        <span className="drawer-title warn">⏪ 历史备份与多端导出</span>
        <div className="row-xs">
          <button className="ghost sm text-blue" onClick={handleExport} title="下载完整世界树 JSON 到本机/手机">
            ⬇️导出
          </button>
          <label className="ghost-label text-accent" title="上传外部世界树 JSON 备份包并覆盖恢复">
            ⬆️导入
            <input type="file" accept=".json" hidden onChange={handleImport} />
          </label>
          <button
            className="ghost sm text-accent"
            onClick={async () => {
              await fetch('/api/worldtree/backups', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ reason: '手动备份' }),
              });
              onReloadBackups?.();
              notify('已创建当前世界树快照备份');
            }}
          >
            +备份
          </button>
          <button className="ghost sm" onClick={onClose}>收起</button>
        </div>
      </div>

      {backups.length === 0 ? (
        <div className="muted-sm">暂无备份，执行任意切块或批量备注前会自动创建快照。</div>
      ) : (
        <div className="backup-list">
          {backups.map((bk) => {
            const rawReason = String(bk.reason || '').trim();
            const isGarbled = !rawReason || /^[?\uFFFD\s]+$/.test(rawReason) || rawReason.includes('???');
            const label = isGarbled ? `自动快照 (${bk.displayTime || bk.id})` : rawReason;
            return (
              <div className="backup-item" key={bk.id}>
                <div className="backup-meta">
                  <div className="backup-reason">{label}</div>
                  <div className="muted-xs tabular">
                    {bk.displayTime} · {bk.nodeCount}条 / {bk.blockCount}块
                  </div>
                </div>
                <button
                  className="ghost sm text-warn"
                  onClick={async () => {
                    if (!window.confirm(`确定还原到「${label} (${bk.displayTime})」？\n（还原前也会自动备份当前状态）`)) return;
                    const res = await fetch(`/api/worldtree/backups/${encodeURIComponent(bk.id)}/restore`, {
                      method: 'POST',
                    });
                    const data = await res.json();
                    if (data.ok) {
                      notify('已还原到所选备份！');
                      onReloadTree?.();
                      onReloadBackups?.();
                    } else {
                      notify(`还原失败：${data.error}`);
                    }
                  }}
                >
                  <RotateCcw size={12} /> 还原
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
