// Numeric fact membership: does each claimed figure literally appear in the
// source text, at a unit scale its kind allows?
//
// This is a necessary-not-sufficient test. It proves a number is present in
// the source; it does not prove the number belongs to the right row, column,
// period or currency.

import { extractNumbers, type ExtractedNumber } from './numbers.js'

/**
 * How a value is written and stored, which decides the scales it may match at.
 *
 * - `monetary`: amounts of money. Matches the written number × 1, 1e3, 1e6, 1e9 or 1e12.
 * - `per_share`: per-share amounts such as EPS. Matches × 1 ("$0.84") or × 0.01 ("84 cents").
 * - `percent`: percentages and margins. Matches × 1 (53.2) or × 0.01 (0.532).
 */
export type FactKind = 'monetary' | 'per_share' | 'percent'

/** A numeric claim to check against the source, for example one figure an LLM extracted. */
export interface Fact {
  /** Your identifier for the fact, such as a field path. Returned unchanged. */
  id: string
  /** The claimed value in base units: $18.6 billion is 18_600_000_000, not 18.6. */
  value: number
  kind: FactKind
}

/** Where a supported fact was found in the source. */
export interface SourceMatch {
  /** The source text that supports the value: "18.6 billion", "1,482.6", "84", "—". */
  text: string
  /** Offset of the match in the source text. */
  start: number
  /** Offset just after the match. */
  end: number
  /** The multiplier applied to the written number: written × scale = |value|. */
  scale: number
  /** Up to 40 characters either side of the match, whitespace collapsed. */
  context: string
}

/** Why a fact was not supported. */
export type UnsupportedReason =
  /** No number in the source equals the value at any scale its kind allows. */
  | 'not_found_in_source'
  /** The value is not a finite number (NaN, Infinity, or not a number at all). */
  | 'invalid_value'
  /** The kind is not one of `monetary`, `per_share` or `percent`. */
  | 'unknown_kind'

export type SupportedFact<F extends Fact = Fact> = F & { match: SourceMatch }
export type UnsupportedFact<F extends Fact = Fact> = F & { reason: UnsupportedReason }

/** Result of {@link verifyFacts}. Both lists keep the input order. */
export interface VerificationResult<F extends Fact = Fact> {
  supported: SupportedFact<F>[]
  unsupported: UnsupportedFact<F>[]
}

const SCALES_BY_KIND: Readonly<Record<FactKind, readonly number[]>> = {
  monetary: [1, 1e3, 1e6, 1e9, 1e12],
  per_share: [1, 0.01], // "$0.84" or "84 cents"
  percent: [1, 0.01], // "53.2%" stored as 53.2 or as 0.532
}

// Zero placeholders: a standalone em dash, en dash or "nil", or a plain hyphen
// only when it is a whole table cell ("| - |"). A prose hyphen ("Q3 - results")
// does not count.
const ZERO_PLACEHOLDER = /(?:^|[\s|(])(—|–|nil)(?=$|[\s|)])|\|\s*(-{1,2})\s*\|/im

const CONTEXT_CHARS = 40

function isFactKind(kind: unknown): kind is FactKind {
  return kind === 'monetary' || kind === 'per_share' || kind === 'percent'
}

// Equal within a relative 1e-9 (absolute 1e-9 near zero): absorbs floating
// point noise such as 0.532 / 0.01, and nothing more. There is no rounding
// tolerance.
function sameNumber(a: number, b: number): boolean {
  return Math.abs(a - b) <= Math.max(1e-9, Math.abs(b) * 1e-9)
}

