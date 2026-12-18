/**
 * WorldTree Repository & 3-Level Block-Focused Agent Skill Tools
 * Level 1: Short Summary (entry-level, via search_tree / browse_tree)
 * Level 2: Long Summary / Block Directory (via read_nodes(["branch/entry"]) on large entries)
 * Level 3: Exact Block Content (via read_nodes(["branch/entry#blockTitle"]))
 */

export function normalizeStrictKey(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[\p{P}\p{S}\p{N}\s]+/gu, '')
    .trim();
}

export function getActiveBranches(tree) {
  return (tree?.branches || []).filter((b) => b.enabled !== false);
}

export function getTreeStats(tree) {
  const allBranches = tree?.branches || [];
  const activeBranches = getActiveBranches(tree);

  let totalNodes = 0;
  let activeNodes = 0;
  let totalBlocks = 0;
  let activeBlocks = 0;
  let pinnedNodes = 0;
  let pinnedBlocks = 0;
  let pinnedChars = 0;
  let greenLightNodes = 0;
  let alwaysIncludeBlocks = 0;
  let totalChars = 0;
  let activeChars = 0;

  for (const branch of allBranches) {
    const isEnabled = branch.enabled !== false;
    for (const node of branch.nodes || []) {
      const len = String(node.content || '').length;
      const blocks = Array.isArray(node.blocks) ? node.blocks : [];
      const bCount = blocks.length;
      totalNodes += 1;
      totalBlocks += bCount;
      totalChars += len;
      if (isEnabled) {
        activeNodes += 1;
        activeBlocks += bCount;
        activeChars += len;
        if (node.greenLight && !node.pinned) {
          greenLightNodes += 1;
        }
        if (node.pinned) {
          pinnedNodes += 1;
          pinnedChars += len;
        } else {
          for (const blk of blocks) {
            if (blk.pinned) {
              pinnedBlocks += 1;
              pinnedChars += String(blk.content || '').length;
            }
          }
        }
        for (const blk of blocks) {
          if (blk.alwaysInclude) alwaysIncludeBlocks += 1;
        }
      }
    }
  }

  return {
    branchCount: allBranches.length,
    activeBranchCount: activeBranches.length,
    totalNodes,
    activeNodes,
    totalBlocks,
    activeBlocks,
    pinnedNodes,
    pinnedBlocks,
    pinnedChars,
    greenLightNodes,
    alwaysIncludeBlocks,
    totalChars,
    activeChars,
  };
}

export function getPinnedEntriesText(tree) {
  const blocks = [];
  for (const branch of getActiveBranches(tree)) {
    for (const node of branch.nodes || []) {
      if (node.pinned && node.content) {
        blocks.push(`【蓝灯常驻：${branch.name} / ${node.name}】\n${node.content}`);
        continue;
      }
      if (Array.isArray(node.blocks)) {
        for (const blk of node.blocks) {
          if (blk.pinned && blk.content) {
            blocks.push(`【蓝灯常驻块：${branch.name} / ${node.name}#${blk.title}】\n${blk.content}`);
          }
        }
      }
    }
  }
  return blocks.join('\n\n');
}

function extractMsgText(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .filter((p) => p && p.type === 'text' && typeof p.text === 'string')
      .map((p) => p.text)
      .join('\n');
  }
  return '';
}

/**
 * Gateway-side Green Light scanner (inspired by SillyTavern's keyword trigger).
 * Scans recent `user` messages (avoiding assistant self-reinforcement loops),
 * filters out 1-char keywords (preventing noisy false positives), and caps at 12 hits
 * for the Sub-Agent / AI to judge whether to activate & which blocks to open.
 */
