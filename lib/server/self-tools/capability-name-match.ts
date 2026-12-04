const TOKEN_WEIGHT = 10;

export function tokenizeWords(value: string): string[] {
  return value
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((token) => token.length > 0);
}

function characterBigrams(value: string): Set<string> {
  const plain = tokenizeWords(value).join("");
  const grams = new Set<string>();
  for (let at = 0; at + 1 < plain.length; at += 1) grams.add(plain.slice(at, at + 2));
  return grams;
}

export function nameAffinity(input: string, candidate: string): number {
  const candidateTokens = new Set(tokenizeWords(candidate));
  const sharedTokens = new Set(tokenizeWords(input).filter((token) => candidateTokens.has(token))).size;
  const candidateBigrams = characterBigrams(candidate);
  const sharedBigrams = [...characterBigrams(input)].filter((gram) => candidateBigrams.has(gram)).length;
  return sharedTokens * TOKEN_WEIGHT + sharedBigrams;
}
