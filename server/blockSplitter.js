/**
 * Clean, zero-dependency block splitter for large World Info entries (> 1000 chars).
 * 5-strategy pipeline:
 *  0. User explicit manual markers: `=== 块名 ===` or `<!-- split: 块名 -->` or standalone `---`
 *  1. Existing lorefold plan anchors (if present in imported ST World Info)
 *  2. Markdown headings (# / ## / ###)
 *  3. Structured YAML-like / colon-indented top-level sections
 *  4. Paragraph-group fallback (~800 chars per block)
 */

export const BLOCK_SPLIT_THRESHOLD = 1000;

function makeBlockSummaryFallback(text) {
  const clean = String(text || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return clean.length > 50 ? clean.slice(0, 50) + '…' : clean;
}

function splitByManualMarkers(content) {
  const lines = content.split(/\r?\n/);
  const hits = [];

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    const m1 = trimmed.match(/^={3,}\s*(.*?)\s*={3,}$/);
    const m2 = trimmed.match(/^<!--\s*split(?::\s*(.*?))?\s*-->$/i);
    const m3 = /^-{3,}$/.test(trimmed);
    if (m1 || m2 || m3) {
      const title = (m1?.[1] || m2?.[1] || '').trim();
      hits.push({ lineIdx: i, title });
    }
  }

  if (hits.length === 0) return null;

  const blocks = [];
  const beforeFirst = lines.slice(0, hits[0].lineIdx).join('\n').trim();
  if (beforeFirst) {
    blocks.push({
      id: 'blk_0',
      title: '总览',
      summary: makeBlockSummaryFallback(beforeFirst),
      summaryGenerated: false,
      content: beforeFirst,
      images: [],
    });
  }

  for (let i = 0; i < hits.length; i++) {
    const start = hits[i].lineIdx + 1;
    const end = i + 1 < hits.length ? hits[i + 1].lineIdx : lines.length;
    const body = lines.slice(start, end).join('\n').trim();
    if (!body) continue;
    blocks.push({
      id: `blk_${blocks.length}`,
      title: hits[i].title || `分块_${blocks.length + 1}`,
      summary: makeBlockSummaryFallback(body),
      summaryGenerated: false,
      content: body,
      images: [],
    });
  }

  return blocks.length >= 2 ? blocks : null;
}

