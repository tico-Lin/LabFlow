// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * LabFlow v1.0 RC — Global Command Palette Fuzzy Search Engine (Pure TypeScript)
 * Decoupled, deterministic, CJK + Latin fuzzy matcher covering:
 *  1. 14 LabFlow Workstations ('studio')
 *  2. Physical Disk Workspace Files ('file')
 *  3. Knowledge Star Map Nodes ('starmap')
 *  4. System Quick Actions ('action')
 */

export type CommandPaletteCategory = 'studio' | 'file' | 'starmap' | 'action';

export const COMMAND_PALETTE_CATEGORY_ORDER: CommandPaletteCategory[] = [
  'studio',
  'file',
  'starmap',
  'action',
];

export interface CommandPaletteItem {
  id: string;
  category: CommandPaletteCategory;
  title: string;
  subtitle?: string;
  keywords?: string[];
  badge?: string;
  icon?: string;
  payload?: string;
  priority?: number;
}

export interface CommandPaletteSearchResult {
  item: CommandPaletteItem;
  score: number;
}

export interface CommandPaletteSearchOptions {
  limit?: number;
  categoryFilter?: CommandPaletteCategory | 'all';
}

function normalizeToken(input: string): string {
  return input.trim().toLowerCase().normalize('NFKC');
}

/**
 * Computes a deterministic fuzzy similarity score (>0 = match, 0 = no match)
 * supporting Latin, CJK (Traditional/Simplified Chinese, Japanese), and abbreviations.
 */
export function fuzzyScoreText(rawQuery: string, rawTarget: string): number {
  const query = normalizeToken(rawQuery);
  if (!query) return 1;
  const target = normalizeToken(rawTarget);
  if (!target) return 0;

  if (target === query) return 120;
  if (target.startsWith(query)) return 96 - Math.min(20, (target.length - query.length) * 0.4);

  const subIdx = target.indexOf(query);
  if (subIdx !== -1) {
    const prevChar = subIdx > 0 ? target[subIdx - 1] : ' ';
    const boundaryBonus = /[\s/_.\-·:()[\]]/.test(prevChar) ? 14 : 0;
    return Math.max(30, 74 + boundaryBonus - subIdx * 0.6);
  }

  // Ordered subsequence fuzzy matching (e.g. "mcz" -> "MnCo2O4_xrd", "分子圖" -> "分子結構繪圖")
  let qIdx = 0;
  let score = 0;
  let consecutive = 0;
  let firstMatchIdx = -1;

  for (let tIdx = 0; tIdx < target.length && qIdx < query.length; tIdx++) {
    if (target[tIdx] === query[qIdx]) {
      if (firstMatchIdx === -1) firstMatchIdx = tIdx;
      consecutive += 1;
      const prevChar = tIdx > 0 ? target[tIdx - 1] : ' ';
      const boundary = /[\s/_.\-·:()[\]]/.test(prevChar) ? 5 : 0;
      score += 6 + consecutive * 3 + boundary;
      qIdx += 1;
    } else {
      consecutive = 0;
    }
  }

  if (qIdx < query.length) return 0;

  const spanPenalty = firstMatchIdx > 0 ? Math.min(14, firstMatchIdx * 0.4) : 0;
  const lengthRatio = query.length / Math.max(1, target.length);
  return Math.max(10, Math.round((score * 0.75 + lengthRatio * 20 - spanPenalty) * 10) / 10);
}

function scoreSingleTokenAgainstItem(token: string, item: CommandPaletteItem): number {
  const titleScore = fuzzyScoreText(token, item.title);
  const subtitleScore = item.subtitle ? fuzzyScoreText(token, item.subtitle) * 0.72 : 0;
  const badgeScore = item.badge ? fuzzyScoreText(token, item.badge) * 0.65 : 0;
  let keywordScore = 0;
  if (item.keywords && item.keywords.length > 0) {
    for (const kw of item.keywords) {
      const s = fuzzyScoreText(token, kw) * 0.85;
      if (s > keywordScore) keywordScore = s;
    }
  }
  return Math.max(titleScore, subtitleScore, badgeScore, keywordScore);
}

/**
 * Searches command palette items across all 4 categories with multi-token AND semantics.
 */
export function searchCommandPalette(
  items: CommandPaletteItem[],
  rawQuery: string,
  options: CommandPaletteSearchOptions = {}
): CommandPaletteSearchResult[] {
  const { limit = 40, categoryFilter = 'all' } = options;
  const filteredByCategory =
    categoryFilter === 'all' ? items : items.filter((item) => item.category === categoryFilter);

  const normalized = normalizeToken(rawQuery);
  if (!normalized) {
    const categoryRank = new Map<CommandPaletteCategory, number>(
      COMMAND_PALETTE_CATEGORY_ORDER.map((c, idx) => [c, idx])
    );
    return filteredByCategory
      .map((item) => ({
        item,
        score: (10 - (categoryRank.get(item.category) ?? 5)) * 10 + (item.priority ?? 0),
      }))
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);
  }

  const tokens = normalized.split(/\s+/).filter(Boolean);
  const results: CommandPaletteSearchResult[] = [];

  for (const item of filteredByCategory) {
    let totalScore = 0;
    let allTokensMatched = true;

    for (const token of tokens) {
      const tokenScore = scoreSingleTokenAgainstItem(token, item);
      if (tokenScore <= 0) {
        allTokensMatched = false;
        break;
      }
      totalScore += tokenScore;
    }

    if (!allTokensMatched) continue;

    // Bonus for full phrase match in title
    const fullTitleBonus = tokens.length > 1 ? fuzzyScoreText(normalized, item.title) * 0.35 : 0;
    const priorityBoost = (item.priority ?? 0) * 0.5;
    results.push({
      item,
      score: Math.round((totalScore / tokens.length + fullTitleBonus + priorityBoost) * 10) / 10,
    });
  }

  results.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.item.title.localeCompare(b.item.title);
  });

  return results.slice(0, limit);
}

/**
 * Groups search results in canonical category order while preserving relevance ranking within each group.
 */
export function groupCommandResults(
  results: CommandPaletteSearchResult[]
): { category: CommandPaletteCategory; items: CommandPaletteSearchResult[] }[] {
  const map = new Map<CommandPaletteCategory, CommandPaletteSearchResult[]>();
  for (const cat of COMMAND_PALETTE_CATEGORY_ORDER) {
    map.set(cat, []);
  }
  for (const entry of results) {
    const bucket = map.get(entry.item.category);
    if (bucket) bucket.push(entry);
  }
  return COMMAND_PALETTE_CATEGORY_ORDER.map((category) => ({
    category,
    items: map.get(category) ?? [],
  })).filter((g) => g.items.length > 0);
}
