// Number extraction: every number as it is written in the source text.

/** One number found in the source text. */
export interface ExtractedNumber {
  /**
   * The magnitude as written, with thousands separators removed: "1,482.6" → 1482.6.
   * Signs, parentheses and currency symbols are not part of the number.
   */
  value: number
  /** The number as written, including an adjacent scale word: "1,482.6", "18.6 billion", "4.2bn". */
  text: string
  /** The adjacent scale word as written ("billion", "bn", "M"), or `null` for a bare number. */
  scaleWord: string | null
  /** The multiplier the scale word declares (1e9 for "billion"), or `null` for a bare number. */
  declaredScale: number | null
  /** Offset of the first digit in the source text. */
  start: number
  /** Offset just after the number (and its scale word, when there is one). */
  end: number
}

// One optional whitespace character, then a scale word that is not the start
// of a longer word: "18.6 billion", "4.2bn", "125M", "$500k", "1.2 tn".
const ADJACENT_SCALE = /^\s?(trillions?|tn|billions?|bn|millions?|mn|mm|thousands?|[tbmk])(?![a-z])/i

// English grouping ("18,642", "1,234.5") or a plain number ("4.2", "2026").
// A comma that is not followed by exactly three digits ends the number, so a
// comma decimal such as "4,2" reads as 4 and 2, never as 4.2 or 42.
const NUMBER = /\d{1,3}(?:,\d{3})+(?:\.\d+)?(?![\d,])|\d+(?:\.\d+)?/g

/** The multiplier for a scale word: trillion/tn/t → 1e12, billion/bn/b → 1e9, million/mn/mm/m → 1e6, thousand/k → 1e3. */
export function scaleOfWord(word: string): number {
  const s = word.toLowerCase()
  if (s.startsWith('tr') || s === 'tn' || s === 't') return 1e12
  if (s.startsWith('b')) return 1e9
  if (s.startsWith('m')) return 1e6
  return 1e3
}

/**
 * Extracts every number in `text`, in document order.
 *
 * - English thousands grouping is understood: "18,642" → 18642, "1,234.5" → 1234.5.
 * - A comma not followed by exactly three digits ends the number: "4,2" → 4 and 2.
 * - A scale word directly after the number is recorded: "$18.6 billion", "4.2bn", "125M".
 * - Digits inside words count: "Q4" → 4, "FY2026" → 2026.
 * - Signs and parentheses are ignored: "(0.12)" → 0.12.
 */
export function extractNumbers(text: string): ExtractedNumber[] {
  const out: ExtractedNumber[] = []
  for (const match of text.matchAll(NUMBER)) {
    const value = Number(match[0].replace(/,/g, ''))
    if (!Number.isFinite(value)) continue
    const start = match.index ?? 0
    const numeralEnd = start + match[0].length
    const scale = text.slice(numeralEnd, numeralEnd + 12).match(ADJACENT_SCALE)
    const scaleWord = scale?.[1] ?? null
    const end = scale ? numeralEnd + scale[0].length : numeralEnd
    out.push({
      value,
      text: text.slice(start, end),
      scaleWord,
      declaredScale: scaleWord ? scaleOfWord(scaleWord) : null,
      start,
      end,
    })
  }
  return out
}
