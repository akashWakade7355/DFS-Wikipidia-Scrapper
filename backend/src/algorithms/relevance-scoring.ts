import type {
  ArticleIdentity,
  LinkOption,
  RelevanceEvidence,
} from '@wikipath/shared';

const STOP_WORDS = new Set([
  'a',
  'an',
  'and',
  'for',
  'in',
  'of',
  'on',
  'the',
  'to',
]);

function decodedTitle(value: string): string {
  const underscored = value.replaceAll('_', ' ');
  try {
    return decodeURIComponent(underscored);
  } catch {
    return underscored;
  }
}

export function normalizeTitle(value: string): string {
  return decodedTitle(value)
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLocaleLowerCase('en-US')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function characterBigrams(value: string): Map<string, number> {
  const result = new Map<string, number>();
  for (let index = 0; index < value.length - 1; index += 1) {
    const pair = value.slice(index, index + 2);
    result.set(pair, (result.get(pair) ?? 0) + 1);
  }
  return result;
}

function titleSimilarity(left: string, right: string): number {
  if (left === right) return 1;
  if (!left || !right) return 0;
  const leftPairs = characterBigrams(left);
  const rightPairs = characterBigrams(right);
  const leftCount = [...leftPairs.values()].reduce(
    (sum, count) => sum + count,
    0,
  );
  const rightCount = [...rightPairs.values()].reduce(
    (sum, count) => sum + count,
    0,
  );
  if (leftCount + rightCount === 0) return 0;
  let shared = 0;
  for (const [pair, count] of leftPairs) {
    shared += Math.min(count, rightPairs.get(pair) ?? 0);
  }
  return (2 * shared) / (leftCount + rightCount);
}

function keywordTokens(value: string): Set<string> {
  return new Set(
    normalizeTitle(value)
      .split(' ')
      .filter((token) => token.length > 1 && !STOP_WORDS.has(token)),
  );
}

function overlapPercent(
  targetTokens: Set<string>,
  candidateTokens: Set<string>,
) {
  if (targetTokens.size === 0) return 0;
  let matched = 0;
  for (const token of targetTokens) {
    if (candidateTokens.has(token)) matched += 1;
  }
  return Math.round((matched / targetTokens.size) * 100);
}

function scoreCandidate(
  option: LinkOption,
  target: ArticleIdentity,
): Omit<RelevanceEvidence, 'guidedOrder'> {
  const targetTitle = normalizeTitle(target.title);
  const candidateTitle = normalizeTitle(option.targetReference);
  const label = normalizeTitle(option.observedLabel ?? '');
  const context = normalizeTitle((option.context ?? '').slice(0, 512));
  const targetTokens = keywordTokens(target.title);
  const candidateTokens = new Set([
    ...keywordTokens(option.targetReference),
    ...keywordTokens(option.observedLabel ?? ''),
    ...keywordTokens((option.context ?? '').slice(0, 512)),
  ]);
  const canonicalIdentityMatch = option.targetPageId === target.pageId;
  const exactTitleMatch =
    candidateTitle === targetTitle ||
    (label.length > 0 && label === targetTitle);
  const titleSimilarityScore = Math.round(
    titleSimilarity(candidateTitle, targetTitle) * 100,
  );
  const keywordOverlap = overlapPercent(targetTokens, candidateTokens);
  const labelSimilarity = Math.round(titleSimilarity(label, targetTitle) * 100);
  const contextOverlap = overlapPercent(targetTokens, keywordTokens(context));
  const score = canonicalIdentityMatch
    ? 1_000
    : exactTitleMatch
      ? 950
      : Math.round(
          titleSimilarityScore * 6 +
            keywordOverlap * 2.5 +
            labelSimilarity +
            contextOverlap * 0.5,
        );

  return {
    score,
    canonicalIdentityMatch,
    exactTitleMatch,
    titleSimilarity: titleSimilarityScore,
    keywordOverlap,
    labelSimilarity,
    contextOverlap,
  };
}

export function rankGuidedOptions(
  options: LinkOption[],
  target: ArticleIdentity,
): { options: LinkOption[]; candidateOrder: number[] } {
  const ranked = options.map((option, index) => ({
    index,
    relevance: scoreCandidate(option, target),
  }));
  ranked.sort(
    (left, right) =>
      right.relevance.score - left.relevance.score ||
      options[left.index]!.orderIndex - options[right.index]!.orderIndex,
  );

  const relevanceByIndex = new Map<number, RelevanceEvidence>();
  ranked.forEach(({ index, relevance }, rank) => {
    relevanceByIndex.set(index, { ...relevance, guidedOrder: rank + 1 });
  });

  return {
    options: options.map((option, index) => ({
      ...option,
      relevance: relevanceByIndex.get(index),
    })),
    candidateOrder: ranked.map(({ index }) => index),
  };
}
