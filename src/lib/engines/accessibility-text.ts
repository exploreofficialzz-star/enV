export type AccessibilityReadabilityMetrics = {
  words: number;
  sentences: number;
  syllables: number;
  complexWords: number;
  ease: number;
  grade: number;
  gunningFog: number;
};

function estimateSyllables(word: string): number {
  const normalized = word.toLowerCase().replace(/[^a-z]/g, "");
  if (!normalized) return 0;
  if (normalized.length <= 3) return 1;
  const groups = normalized
    .replace(/(?:[^aeiouy]+$)/, "")
    .replace(/^y/, "")
    .match(/[aeiouy]{1,2}/g);
  return Math.max(1, groups?.length ?? 1);
}

/**
 * English-only readability estimates. Gunning Fog complex-word counts use a
 * simple 3+-syllable heuristic; they are not a linguistic dictionary lookup.
 */
export function calculateReadabilityMetrics(text: string): AccessibilityReadabilityMetrics | null {
  const clean = text.trim();
  const words = clean.match(/[A-Za-z]+(?:['-][A-Za-z]+)*/g) ?? [];
  if (words.length === 0) return null;

  const sentences = Math.max(1, clean.split(/[.!?]+/).filter(Boolean).length);
  const syllableCount = words.reduce((sum, word) => sum + estimateSyllables(word), 0);
  const complexWords = words.reduce((sum, word) => sum + (estimateSyllables(word) >= 3 ? 1 : 0), 0);
  const wordsPerSentence = words.length / sentences;
  const syllablesPerWord = syllableCount / words.length;
  const complexWordRatio = complexWords / words.length;

  return {
    words: words.length,
    sentences,
    syllables: syllableCount,
    complexWords,
    ease: 206.835 - 1.015 * wordsPerSentence - 84.6 * syllablesPerWord,
    grade: 0.39 * wordsPerSentence + 11.8 * syllablesPerWord - 15.59,
    gunningFog: 0.4 * (wordsPerSentence + 100 * complexWordRatio),
  };
}
