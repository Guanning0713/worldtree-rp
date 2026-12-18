import fs from 'fs';
import path from 'path';
import {
  CHARS_DIR,
  PRESETS_DIR,
  UPLOADS_DIR,
  getWorldTree,
  saveWorldTree,
  sanitizeId,
  writeJson,
} from './storage.js';
import { splitEntryIntoBlocks } from './blockSplitter.js';
import { createTreeBackup } from './splitManager.js';
import { normalizeStrictKey } from './worldTree.js';

function toChineseNumeral(num) {
  const digits = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
  if (num <= 9) return digits[num] || String(num);
  if (num < 20) return num === 10 ? '十' : `十${digits[num % 10]}`;
  if (num < 100) {
    const tens = Math.floor(num / 10);
    const ones = num % 10;
    return `${digits[tens]}十${ones ? digits[ones] : ''}`;
  }
  return String(num)
    .split('')
    .map((d) => digits[Number(d)] || d)
    .join('');
}

/**
 * Parse PNG tEXt chunks to extract SillyTavern Character Card V2 / V3 JSON.
 */
export function parsePngCharacter(buffer, filename) {
  // Check PNG signature
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  if (buffer.length < 8 || !buffer.subarray(0, 8).equals(sig)) {
    throw new Error('不是有效的 PNG 文件');
  }

  let offset = 8;
  let ccv3 = null;
  let chara = null;

  while (offset + 12 <= buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.subarray(offset + 4, offset + 8).toString('ascii');
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (dataEnd > buffer.length) break;

    if (type === 'tEXt') {
      const chunkData = buffer.subarray(dataStart, dataEnd);
      const nullIdx = chunkData.indexOf(0);
      if (nullIdx > 0) {
        const keyword = chunkData.subarray(0, nullIdx).toString('latin1');
        const value = chunkData.subarray(nullIdx + 1).toString('latin1');
        if (keyword === 'ccv3') ccv3 = value;
        if (keyword === 'chara') chara = value;
      }
    }

    offset = dataEnd + 4; // skip CRC
  }

  const rawB64 = ccv3 || chara;
  if (!rawB64) {
    throw new Error(`PNG 文件 ${filename} 中未找到 SillyTavern 角色卡数据 (chara/ccv3)`);
  }

  const jsonStr = Buffer.from(rawB64, 'base64').toString('utf-8');
  const parsed = JSON.parse(jsonStr);
  return normalizeCharacterCard(parsed, filename);
}

export function normalizeCharacterCard(parsed, filename = 'character') {
  const data = parsed.data && typeof parsed.data === 'object' ? parsed.data : parsed;
  const baseName = path.basename(filename, path.extname(filename));
  const name = data.name || parsed.name || baseName;
  const id = sanitizeId(name);

  return {
    id,
    name,
    description: data.description || '',
    personality: data.personality || '',
    scenario: data.scenario || '',
    first_mes: data.first_mes || '',
    mes_example: data.mes_example || '',
    system_prompt: data.system_prompt || '',
    post_history_instructions: data.post_history_instructions || '',
    creator_notes: data.creator_notes || '',
    tags: Array.isArray(data.tags) ? data.tags : [],
    avatarUrl: '',
    sourceFile: filename,
    importedAt: new Date().toISOString(),
  };
}

export function normalizePreset(raw, filename = 'preset.json') {
  const name = path.basename(filename, path.extname(filename));
  const id = sanitizeId(name);

  return {
    id,
    name,
    temperature: raw.temperature ?? 1,
    top_p: raw.top_p ?? 0.95,
    frequency_penalty: raw.frequency_penalty ?? 0,
    presence_penalty: raw.presence_penalty ?? 0,
    max_tokens: raw.openai_max_tokens ?? raw.max_tokens ?? 4096,
    prompts: Array.isArray(raw.prompts) ? raw.prompts : [],
    prompt_order: Array.isArray(raw.prompt_order) ? raw.prompt_order : [],
    sourceFile: filename,
    importedAt: new Date().toISOString(),
  };
}