export function scanGreenLightEntries(messages, tree, options = {}) {
  const opts = typeof options === 'number' ? { scanDepth: options } : options || {};
  const list = Array.isArray(messages) ? messages : [];
  const depth = Math.max(1, Math.min(20, Number(opts.scanDepth) || 2));
  const scanScope = opts.scanScope === 'both' ? 'both' : 'user';
  const maxHits = Math.max(1, Math.min(50, Number(opts.maxHits) || 12));

  const recentText = list
    .filter((m) => (scanScope === 'both' ? m?.role === 'user' || m?.role === 'assistant' : m?.role === 'user'))
    .slice(-depth)
    .map((m) => extractMsgText(m.content))
    .join('\n')
    .toLowerCase();

  if (!recentText.trim()) return [];

  const hits = [];
  for (const branch of getActiveBranches(tree)) {
    for (const node of branch.nodes || []) {
      if (hits.length >= maxHits) break;
      if (!node.greenLight || node.pinned) continue;
      const keywords = [node.name, ...(Array.isArray(node.aliases) ? node.aliases : [])]
        .map((k) => String(k || '').trim())
        .filter((k) => k.length >= 2);

      let matchedKeyword = '';
      for (const kw of keywords) {
        if (recentText.includes(kw.toLowerCase())) {
          matchedKeyword = kw;
          break;
        }
      }
      if (matchedKeyword) {
        const bCount = Array.isArray(node.blocks) ? node.blocks.length : 0;
        hits.push({
          path: `${branch.name}/${node.name}`,
          branchName: branch.name,
          nodeName: node.name,
          matchedKeyword,
          shortSummary: node.summary || '（暂无短概括）',
          hasBlocks: bCount >= 2,
          blockCount: bCount,
        });
      }
    }
    if (hits.length >= maxHits) break;
  }
  return hits;
}

/**
 * Format retrieved lore blocks for delivery to the Main Model:
 * - Groups blocks by entry.
 * - Automatically injects any 🔒 `alwaysInclude` blocks of touched entries (system-enforced, no AI prompt needed).
 * - Optionally appends a compact overview of unread sibling blocks in the same entry so the main model
 *   never hallucinates conflicting lore and can precisely gap-fill in 2-round mode.
 */
export function formatDeliveredLoreForMain(
  tree,
  retrievedItems,
  { includeSiblingSummaries = true, turnState = null } = {}
) {
  if (!Array.isArray(retrievedItems) || retrievedItems.length === 0) return [];

  const branches = getActiveBranches(tree);
  const grouped = new Map(); // entryPath -> { branch, node, selectedBlockTitles: Set, fullEntryContent: string|null }

  for (const item of retrievedItems) {
    if (!item || !item.path) continue;
    const hashIdx = item.path.indexOf('#');
    const entryPath = hashIdx > 0 ? item.path.slice(0, hashIdx) : item.path;
    const blockTitle = hashIdx > 0 ? item.path.slice(hashIdx + 1) : '';

    if (!grouped.has(entryPath)) {
      const hit = findNodeByPathOrName(branches, entryPath);
      grouped.set(entryPath, {
        entryPath,
        hit,
        selectedBlockTitles: new Set(),
        fallbackBlocks: [],
        fullEntryContent: null,
      });
    }
    const g = grouped.get(entryPath);
    if (item.level === 'full_entry_content') {
      g.fullEntryContent = item.content;
    } else if (blockTitle) {
      g.selectedBlockTitles.add(blockTitle);
      g.fallbackBlocks.push({ title: blockTitle, content: item.content });
    }
  }

  const formattedSnippets = [];

  for (const g of grouped.values()) {
    const node = g.hit?.node;
    const blocks = Array.isArray(node?.blocks) ? node.blocks : [];

    // Full unsplit entry or fallback when node not found
    if (!node || blocks.length < 2 || g.fullEntryContent) {
      if (g.fullEntryContent) {
        formattedSnippets.push(`【${g.entryPath}】\n${g.fullEntryContent}`);
      } else {
        for (const fb of g.fallbackBlocks) {
          formattedSnippets.push(`【${g.entryPath}#${fb.title}】\n${fb.content}`);
        }
      }
      continue;
    }

    // Multi-block entry: auto-include 🔒 alwaysInclude blocks + selected blocks
    const includedBlocks = [];
    const unreadSiblingBlocks = [];

    for (const blk of blocks) {
      const isSelected = g.selectedBlockTitles.has(blk.title);
      const isAlways = Boolean(blk.alwaysInclude);
      if (isSelected || isAlways) {
        if (turnState && !isSelected) {
          const readKey = `${node.id}#${blk.id}`;
          if (!turnState.readNodeIds.has(readKey)) {
            turnState.readNodeIds.add(readKey);
            turnState.readChars += String(blk.content || '').length;
          }
        }
        includedBlocks.push({ blk, tag: isAlways && !isSelected ? '🔒随行必带' : '全文' });
      } else {
        unreadSiblingBlocks.push(blk);
      }
    }

    const lines = [`### 【${g.entryPath}】（已展开 ${includedBlocks.length}/${blocks.length} 块）`];
    for (const { blk, tag } of includedBlocks) {
      lines.push(`\n#### [${tag}] ${blk.title}\n${blk.content || ''}`);
    }

    if (includeSiblingSummaries && unreadSiblingBlocks.length > 0) {
      lines.push(
        `\n#### [本条目其余未展开块概览（仅作背景防冲突参考，切勿凭概览擅自编造细节或提前剧透暗线）]`
      );
      for (const blk of unreadSiblingBlocks) {
        lines.push(`- \`${blk.title}\`：${blk.summary || '（暂无概述）'}`);
      }
    }

    formattedSnippets.push(lines.join('\n'));
  }

  return formattedSnippets;
}

