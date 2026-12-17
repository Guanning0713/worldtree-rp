import React, { useRef } from 'react';
import { Image as ImageIcon, Pin, Scissors, Trash2 } from 'lucide-react';

const MAX_IMAGES_PER_NODE = 30;
const MAX_IMAGE_MB = 5;

function compressImageFile(file) {
  return new Promise((resolve) => {
    const img = new Image();
    const objUrl = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(objUrl);
      const MAX_SIDE = 1280;
      let { width, height } = img;
      if (width <= MAX_SIDE && height <= MAX_SIDE && file.size <= 600 * 1024) {
        return resolve(file);
      }
      if (width > height && width > MAX_SIDE) {
        height = Math.round((height * MAX_SIDE) / width);
        width = MAX_SIDE;
      } else if (height >= width && height > MAX_SIDE) {
        width = Math.round((width * MAX_SIDE) / height);
        height = MAX_SIDE;
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      canvas.getContext('2d').drawImage(img, 0, 0, width, height);
      canvas.toBlob(
        (blob) => {
          if (!blob) return resolve(file);
          const baseName = file.name.replace(/\.[^.]+$/, '');
          resolve(new File([blob], `${baseName}.jpg`, { type: 'image/jpeg' }));
        },
        'image/jpeg',
        0.86
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(objUrl);
      resolve(file);
    };
    img.src = objUrl;
  });
}

export default function NodeEditor({
  node,
  branchId,
  splitRunning,
  onBack,
  onChangeField,
  onDeleteNode,
  onRunRuleSplit,
  onStartAiSplit,
  notify,
}) {
  const blockTextareaRefs = useRef({});

  const uploadImageAndPromptMeta = async (file, currentCount) => {
    if (currentCount >= MAX_IMAGES_PER_NODE) {
      notify(`最多存放 ${MAX_IMAGES_PER_NODE} 张图片`);
      return null;
    }
    if (file.size > MAX_IMAGE_MB * 1024 * 1024) {
      notify(`图片过大 (${(file.size / 1024 / 1024).toFixed(2)}MB)，单张上限 ${MAX_IMAGE_MB}MB，已拒绝上传`);
      return null;
    }

    const defaultTitle = file.name.replace(/\.[^.]+$/, '').slice(0, 20);
    const title = window.prompt('请输入图片名称（AI 按此名称调取，如：三视图、战斗服、地图）：', defaultTitle);
    if (!title || !title.trim()) {
      notify('已取消上传：图片名称不能为空');
      return null;
    }

    const caption = window.prompt(
      '【必填】请输入图片备注（描述图里画了什么，AI 扫描时靠这句决定要不要看图）：',
      ''
    );
    if (!caption || !caption.trim()) {
      notify('已取消上传：必须填写图片备注，否则 AI 不知道这张图是什么');
      return null;
    }

    const compressed = await compressImageFile(file);
    const form = new FormData();
    form.append('file', compressed);
    const res = await fetch('/api/worldtree/upload-image', { method: 'POST', body: form });
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || '上传失败');

    notify(`图片「${title.trim()}」已上传（压缩后 ${data.sizeKB || '?'}KB）`);
    return {
      id: `img_${Date.now()}`,
      title: title.trim(),
      caption: caption.trim(),
      url: data.url,
      sizeKB: data.sizeKB || 0,
    };
  };

  const handleEntryImageUpload = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const item = await uploadImageAndPromptMeta(file, (node.images || []).length);
      if (!item) return;
      onChangeField('images', [...(node.images || []), item]);
    } catch (err) {
      notify(`图片上传失败：${err.message}`);
    }
  };

  const handleBlockImageUpload = async (e, bIdx) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const blk = (node.blocks || [])[bIdx];
      const item = await uploadImageAndPromptMeta(file, (blk?.images || []).length);
      if (!item) return;
      const nextBlocks = structuredClone(node.blocks || []);
      nextBlocks[bIdx].images = [...(nextBlocks[bIdx].images || []), item];
      onChangeField('blocks', nextBlocks);
    } catch (err) {
      notify(`块图片上传失败：${err.message}`);
    }
  };

  return (
    <div className="stack-md">
      <div className="row-between">
        <button onClick={onBack}>← 返回世界树</button>
        <div className="row-xs">
          <button
            title="用 AI 对这一条执行智能切块（自动备份）"
            disabled={splitRunning}
            onClick={() => onStartAiSplit(branchId, node.id)}
          >
            <Scissors size={13} /> AI 切这条
          </button>
          <button className="danger" onClick={onDeleteNode}>
            <Trash2 size={13} /> 删除
          </button>
        </div>
      </div>

      <div className="field">
        <label>条目名称（精确匹配主键）</label>
        <input value={node.name} onChange={(e) => onChangeField('name', e.target.value)} />
      </div>

      <div className="field">
        <label>别名 / 触发词（逗号分隔，去符号数字后精确匹配）</label>
        <input
          value={(node.aliases || []).join(', ')}
          onChange={(e) =>
            onChangeField(
              'aliases',
              e.target.value
                .split(/[,，]/)
                .map((s) => s.trim())
                .filter(Boolean)
            )
          }
        />
      </div>

      <div className="field">
        <label>第 1 层 · 短概括（条目级一句话类比，AI 搜到后先看这句）</label>
        <textarea
          rows={2}
          value={node.summary || ''}
          onChange={(e) => onChangeField('summary', e.target.value)}
        />
      </div>

      <div className="stack-xs">
        <label className="check-row warn-check">
          <input
            type="checkbox"
            checked={Boolean(node.pinned)}
            onChange={(e) => onChangeField('pinned', e.target.checked)}
          />
          <span>🔵 设为「蓝灯常驻」（每轮系统直接注入，不询问子代理）</span>
        </label>
        <label className="check-row">
          <input
            type="checkbox"
            checked={Boolean(node.greenLight)}
            onChange={(e) => onChangeField('greenLight', e.target.checked)}
          />
          <span>🟢 开启「绿灯触发」（对话命中名称/别名时，由网关触发并交子代理判断是否展开与挑块）</span>
        </label>
      </div>

      <div className="field">
        <div className="label-row">
          <span className="text-accent">第 2/3 层 · 长概括分块列表（{(node.blocks || []).length} 块）</span>
          <div className="row-xs">
            <button
              className="ghost sm text-blue"
              title="按正文中的 === 块名 === / --- 符号或规则重切"
              onClick={() => onRunRuleSplit(branchId, node.id)}
            >
              按符号/规则重切
            </button>
            <button
              className="ghost sm text-accent"
              onClick={() => {
                const title = window.prompt('输入新块名称（如：外貌、技能、背景）：');
                if (!title || !title.trim()) return;
                onChangeField('blocks', [
                  ...(node.blocks || []),
                  {
                    id: `blk_${Date.now()}`,
                    title: title.trim(),
                    summary: '',
                    summaryGenerated: false,
                    content: '',
                    images: [],
                  },
                ]);
              }}
            >
              + 新增块
            </button>
          </div>
        </div>

        <div className="muted-xs" style={{ marginBottom: 6 }}>
          💡 在下方正文里单独一行敲 <code>=== 块名 ===</code> 或 <code>---</code> 点重切，或直接在块内光标处拆分/合并；每块可单独配图。
        </div>

        {Array.isArray(node.blocks) && node.blocks.length > 0 && (
          <div className="stack-xs">
            {node.blocks.map((blk, bIdx) => (
              <details className="block-card" key={blk.id || bIdx}>
                <summary className="block-summary">
                  <span className="block-summary-left">
                    <strong className="text-blue">#{blk.title}</strong>
                    {blk.pinned && <span className="badge blue">🔵蓝灯</span>}
                    {blk.alwaysInclude && <span className="badge">🔒必带</span>}
                    {(blk.images || []).length > 0 && (
                      <span className="badge">图×{blk.images.length}</span>
                    )}
                    <span className="muted-xs">{blk.summary}</span>
                  </span>
                  <span className="muted-xs">{String(blk.content || '').length} 字</span>
                </summary>

                <div className="block-body stack-xs">
                  <div className="row-wrap">
                    <input
                      className="flex-1"
                      value={blk.title}
                      placeholder="块标题"
                      onChange={(e) => {
                        const next = structuredClone(node.blocks);
                        next[bIdx].title = e.target.value;
                        onChangeField('blocks', next);
                      }}
                    />
                    <button
                      className="sm"
                      title="在下方块正文点好光标位置，点击从光标处拆成两块"
                      onClick={() => {
                        const ta = blockTextareaRefs.current[blk.id || bIdx];
                        const text = String(blk.content || '');
                        const pos = ta && typeof ta.selectionStart === 'number' ? ta.selectionStart : -1;
                        if (pos <= 0 || pos >= text.length) {
                          notify('请先在块正文里点击你想切开的位置，再点拆分');
                          return;
                        }
                        const newTitle = window.prompt('输入拆分出的新块名称：', `${blk.title}_2`);
                        if (!newTitle || !newTitle.trim()) return;
                        const next = structuredClone(node.blocks);
                        next[bIdx].content = text.slice(0, pos).trim();
                        const second = text.slice(pos).trim();
                        next.splice(bIdx + 1, 0, {
                          id: `blk_${Date.now()}`,
                          title: newTitle.trim(),
                          summary: second.slice(0, 45) + (second.length > 45 ? '…' : ''),
                          summaryGenerated: false,
                          content: second,
                          images: [],
                        });
                        onChangeField('blocks', next);
                        notify(`已拆分为「${blk.title}」和「${newTitle.trim()}」`);
                      }}
                    >
                      ✂️ 光标拆分
                    </button>
                    {bIdx < node.blocks.length - 1 && (
                      <button
                        className="sm"
                        title="把下一块合并进当前块"
                        onClick={() => {
                          const nextBlk = node.blocks[bIdx + 1];
                          if (!window.confirm(`确定把「${nextBlk.title}」合并进「${blk.title}」？`)) return;
                          const next = structuredClone(node.blocks);
                          next[bIdx].content = `${next[bIdx].content || ''}\n\n${nextBlk.content || ''}`.trim();
                          next[bIdx].images = [...(next[bIdx].images || []), ...(nextBlk.images || [])];
                          next.splice(bIdx + 1, 1);
                          onChangeField('blocks', next);
                          notify(`已将「${nextBlk.title}」合并入「${blk.title}」`);
                        }}
                      >
                        ⬇️ 合并下块
                      </button>
                    )}
                    <button
                      className="danger sm"
                      onClick={() => {
                        if (!window.confirm(`确定删除块「${blk.title}」？`)) return;
                        onChangeField(
                          'blocks',
                          node.blocks.filter((_, i) => i !== bIdx)
                        );
                      }}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>

                  <div className="row-wrap" style={{ gap: 12 }}>
                    <label className="check-row" style={{ margin: 0, fontSize: 12 }}>
                      <input
                        type="checkbox"
                        checked={Boolean(blk.pinned)}
                        onChange={(e) => {
                          const next = structuredClone(node.blocks);
                          next[bIdx].pinned = e.target.checked;
                          onChangeField('blocks', next);
                        }}
                      />
                      <span>🔵 蓝灯常驻块（每轮直接注入）</span>
                    </label>
                    <label className="check-row" style={{ margin: 0, fontSize: 12 }}>
                      <input
                        type="checkbox"
                        checked={Boolean(blk.alwaysInclude)}
                        onChange={(e) => {
                          const next = structuredClone(node.blocks);
                          next[bIdx].alwaysInclude = e.target.checked;
                          onChangeField('blocks', next);
                        }}
                      />
                      <span>🔒 随行固定块（触发本条目时必带，不问子代理）</span>
                    </label>
                  </div>

                  <input
                    value={blk.summary || ''}
                    placeholder="块短描述（15~30字，让 AI 判断要不要读这块）"
                    onChange={(e) => {
                      const next = structuredClone(node.blocks);
                      next[bIdx].summary = e.target.value;
                      onChangeField('blocks', next);
                    }}
                  />

                  <textarea
                    ref={(el) => {
                      blockTextareaRefs.current[blk.id || bIdx] = el;
                    }}
                    rows={5}
                    value={blk.content || ''}
                    onChange={(e) => {
                      const next = structuredClone(node.blocks);
                      next[bIdx].content = e.target.value;
                      onChangeField('blocks', next);
                    }}
                  />

                  <div className="block-img-area">
                    <div className="label-row">
                      <span className="muted-xs">该块专属图片（{(blk.images || []).length} 张）</span>
                      <label className="ghost-label text-accent">
                        <ImageIcon size={12} /> 给这块配图
                        <input type="file" accept="image/*" hidden onChange={(e) => handleBlockImageUpload(e, bIdx)} />
                      </label>
                    </div>
                    {(blk.images || []).map((img, iIdx) => (
                      <div className="mini-img-row" key={img.id || iIdx}>
                        <img src={img.url} alt={img.title} className="mini-thumb" />
                        <div className="flex-1 stack-xxs">
                          <input
                            className="input-xs"
                            value={img.title || ''}
                            placeholder="图片名"
                            onChange={(e) => {
                              const next = structuredClone(node.blocks);
                              next[bIdx].images[iIdx].title = e.target.value;
                              onChangeField('blocks', next);
                            }}
                          />
                          <input
                            className="input-xs"
                            value={img.caption || ''}
                            placeholder="图片备注（必填）"
                            onChange={(e) => {
                              const next = structuredClone(node.blocks);
                              next[bIdx].images[iIdx].caption = e.target.value;
                              onChangeField('blocks', next);
                            }}
                          />
                        </div>
                        <button
                          className="danger sm"
                          onClick={() => {
                            const next = structuredClone(node.blocks);
                            next[bIdx].images.splice(iIdx, 1);
                            onChangeField('blocks', next);
                          }}
                        >
                          <Trash2 size={11} />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              </details>
            ))}
          </div>
        )}
      </div>

      <div className="field">
        <label>完整正文（{String(node.content || '').length} 字）</label>
        <textarea
          rows={10}
          value={node.content || ''}
          onChange={(e) => onChangeField('content', e.target.value)}
        />
      </div>

      <div className="field">
        <div className="label-row">
          <span>条目通用参考图片（{(node.images || []).length} / 30 张）</span>
          <label className="ghost-label text-accent">
            <ImageIcon size={13} /> 上传图片
            <input type="file" accept="image/*" hidden onChange={handleEntryImageUpload} />
          </label>
        </div>
        <div className="muted-xs" style={{ marginBottom: 6 }}>
          单张上限 <strong>5MB</strong>（自动压缩长边至 1280px）。必须填写名称与备注，AI 扫目录时才会按需取图。
        </div>
        {(node.images || []).map((img, i) => (
          <div className={`img-card ${!String(img.caption || '').trim() ? 'missing-caption' : ''}`} key={img.id || i}>
            <img src={img.url} alt={img.title || img.caption} className="img-preview" />
            <div className="row-xs" style={{ marginTop: 6 }}>
              <input
                value={img.title || ''}
                placeholder="图片名称（如：三视图、场景图）"
                onChange={(e) => {
                  const next = [...(node.images || [])];
                  next[i] = { ...next[i], title: e.target.value };
                  onChangeField('images', next);
                }}
              />
              <button
                className="danger sm"
                onClick={() => onChangeField('images', (node.images || []).filter((_, idx) => idx !== i))}
              >
                <Trash2 size={13} />
              </button>
            </div>
            <textarea
              rows={2}
              style={{ marginTop: 6 }}
              value={img.caption || ''}
              placeholder="【必填】图片备注：告诉 AI 这张图画了什么"
              onChange={(e) => {
                const next = [...(node.images || [])];
                next[i] = { ...next[i], caption: e.target.value };
                onChangeField('images', next);
              }}
            />
            {!String(img.caption || '').trim() && (
              <div className="error-line" style={{ marginTop: 4 }}>⚠️ 未填写备注，AI 扫描时将不知道这是什么</div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