function buildInitialSummary(entry) {
  // Reuse existing lorefold short descriptions if present!
  const plan = entry?.extensions?.lorefold?.plan;
  if (plan && typeof plan === 'object') {
    const descs = Object.entries(plan)
      .map(([k, v]) => (v && v.desc ? `${k}：${v.desc}` : ''))
      .filter(Boolean);
    if (descs.length > 0) {
      const joined = descs.slice(0, 3).join('；');
      return joined.length > 90 ? joined.slice(0, 90) + '…' : joined;
    }
  }

  const content = String(entry.content || '').trim();
  if (!content) return '（无内容）';
  const clean = content
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return clean.length > 70 ? clean.slice(0, 70) + '…' : clean;
}

export function parseWorldInfoToBranch(raw, filename = 'world.json') {
  const branchName = path.basename(filename, path.extname(filename)).trim();
  const branchId = sanitizeId(branchName);
  const entriesObj = raw.entries && typeof raw.entries === 'object' ? raw.entries : {};
  const entriesList = Array.isArray(entriesObj) ? entriesObj : Object.values(entriesObj);

  const seenNormNames = new Map();
  const nodes = entriesList
    .filter((e) => e && !e.disable && String(e.content || '').trim().length > 0)
    .map((e, idx) => {
      const primaryKeys = Array.isArray(e.key) ? e.key.map((k) => String(k).trim()).filter(Boolean) : [];
      const secondaryKeys = Array.isArray(e.keysecondary)
        ? e.keysecondary.map((k) => String(k).trim()).filter(Boolean)
        : [];
      const rawName = String(e.comment || primaryKeys[0] || `条目_${idx + 1}`).trim();
      const baseNorm = normalizeStrictKey(rawName) || rawName;
      const count = (seenNormNames.get(baseNorm) || 0) + 1;
      seenNormNames.set(baseNorm, count);
      // Use Chinese numerals so normalizeStrictKey (which strips Arabic digits) keeps duplicate names distinct
      const name = count === 1 ? rawName : `${rawName}（${toChineseNumeral(count)}）`;
      const aliases = Array.from(new Set([...primaryKeys, ...secondaryKeys].filter((k) => k !== name && k !== rawName)));

      const contentStr = String(e.content || '');
      const blocks = splitEntryIntoBlocks(contentStr, e?.extensions?.lorefold?.plan || null);

      return {
        id: `${branchId}_${e.uid ?? idx}`,
        name,
        aliases,
        summary: buildInitialSummary(e),
        summaryGenerated: false,
        content: contentStr,
        blocks,
        pinned: false,
        greenLight: !e.constant && primaryKeys.length > 0,
        wasConstant: Boolean(e.constant),
        images: [],
      };
    });

  return {
    id: branchId,
    name: branchName,
    description: `导入自酒馆世界书《${branchName}》，包含 ${nodes.length} 条设定`,
    enabled: true,
    nodes,
  };
}

/**
 * B3: Merge an imported branch into an existing branch without wiping previously
 * generated summaries, blocks, images, or pinned flags for unchanged entries.
 */
export function mergeImportedBranch(existingBranch, incomingBranch) {
  const oldById = new Map((existingBranch.nodes || []).filter((n) => n.id).map((n) => [n.id, n]));
  const oldByName = new Map((existingBranch.nodes || []).map((n) => [n.name, n]));
  const mergedNodes = (incomingBranch.nodes || []).map((n) => {
    const prev = (n.id && oldById.get(n.id)) || oldByName.get(n.name);
    if (!prev) return n;
    const contentUnchanged = String(prev.originalContent || prev.content) === String(n.content);
    return {
      ...n,
      summary: prev.summaryGenerated ? prev.summary : n.summary,
      summaryGenerated: Boolean(prev.summaryGenerated),
      blocks: contentUnchanged && Array.isArray(prev.blocks) && prev.blocks.length > 0 ? prev.blocks : n.blocks,
      pinned: Boolean(prev.pinned),
      greenLight: typeof prev.greenLight === 'boolean' ? prev.greenLight : Boolean(n.greenLight),
      images: Array.isArray(prev.images) ? prev.images : [],
      originalContent: prev.originalContent,
    };
  });
  return {
    ...incomingBranch,
    enabled: typeof existingBranch.enabled === 'boolean' ? existingBranch.enabled : true,
    nodes: mergedNodes,
  };
}