export function buildWorldTreeSkillPrompt(tree, supportsVision = false) {
  const branches = getActiveBranches(tree);
  if (branches.length === 0) return '';

  // Keep branch list static (no dynamic entry count) so Prefix Caching never busts on edits
  const branchLines = branches.map((b) => {
    const desc = b.description ? ` — ${b.description}` : '';
    return `- ${b.name}${desc}`;
  });

  // For text-only models, strip image/vision guidance so they never waste a turn calling @img
  let skillText = String(tree.skillPrompt || '');
  if (!supportsVision) {
    skillText = skillText
      .replace(/以及附带图片概览/g, '')
      .replace(/（及图片清单）/g, '')
      .replace(/ \+ 附带图片的备注清单/g, '')
      .replace(/与按需看图/g, '')
      .replace(/与图片目录/g, '目录')
      .replace(/\/看图/g, '')
      .replace(/；如果条目附带了图片[^！]*！/g, '。')
      .replace(/与图片/g, '');
  }

  return [
    '=== 世界树知识仓库（Skill） ===',
    skillText,
    '',
    '当前启用的顶层枝干（具体条目与分块已隐藏，需按需逐层检索）：',
    ...branchLines,
    '=== 结束 ===',
  ].join('\n');
}

export function getWorldTreeTools(supportsVision = false) {
  return [
    WORLD_TREE_TOOLS[0],
    WORLD_TREE_TOOLS[1],
    {
      type: 'function',
      function: {
        name: 'read_nodes',
        description: supportsVision
          ? '第2/3层展开（支持一次传多个）：传入条目路径如 "地理志/王都" 时，大条目返回「长概括（文字块目录 + 图片备注目录）」，短条目直接返回全文与图片清单；传入文字块路径如 "地理志/王都#居民与社会" 时返回该块原文；传入图片路径如 "人物传/某角色@img:三视图" 时按需查看该图片！'
          : '第2/3层展开（支持一次传多个）：传入条目路径如 "地理志/王都" 时，大条目返回「长概括（文字分块目录）」，短条目直接返回全文；传入文字块路径如 "地理志/王都#居民与社会" 时返回该块完整原文。',
        parameters: {
          type: 'object',
          properties: {
            targets: {
              type: 'array',
              items: { type: 'string' },
              description: supportsVision
                ? '条目路径、文字块路径（枝干/条目#块名）或图片路径（枝干/条目@img:图片标题），可混合一次传入多个'
                : '条目路径（看长概括/短条目全文）或文字块路径（取块原文，格式：枝干/条目#块名），可一次传入多个',
            },
          },
          required: ['targets'],
        },
      },
    },
  ];
}