/** The scale at which `written` supports a non-zero `value`, or null. */
function matchingScale(value: number, written: Pick<ExtractedNumber, 'value' | 'declaredScale'>, kind: FactKind): number | null {
  // A written zero supports only a zero. Without this, the absolute 1e-9 floor
  // would let a "0" anywhere in the document support any monetary value up to
  // 1,000 at the 1e12 scale (1000 / 1e12 = 1e-9).
  if (written.value === 0) return null
  const magnitude = Math.abs(value)
  for (const scale of SCALES_BY_KIND[kind]) {
    if (!sameNumber(magnitude / scale, written.value)) continue
    // A monetary number written with a scale word supports the value only at
    // that scale: "$18.6 billion" supports 18_600_000_000, never a stored 18.6.
    if (kind === 'monetary' && written.declaredScale != null && written.declaredScale !== scale) continue
    return scale
  }
  return null
}

/**
 * Whether one written number supports a claimed value.
 *
 * - Magnitudes are compared, so a written "(0.12)" supports -0.12.
 * - A monetary number with a scale word supports the value only at that scale.
 *   A bare number (a table cell whose unit lives in a header) may match at any
 *   allowed scale.
 * - A zero value is supported only by a written 0. Zero placeholders such as
 *   "—" are recognised by {@link verifyFacts}, which sees the whole document.
 */
export function supportsValue(
  value: number,
  written: Pick<ExtractedNumber, 'value' | 'declaredScale'>,
  kind: FactKind,
): boolean {
  if (!Number.isFinite(value) || !isFactKind(kind)) return false
  if (value === 0) return written.value === 0
  return matchingScale(value, written, kind) !== null
}

function contextOf(text: string, start: number, end: number): string {
  return text
    .slice(Math.max(0, start - CONTEXT_CHARS), Math.min(text.length, end + CONTEXT_CHARS))
    .replace(/\s+/g, ' ')
    .trim()
}

function matchAt(text: string, start: number, end: number, scale: number): SourceMatch {
  return { text: text.slice(start, end), start, end, scale, context: contextOf(text, start, end) }
}

function findZeroPlaceholder(text: string): { start: number; end: number } | null {
  const m = ZERO_PLACEHOLDER.exec(text)
  if (!m) return null
  const token = m[1] ?? m[2] ?? ''
  const start = m.index + m[0].indexOf(token)
  return { start, end: start + token.length }
}

/**
 * Checks each fact against `sourceText` and splits them into supported and
 * unsupported. A fact is supported when some number in the source equals its
 * value at a scale its kind allows (see {@link FactKind}); the first such
 * number in document order is returned as the match.
 *
 * Fail-closed: anything that cannot be shown to be present is unsupported,
 * including non-finite values and unknown kinds.
 *
 * This is document-wide membership only. It does not check which row, label,
 * period, currency or sign the number belongs to, and it does not round.
 */
export function verifyFacts<F extends Fact>(sourceText: string, facts: readonly F[]): VerificationResult<F> {
  const text = typeof sourceText === 'string' ? sourceText : ''
  const numbers = extractNumbers(text)
  const supported: SupportedFact<F>[] = []
  const unsupported: UnsupportedFact<F>[] = []
  let placeholder: { start: number; end: number } | null | undefined

  for (const fact of facts) {
    if (!isFactKind(fact.kind)) {
      unsupported.push({ ...fact, reason: 'unknown_kind' })
      continue
    }
    if (typeof fact.value !== 'number' || !Number.isFinite(fact.value)) {
      unsupported.push({ ...fact, reason: 'invalid_value' })
      continue
    }

    let match: SourceMatch | null = null
    if (fact.value === 0) {
      const zero = numbers.find(n => n.value === 0)
      if (placeholder === undefined) placeholder = findZeroPlaceholder(text)
      const first = [zero, placeholder].filter(c => c != null).sort((a, b) => a.start - b.start)[0]
      if (first) match = matchAt(text, first.start, first.end, 1)
    } else {
      for (const n of numbers) {
        const scale = matchingScale(fact.value, n, fact.kind)
        if (scale !== null) {
          match = matchAt(text, n.start, n.end, scale)
          break
        }
      }
    }

    if (match) supported.push({ ...fact, match })
    else unsupported.push({ ...fact, reason: 'not_found_in_source' })
  }

  return { supported, unsupported }
}
