/**
 * Pure-JS Content Quality Checker (Word Count, Readability, Jaccard Similarity, Stuffing)
 */

function tokenize(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/<[^>]+>/g, " ")
    .replace(/[^a-z0-9\u0900-\u097f\s]+/g, " ")
    .split(/\s+/)
    .filter(Boolean);
}

function buildShingles(words, k = 3) {
  const set = new Set();
  if (words.length < k) {
    if (words.length > 0) set.add(words.join(" "));
    return set;
  }
  for (let i = 0; i <= words.length - k; i++) {
    set.add(words.slice(i, i + k).join(" "));
  }
  return set;
}

export function jaccardSimilarity(textA, textB) {
  const a = buildShingles(tokenize(textA), 3);
  const b = buildShingles(tokenize(textB), 3);
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const item of a) {
    if (b.has(item)) intersection++;
  }
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : Number((intersection / union).toFixed(3));
}

export function analyzeContentQuality({
  description = "",
  referenceText = "",
  targetKeyword = "",
  isPdp = true,
}) {
  const words = tokenize(description);
  const wordCount = words.length;

  // Keyword density
  const kwTokens = tokenize(targetKeyword);
  let kwMatches = 0;
  if (kwTokens.length > 0 && words.length >= kwTokens.length) {
    for (let i = 0; i <= words.length - kwTokens.length; i++) {
      let match = true;
      for (let j = 0; j < kwTokens.length; j++) {
        if (words[i + j] !== kwTokens[j]) {
          match = false;
          break;
        }
      }
      if (match) kwMatches++;
    }
  }

  const keywordDensity =
    wordCount > 0 && kwTokens.length > 0
      ? Number((((kwMatches * kwTokens.length) / wordCount) * 100).toFixed(2))
      : 0;
  const keywordStuffing = keywordDensity > 3.5;

  // Readability (avg sentence length)
  const sentences = String(description || "")
    .replace(/<[^>]+>/g, " ")
    .split(/[.!?।\n]+/)
    .map(s => s.trim())
    .filter(Boolean);
  const avgWordsPerSentence =
    sentences.length > 0 ? Number((wordCount / sentences.length).toFixed(1)) : wordCount;
  const readability =
    avgWordsPerSentence <= 18 ? "Easy" : avgWordsPerSentence <= 26 ? "Moderate" : "Complex";

  // Duplicate check vs publisher/reference text
  const duplicateScore = referenceText ? jaccardSimilarity(description, referenceText) : 0;

  // Hindi/Hinglish/English mix check
  const hasDevanagari = /[\u0900-\u097f]/.test(description);
  const hasHinglish = /\b(kaisi|padhni|chahiye|medium|fayde|kitab|bhasha|shamil)\b/i.test(
    description,
  );
  const languageMix = hasDevanagari
    ? "Hindi + English"
    : hasHinglish
      ? "Hinglish + English"
      : "English";

  const warnings = [];
  if (isPdp && wordCount < 200) {
    warnings.push(`PDP description has ${wordCount} words (recommended 200+ unique words).`);
  }
  if (keywordStuffing) {
    warnings.push(`Keyword density is ${keywordDensity}% (> 3.5% risks stuffing).`);
  }
  if (duplicateScore > 0.45) {
    warnings.push(`High similarity (${Math.round(duplicateScore * 100)}%) with publisher text.`);
  }

  return {
    wordCount,
    keywordDensity,
    keywordStuffing,
    avgWordsPerSentence,
    readability,
    duplicateScore,
    languageMix,
    warnings,
  };
}