export const WORLD_TREE_TOOLS = [
  {
    type: 'function',
    function: {
      name: 'search_tree',
      description:
        '第1层检索：精确查找词条/概念（支持一次传多个词）。返回命中条目的路径、短概括与分块数量。匹配严格，未命中返回 NOT_FOUND。',
      parameters: {
        type: 'object',
        properties: {
          queries: {
            type: 'array',
            items: { type: 'string' },
            description: '要精确检索的词条或概念列表，例如 ["王都", "维斯酒"]',
          },
        },
        required: ['queries'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'browse_tree',
      description:
        '第1层浏览：按枝干目录浏览。不传 branch 返回顶层枝干列表；传入枝干名返回该枝干下所有条目的短概括与分块数（其他枝干不可见）。',
      parameters: {
        type: 'object',
        properties: {
          branch: {
            type: 'string',
            description: '可选。顶层枝干名称，例如 "地理志"。留空则返回顶层枝干列表。',
          },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'read_nodes',
      description:
        '第2/3层展开（支持一次传多个）：传入条目路径如 "地理志/王都" 时，大条目返回「长概括（文字块目录 + 图片备注目录）」，短条目直接返回全文与图片清单；传入文字块路径如 "地理志/王都#居民与社会" 时返回该块原文；传入图片路径如 "人物传/某角色@img:三视图" 时按需查看该图片！',
      parameters: {
        type: 'object',
        properties: {
          targets: {
            type: 'array',
            items: { type: 'string' },
            description:
              '条目路径、文字块路径（枝干/条目#块名）或图片路径（枝干/条目@img:图片标题），可混合一次传入多个',
          },
        },
        required: ['targets'],
      },
    },
  },
];

function findNodeByPathOrName(branches, rawTarget) {
  const t = String(rawTarget || '').trim();
  if (!t) return null;

  if (t.includes('/')) {
    const [bPart, ...nParts] = t.split('/');
    const nPart = nParts.join('/');
    const normB = normalizeStrictKey(bPart);
    const normN = normalizeStrictKey(nPart);
    for (const b of branches) {
      if (b.name === bPart || normalizeStrictKey(b.name) === normB) {
        const found = (b.nodes || []).find(
          (n) => n.name === nPart || normalizeStrictKey(n.name) === normN
        );
        if (found) return { branch: b, node: found };
      }
    }
    return null;
  }

  const normT = normalizeStrictKey(t);
  for (const b of branches) {
    const found = (b.nodes || []).find(
      (n) =>
        n.name === t ||
        normalizeStrictKey(n.name) === normT ||
        (n.aliases || []).some((a) => normalizeStrictKey(a) === normT)
    );
    if (found) return { branch: b, node: found };
  }
  return null;
}

export function executeWorldTreeTool(
  tree,
  toolName,
  args,
  turnState,
  { supportsVision = false, autoAttachImages = true } = {}
) {
  const stats = getTreeStats(tree);
  const branches = getActiveBranches(tree);
  if (!turnState.sentImageUrls) turnState.sentImageUrls = new Set();

  const tryCollectImage = (img, nodePath, maxAuto = 3) => {
    if (!img?.url) return false;
    if (turnState.sentImageUrls.has(img.url)) return false;
    if (maxAuto > 0 && turnState.sentImageUrls.size >= maxAuto) return false;
    turnState.sentImageUrls.add(img.url);
    return { nodePath, ...img };
  };

  if (toolName === 'search_tree') {
    const queries = Array.isArray(args?.queries) ? args.queries : [];
    const results = queries.map((q) => {
      const normQ = normalizeStrictKey(q);
      if (!normQ) return { query: q, found: false, message: '空查询词' };

      const matches = [];
      for (const branch of branches) {
        for (const node of branch.nodes || []) {
          const nameKey = normalizeStrictKey(node.name);
          const aliasKeys = (node.aliases || []).map(normalizeStrictKey);
          if (nameKey === normQ || aliasKeys.includes(normQ)) {
            const bCount = Array.isArray(node.blocks) ? node.blocks.length : 0;
            const imgs = Array.isArray(node.images) ? node.images : [];
            const matchObj = {
              path: `${branch.name}/${node.name}`,
              name: node.name,
              shortSummary: node.summary || '（暂无短概括）',
              hasBlocks: bCount >= 2,
              blockCount: bCount,
              charCount: String(node.content || '').length,
            };
            if (supportsVision && imgs.length > 0) {
              matchObj.imageCount = imgs.length;
              matchObj.images = imgs.map((im) => ({
                imagePath: `${branch.name}/${node.name}@img:${im.title || im.caption || '图片'}`,
                title: im.title || '图片',
                caption: im.caption || '',
              }));
            }
            matches.push(matchObj);
          }
        }
      }

      if (matches.length === 0) {
        return {
          query: q,
          found: false,
          message: 'NOT_FOUND（无精确匹配，请调用 browse_tree 按枝干翻看短概括）',
        };
      }
      return { query: q, found: true, matches };
    });

    return {
      textResult: JSON.stringify({ action: 'search_tree', results }, null, 2),
      images: [],
    };
  }

  if (toolName === 'browse_tree') {
    const targetBranch = String(args?.branch || '').trim();
    if (!targetBranch) {
      const list = branches.map((b) => ({
        branch: b.name,
        description: b.description || '',
        entryCount: (b.nodes || []).length,
      }));
      return {
        textResult: JSON.stringify({ action: 'browse_tree', level: 'root', branches: list }, null, 2),
        images: [],
      };
    }

    const normTarget = normalizeStrictKey(targetBranch);
    const branch = branches.find(
      (b) => b.name === targetBranch || normalizeStrictKey(b.name) === normTarget
    );
    if (!branch) {
      return {
        textResult: JSON.stringify(
          {
            action: 'browse_tree',
            found: false,
            message: `未找到名为 "${targetBranch}" 的已启用枝干。可用枝干：${branches.map((b) => b.name).join('、')}`,
          },
          null,
          2
        ),
        images: [],
      };
    }

    const items = (branch.nodes || []).map((n) => {
      const bCount = Array.isArray(n.blocks) ? n.blocks.length : 0;
      const imgs = Array.isArray(n.images) ? n.images : [];
      const itemObj = {
        path: `${branch.name}/${n.name}`,
        name: n.name,
        shortSummary: n.summary || '（暂无短概括）',
        hasBlocks: bCount >= 2,
        blockCount: bCount,
        charCount: String(n.content || '').length,
      };
      if (supportsVision && imgs.length > 0) {
        itemObj.imageCount = imgs.length;
      }
      return itemObj;
    });

    return {
      textResult: JSON.stringify(
        { action: 'browse_tree', branch: branch.name, entryCount: items.length, entries: items },
        null,
        2
      ),
      images: [],
    };
  }

  if (toolName === 'read_nodes') {
    const targets = Array.isArray(args?.targets) ? args.targets : [];
    const results = [];
    const collectedImages = [];

    for (const rawTarget of targets) {
      const t = String(rawTarget || '').trim();
      const imgMarkerIdx = t.indexOf('@img:');
      const hashIdx = t.indexOf('#');

      // Case 0: On-demand Image read ("branch/entry@img:title" OR "branch/entry#block@img:title")
      if (imgMarkerIdx > 0) {
        if (!supportsVision) {
          results.push({
            target: t,
            found: false,
            message: '当前模型为纯文本模式（未开启识图），不支持查看图片，请只读取文字分块。',
          });
          continue;
        }
        const leftPart = t.slice(0, imgMarkerIdx).trim();
        const imgQuery = t.slice(imgMarkerIdx + 5).trim();
        const leftHash = leftPart.indexOf('#');
        const entryPart = leftHash > 0 ? leftPart.slice(0, leftHash).trim() : leftPart;
        const blockPart = leftHash > 0 ? leftPart.slice(leftHash + 1).trim() : '';

        const hit = findNodeByPathOrName(branches, entryPart);
        if (!hit) {
          results.push({ target: t, found: false, message: 'NOT_FOUND（未找到对应条目）' });
          continue;
        }

        // Gather candidate images from the target block (if specified) or entry + all blocks
        let candidateImgs = [];
        if (blockPart) {
          const normBlk = normalizeStrictKey(blockPart);
          const blk = (hit.node.blocks || []).find(
            (b) => b.title === blockPart || normalizeStrictKey(b.title) === normBlk
          );
          if (blk && Array.isArray(blk.images)) candidateImgs = blk.images;
        } else {
          candidateImgs = [
            ...(Array.isArray(hit.node.images) ? hit.node.images : []),
            ...(hit.node.blocks || []).flatMap((b) => (Array.isArray(b.images) ? b.images : [])),
          ];
        }

        const normImg = normalizeStrictKey(imgQuery);
        const foundImg = candidateImgs.find(
          (im) =>
            im.title === imgQuery ||
            im.id === imgQuery ||
            normalizeStrictKey(im.title || '') === normImg ||
            normalizeStrictKey(im.caption || '') === normImg
        );

        if (!foundImg) {
          results.push({
            target: t,
            found: false,
            message: `未找到图片 "${imgQuery}"。可用图片：${candidateImgs.map((i) => i.title || i.caption).join('、') || '无'}`,
          });
          continue;
        }

        const prefix = blockPart ? `${hit.branch.name}/${hit.node.name}#${blockPart}` : `${hit.branch.name}/${hit.node.name}`;
        const imgPath = `${prefix}@img:${foundImg.title || foundImg.caption || '图片'}`;
        if (!turnState.sentImageUrls.has(foundImg.url)) {
          turnState.sentImageUrls.add(foundImg.url);
          collectedImages.push({ nodePath: imgPath, ...foundImg });
        }
        results.push({
          target: t,
          found: true,
          level: 'image_content',
          path: imgPath,
          title: foundImg.title || '图片',
          caption: foundImg.caption || '（无图片备注）',
        });
        continue;
      }

      // Case 1: Block-level read ("branch/entry#blockTitle")
      if (hashIdx > 0) {
        const entryPart = t.slice(0, hashIdx).trim();
        const blockPart = t.slice(hashIdx + 1).trim();
        const hit = findNodeByPathOrName(branches, entryPart);
        if (!hit) {
          results.push({ target: t, found: false, message: 'NOT_FOUND（未找到对应条目）' });
          continue;
        }

        const blocks = Array.isArray(hit.node.blocks) ? hit.node.blocks : [];
        const normBlk = normalizeStrictKey(blockPart);
        const block = blocks.find(
          (b) => b.title === blockPart || normalizeStrictKey(b.title) === normBlk || b.id === blockPart
        );

        if (!block) {
          results.push({
            target: t,
            found: false,
            message: `条目 "${hit.node.name}" 中未找到块 "${blockPart}"。可用块名：${blocks.map((b) => b.title).join('、')}`,
          });
          continue;
        }

        const blockPath = `${hit.branch.name}/${hit.node.name}#${block.title}`;
        const readKey = `${hit.node.id}#${block.id}`;
        if (!turnState.readNodeIds.has(readKey)) {
          turnState.readNodeIds.add(readKey);
          turnState.readChars += String(block.content || '').length;
        }

        const blkRes = {
          target: t,
          found: true,
          level: 'block_content',
          path: blockPath,
          blockTitle: block.title,
          content: block.content,
        };
        // Auto-attach 🔒 alwaysInclude blocks of this entry if not yet read this turn
        const autoIncluded = [];
        for (const otherBlk of blocks) {
          if (otherBlk.id === block.id || !otherBlk.alwaysInclude) continue;
          const otherKey = `${hit.node.id}#${otherBlk.id}`;
          if (!turnState.readNodeIds.has(otherKey)) {
            turnState.readNodeIds.add(otherKey);
            turnState.readChars += String(otherBlk.content || '').length;
            autoIncluded.push({
              blockTitle: otherBlk.title,
              content: otherBlk.content,
            });
          }
        }
        if (autoIncluded.length > 0) {
          blkRes.autoIncludedBlocks = autoIncluded;
        }
        const blkImgs = Array.isArray(block.images) ? block.images : [];
        const entryImgs = Array.isArray(hit.node.images) ? hit.node.images : [];
        if (supportsVision) {
          if (blkImgs.length > 0) {
            blkRes.images = blkImgs.map((im) => ({
              imagePath: `${blockPath}@img:${im.title || im.caption || '图片'}`,
              title: im.title || '图片',
              caption: im.caption || '',
            }));
          }
          // Auto-attach block-specific images & up to 3 entry-level images so vision models (e.g. Gemini) never miss them
          if (autoAttachImages) {
            for (const im of blkImgs) {
              const collected = tryCollectImage(im, `${blockPath}@img:${im.title || '图片'}`, 6);
              if (collected) collectedImages.push(collected);
            }
            for (const im of entryImgs) {
              const collected = tryCollectImage(im, `${hit.branch.name}/${hit.node.name}@img:${im.title || '图片'}`, 4);
              if (collected) collectedImages.push(collected);
            }
          }
        }
        results.push(blkRes);
        continue;
      }

      // Case 2: Entry-level read ("branch/entry")
      const hit = findNodeByPathOrName(branches, t);
      if (!hit) {
        results.push({ target: t, found: false, message: 'NOT_FOUND（未精确匹配到该条目）' });
        continue;
      }

      const nodePath = `${hit.branch.name}/${hit.node.name}`;
      const blocks = Array.isArray(hit.node.blocks) ? hit.node.blocks : [];
      const imgs = Array.isArray(hit.node.images) ? hit.node.images : [];
      const imageDirectory = imgs.map((im) => ({
        imagePath: `${nodePath}@img:${im.title || im.caption || '图片'}`,
        title: im.title || '图片',
        caption: im.caption || '（无图片备注）',
      }));

      // Large entry with blocks -> return Level 2 Long Summary (Block + optional Image Directory)
      if (blocks.length >= 2) {
        const entryRes = {
          target: t,
          found: true,
          level: 'long_summary_blocks',
          path: nodePath,
          shortSummary: hit.node.summary || '',
          instruction: supportsVision && imageDirectory.length > 0
            ? '这是该条目的「长概括（分块与图片目录）」。请根据本轮剧情需要，调用 read_nodes 传入具体的 blockPath 获取原文块；若需查看附带图片，请传入对应的 imagePath！'
            : '这是该条目的「长概括（分块目录）」。请根据本轮剧情需要，调用 read_nodes 传入具体的 blockPath 获取原文块，不要仅凭概括脑补细节！',
          blocks: blocks.map((b) => {
            const bObj = {
              blockPath: `${nodePath}#${b.title}`,
              title: b.title,
              summary: b.summary || '',
              charCount: String(b.content || '').length,
              ...(b.alwaysInclude ? { alwaysInclude: true } : {}),
              ...(b.pinned ? { blueLightPinned: true } : {}),
            };
            const bImgs = Array.isArray(b.images) ? b.images : [];
            if (supportsVision && bImgs.length > 0) {
              bObj.images = bImgs.map((im) => ({
                imagePath: `${nodePath}#${b.title}@img:${im.title || im.caption || '图片'}`,
                title: im.title || '图片',
                caption: im.caption || '',
              }));
            }
            return bObj;
          }),
        };
        if (supportsVision && imageDirectory.length > 0) {
          entryRes.images = imageDirectory;
        }
        results.push(entryRes);
        continue;
      }

      // Short entry (unsplit) -> return full content directly (+ image directory only if vision enabled)
      if (!turnState.readNodeIds.has(hit.node.id)) {
        turnState.readNodeIds.add(hit.node.id);
        turnState.readChars += String(hit.node.content || '').length;
      }

      const shortRes = {
        target: t,
        found: true,
        level: 'full_entry_content',
        path: nodePath,
        name: hit.node.name,
        content: hit.node.content,
      };
      if (supportsVision && imageDirectory.length > 0) {
        shortRes.images = imageDirectory;
        if (autoAttachImages) {
          for (const im of imgs) {
            const collected = tryCollectImage(im, `${nodePath}@img:${im.title || '图片'}`, 4);
            if (collected) collectedImages.push(collected);
          }
        }
      }
      results.push(shortRes);
    }

    const denom = stats.activeChars || stats.totalChars;
    const percent = denom > 0 ? Number(((turnState.readChars / denom) * 100).toFixed(2)) : 0;
    turnState.readPercent = percent;

    const hasReadText = results.some(
      (r) => r.found && (r.level === 'block_content' || r.level === 'full_entry_content')
    );

    return {
      textResult: JSON.stringify(
        {
          action: 'read_nodes',
          turnBudget: {
            readChars: turnState.readChars,
            activeRepoChars: denom,
            readPercent: `${percent}%`,
            attachedImages: turnState.sentImageUrls.size,
          },
          ...(hasReadText
            ? {
                followUpHint:
                  '提示：如果刚读取的设定中出现了本轮剧情涉及的其他新专有名词、人物、地点或势力，请继续调用 search_tree / browse_tree 追查完整，确保信息充足后再动笔写正文，切勿因信息不足而仓促缩写。',
              }
            : {}),
          results,
        },
        null,
        2
      ),
      images: collectedImages,
    };
  }

  return {
    textResult: JSON.stringify({ error: `未知工具: ${toolName}` }),
    images: [],
  };
}