/**
 * One-click read-only import from local SillyTavern data directory.
 */
export function importFromSillyTavern(stDataDir) {
  const report = {
    characters: [],
    presets: [],
    branches: [],
    errors: [],
  };

  if (!fs.existsSync(stDataDir)) {
    throw new Error(`找不到酒馆数据目录: ${stDataDir}`);
  }

  // 1. Characters (.png / .json)
  const charsSource = path.join(stDataDir, 'characters');
  if (fs.existsSync(charsSource)) {
    for (const file of fs.readdirSync(charsSource)) {
      const fullPath = path.join(charsSource, file);
      if (!fs.statSync(fullPath).isFile()) continue;
      const ext = path.extname(file).toLowerCase();
      try {
        let card = null;
        if (ext === '.png') {
          const buf = fs.readFileSync(fullPath);
          card = parsePngCharacter(buf, file);
          const avatarName = `avatar_${card.id}.png`;
          fs.copyFileSync(fullPath, path.join(UPLOADS_DIR, avatarName));
          card.avatarUrl = `/uploads/${avatarName}`;
        } else if (ext === '.json') {
          const parsed = JSON.parse(fs.readFileSync(fullPath, 'utf-8'));
          card = normalizeCharacterCard(parsed, file);
        }
        if (card) {
          writeJson(path.join(CHARS_DIR, `${card.id}.json`), card);
          report.characters.push(card.name);
        }
      } catch (err) {
        report.errors.push(`角色卡 ${file}: ${err.message}`);
      }
    }
  }

  // 2. Presets (OpenAI Settings/*.json)
  const presetsSource = path.join(stDataDir, 'OpenAI Settings');
  if (fs.existsSync(presetsSource)) {
    for (const file of fs.readdirSync(presetsSource)) {
      if (!file.endsWith('.json')) continue;
      const fullPath = path.join(presetsSource, file);
      try {
        const raw = JSON.parse(fs.readFileSync(fullPath, 'utf-8'));
        const preset = normalizePreset(raw, file);
        writeJson(path.join(PRESETS_DIR, `${preset.id}.json`), preset);
        report.presets.push(preset.name);
      } catch (err) {
        report.errors.push(`预设 ${file}: ${err.message}`);
      }
    }
  }

  // 3. Worlds (worlds/*.json, skip .bak files)
  const worldsSource = path.join(stDataDir, 'worlds');
  if (fs.existsSync(worldsSource)) {
    createTreeBackup('同步导入酒馆世界书前自动保护');
    const tree = getWorldTree();
    for (const file of fs.readdirSync(worldsSource)) {
      if (!file.endsWith('.json')) continue;
      const fullPath = path.join(worldsSource, file);
      try {
        const raw = JSON.parse(fs.readFileSync(fullPath, 'utf-8'));
        const branch = parseWorldInfoToBranch(raw, file);
        if (branch.nodes.length === 0) continue;

        const existingIdx = tree.branches.findIndex((b) => b.id === branch.id);
        if (existingIdx >= 0) {
          tree.branches[existingIdx] = mergeImportedBranch(tree.branches[existingIdx], branch);
        } else {
          tree.branches.push(branch);
        }
        report.branches.push(`${branch.name} (${branch.nodes.length}条)`);
      } catch (err) {
        report.errors.push(`世界书 ${file}: ${err.message}`);
      }
    }
    saveWorldTree(tree);
  }

  return report;
}