function splitByPlanAnchors(content, plan) {
  const keys = Object.keys(plan || {}).filter((k) => k && k.trim());
  if (keys.length < 2) return null;

  const lines = content.split(/\r?\n/);
  const hits = [];

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (!trimmed) continue;
    for (const key of keys) {
      if (hits.some((h) => h.title === key)) continue;
      // Match heading/section line starting with the plan block name (e.g., "  宏观地形格局:" or "## 宏观地形格局")
      const cleanedLine = trimmed.replace(/^[#*\-\d.\s【\[]+/, '').replace(/[:：\s\]】]+$/, '');
      if (
        cleanedLine === key ||
        cleanedLine.startsWith(`${key}:`) ||
        cleanedLine.startsWith(`${key}：`) ||
        cleanedLine.startsWith(`${key} `)
      ) {
        hits.push({ title: key, lineIdx: i });
        break;
      }
    }
  }

  if (hits.length < 2) return null;
  hits.sort((a, b) => a.lineIdx - b.lineIdx);

  const blocks = [];
  // Keep preamble before first matched section if substantial
  const preamble = lines.slice(0, hits[0].lineIdx).join('\n').trim();
  if (preamble.length > 0) {
    blocks.push({
      id: 'blk_0',
      title: '总览与基本信息',
      summary: makeBlockSummaryFallback(preamble),
      summaryGenerated: false,
      content: preamble,
    });
  }

  for (let i = 0; i < hits.length; i++) {
    const start = hits[i].lineIdx;
    const end = i + 1 < hits.length ? hits[i + 1].lineIdx : lines.length;
    const body = lines.slice(start, end).join('\n').trim();
    if (!body) continue;
    const planDesc = String(plan[hits[i].title]?.desc || '').trim();
    blocks.push({
      id: `blk_${blocks.length}`,
      title: hits[i].title,
      summary: planDesc || makeBlockSummaryFallback(body),
      summaryGenerated: Boolean(planDesc),
      content: body,
    });
  }

  return blocks.length >= 2 ? blocks : null;
}

function splitByMarkdownHeadings(content) {
  const lines = content.split(/\r?\n/);
  const hits = [];

  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^\s{0,2}(#{1,3})\s+(.+?)\s*$/);
    if (m) {
      const title = m[2].replace(/[*`]/g, '').trim();
      if (title.length > 0 && title.length <= 36) {
        hits.push({ title, lineIdx: i });
      }
    }
  }

  if (hits.length < 2) return null;

  const blocks = [];
  const preamble = lines.slice(0, hits[0].lineIdx).join('\n').trim();
  if (preamble.length > 0) {
    blocks.push({
      id: 'blk_0',
      title: '总览与基本信息',
      summary: makeBlockSummaryFallback(preamble),
      summaryGenerated: false,
      content: preamble,
    });
  }

  for (let i = 0; i < hits.length; i++) {
    const start = hits[i].lineIdx;
    const end = i + 1 < hits.length ? hits[i + 1].lineIdx : lines.length;
    const body = lines.slice(start, end).join('\n').trim();
    if (!body) continue;
    blocks.push({
      id: `blk_${blocks.length}`,
      title: hits[i].title,
      summary: makeBlockSummaryFallback(body),
      summaryGenerated: false,
      content: body,
    });
  }

  return blocks.length >= 2 ? blocks : null;
}

function splitByColonSections(content) {
  const lines = content.split(/\r?\n/);
  const hits = [];

  // Detect top-level section headers like "  宏观地形格局:" or "【外貌特征】"
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const m1 = line.match(/^\s{0,2}([^:\s：#\-•*][^:：\n]{1,22})[:：]\s*$/);
    const m2 = line.match(/^\s{0,2}[【\[]([^】\]\n]{1,22})[】\]]\s*$/);
    const title = (m1?.[1] || m2?.[1] || '').trim();
    if (title && !title.startsWith('<')) {
      hits.push({ title, lineIdx: i });
    }
  }

  if (hits.length < 2) return null;

  // Merge tiny consecutive headers so we don't produce 40 micro-blocks
  const filtered = [];
  for (let i = 0; i < hits.length; i++) {
    const nextIdx = i + 1 < hits.length ? hits[i + 1].lineIdx : lines.length;
    const sliceLen = lines.slice(hits[i].lineIdx, nextIdx).join('\n').trim().length;
    if (sliceLen >= 80 || filtered.length === 0) {
      filtered.push(hits[i]);
    }
  }

  if (filtered.length < 2) return null;

  const blocks = [];
  const preamble = lines.slice(0, filtered[0].lineIdx).join('\n').trim();
  if (preamble.length > 0) {
    blocks.push({
      id: 'blk_0',
      title: '总览与基本信息',
      summary: makeBlockSummaryFallback(preamble),
      summaryGenerated: false,
      content: preamble,
    });
  }

  for (let i = 0; i < filtered.length; i++) {
    const start = filtered[i].lineIdx;
    const end = i + 1 < filtered.length ? filtered[i + 1].lineIdx : lines.length;
    const body = lines.slice(start, end).join('\n').trim();
    if (!body) continue;
    blocks.push({
      id: `blk_${blocks.length}`,
      title: filtered[i].title,
      summary: makeBlockSummaryFallback(body),
      summaryGenerated: false,
      content: body,
    });
  }

  return blocks.length >= 2 ? blocks : null;
}

function splitByParagraphGroups(content, targetChars = 800) {
  const paras = content.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  if (paras.length < 2) return [];

  const blocks = [];
  let current = [];
  let currentLen = 0;

  for (const p of paras) {
    if (currentLen + p.length > targetChars && current.length > 0) {
      const body = current.join('\n\n');
      blocks.push({
        id: `blk_${blocks.length}`,
        title: `段落_${blocks.length + 1}`,
        summary: makeBlockSummaryFallback(body),
        summaryGenerated: false,
        content: body,
      });
      current = [p];
      currentLen = p.length;
    } else {
      current.push(p);
      currentLen += p.length;
    }
  }

  if (current.length > 0) {
    const body = current.join('\n\n');
    blocks.push({
      id: `blk_${blocks.length}`,
      title: `段落_${blocks.length + 1}`,
      summary: makeBlockSummaryFallback(body),
      summaryGenerated: false,
      content: body,
    });
  }

  return blocks.length >= 2 ? blocks : [];
}

/**
 * Split an entry into clean semantic blocks if its content exceeds BLOCK_SPLIT_THRESHOLD.
 * Short entries stay unsplit (returns []) so AI reads them directly in 1 step.
 */
export function splitEntryIntoBlocks(content, existingLorefoldPlan = null) {
  const text = String(content || '').trim();
  // Manual markers work regardless of length!
  const manualBlocks = splitByManualMarkers(text);
  if (manualBlocks) {
    return manualBlocks.map((b, idx) => ({ ...b, id: `blk_${idx}`, images: b.images || [] }));
  }

  if (text.length <= BLOCK_SPLIT_THRESHOLD) return [];

  const blocks =
    splitByPlanAnchors(text, existingLorefoldPlan) ||
    splitByMarkdownHeadings(text) ||
    splitByColonSections(text) ||
    splitByParagraphGroups(text);

  // Deduplicate block titles cleanly
  const seen = new Map();
  return (blocks || []).map((b, idx) => {
    const base = b.title.trim() || `块_${idx + 1}`;
    const count = seen.get(base) || 0;
    seen.set(base, count + 1);
    const title = count === 0 ? base : `${base}_${count + 1}`;
    return {
      id: `blk_${idx}`,
      title,
      summary: b.summary || makeBlockSummaryFallback(b.content),
      summaryGenerated: Boolean(b.summaryGenerated),
      content: b.content,
      images: Array.isArray(b.images) ? b.images : [],
    };
  });
}
