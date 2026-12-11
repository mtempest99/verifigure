import { describe, expect, it } from 'vitest'
import { supportsValue, verifyFacts, type Fact, type FactKind } from 'verifigure'

const fact = (value: number, kind: FactKind = 'monetary', id = 'f'): Fact => ({ id, value, kind })
const isSupported = (text: string, value: number, kind: FactKind = 'monetary') =>
  verifyFacts(text, [fact(value, kind)]).supported.length === 1
const bare = (value: number) => ({ value, declaredScale: null })
const scaled = (value: number, declaredScale: number) => ({ value, declaredScale })

// Ported from the original module's tests, with synthetic text.
describe('scale-aware membership (ported cases)', () => {
  it('"$18.6 billion" supports a stored 18_600_000_000 but not a mis-scaled stored 18.6', () => {
    const text = 'Revenue for the third quarter was a record $18.6 billion, up 34% from a year ago.'
    expect(verifyFacts(text, [fact(18_600_000_000, 'monetary', 'revenue')])).toEqual({
      supported: [
        {
          id: 'revenue',
          value: 18_600_000_000,
          kind: 'monetary',
          match: {
            text: '18.6 billion',
            start: 44,
            end: 56,
            scale: 1e9,
            context: 'nue for the third quarter was a record $18.6 billion, up 34% from a year ago.',
          },
        },
      ],
      unsupported: [],
    })
    expect(verifyFacts(text, [fact(18.6, 'monetary', 'revenue')])).toEqual({
      supported: [],
      unsupported: [{ id: 'revenue', value: 18.6, kind: 'monetary', reason: 'not_found_in_source' }],
    })
  })

  it('a bare table cell "18,642" under an "(in millions)" header supports the expanded value', () => {
    const text = 'Revenue (in millions) | Revenue | 18,642 |'
    const { supported } = verifyFacts(text, [fact(18_642_000_000)])
    expect(supported[0]?.match).toMatchObject({ text: '18,642', scale: 1e6 })
  })

  it('"4.2bn" supports 4.2e9 but not an unscaled 4.2', () => {
    const text = 'Quarterly revenue reached 4.2bn during the period.'
    expect(isSupported(text, 4.2e9)).toBe(true)
    expect(isSupported(text, 4.2)).toBe(false)
  })

  it('diluted EPS 0.84 is supported by "$0.84"', () => {
    expect(isSupported('Diluted earnings per share were $0.84 for the quarter.', 0.84, 'per_share')).toBe(true)
  })

  it('a zero value is supported by an em-dash placeholder', () => {
    const { supported } = verifyFacts('Operating income for the quarter was — versus the prior period.', [fact(0)])
    expect(supported[0]?.match.text).toBe('—')
  })

  it('a negative EPS -0.12 is supported by accounting parentheses "$(0.12)"', () => {
    expect(isSupported('The company reported a loss per share of $(0.12) for the quarter.', -0.12, 'per_share')).toBe(true)
  })

  it('a prose hyphen does not support a hallucinated zero', () => {
    const text = 'Example Co Q3 - results were strong with revenue of $500 million and margin of 41.2 percent.'
    expect(verifyFacts(text, [fact(0, 'monetary', 'operatingIncome')]).unsupported).toEqual([
      { id: 'operatingIncome', value: 0, kind: 'monetary', reason: 'not_found_in_source' },
    ])
  })

  it.each([
    ['| Operating income | — | 12.1 |', '—'],
    ['| Operating income | - | 12.1 |', '-'],
    ['Operating income — nil for the period', '—'],
    ['Operating income nil for the period', 'nil'],
  ])('a zero placeholder supports a legitimate zero: %s', (text, matched) => {
    expect(verifyFacts(text, [fact(0)]).supported[0]?.match.text).toBe(matched)
  })

  it('"€4,2 billion" does NOT support 4.2e9', () => {
    const text = 'Revenue for the quarter reached €4,2 billion according to preliminary figures released today.'
    expect(isSupported(text, 4_200_000_000)).toBe(false)
  })
})

describe('supportsValue', () => {
  it('monetary: a bare number matches at 1, 1e3, 1e6, 1e9 and 1e12', () => {
    for (const value of [1482.6, 1_482_600, 1_482_600_000, 1_482_600_000_000, 1_482_600_000_000_000]) {
      expect(supportsValue(value, bare(1482.6), 'monetary')).toBe(true)
    }
    expect(supportsValue(1_482_600_000_000_000_000, bare(1482.6), 'monetary')).toBe(false)
    expect(supportsValue(14.826, bare(1482.6), 'monetary')).toBe(false)
  })

  it('monetary: a scale word restricts the match to that scale', () => {
    expect(supportsValue(18_600_000_000, scaled(18.6, 1e9), 'monetary')).toBe(true)
    expect(supportsValue(18_600_000, scaled(18.6, 1e9), 'monetary')).toBe(false)
    expect(supportsValue(18.6, scaled(18.6, 1e9), 'monetary')).toBe(false)
    expect(supportsValue(18_600_000_000_000, scaled(18.6, 1e9), 'monetary')).toBe(false)
  })

  it('per_share: matches at 1 ("$0.84") or 0.01 ("84 cents")', () => {
    expect(supportsValue(0.84, bare(0.84), 'per_share')).toBe(true)
    expect(supportsValue(0.84, bare(84), 'per_share')).toBe(true)
    expect(supportsValue(84, bare(0.84), 'per_share')).toBe(false)
    expect(supportsValue(840, bare(0.84), 'per_share')).toBe(false)
  })

  it('per_share and percent ignore scale words', () => {
    expect(supportsValue(0.84, scaled(0.84, 1e9), 'per_share')).toBe(true)
    expect(supportsValue(53.2, scaled(53.2, 1e6), 'percent')).toBe(true)
  })

  it('percent: matches at 1 (53.2) or 0.01 (0.532)', () => {
    expect(supportsValue(53.2, bare(53.2), 'percent')).toBe(true)
    expect(supportsValue(0.532, bare(53.2), 'percent')).toBe(true)
    expect(supportsValue(5320, bare(53.2), 'percent')).toBe(false)
  })

  it('compares magnitudes', () => {
    expect(supportsValue(-0.12, bare(0.12), 'per_share')).toBe(true)
    expect(supportsValue(-18_450_000, bare(18450), 'monetary')).toBe(true)
  })

  it('zero is supported only by a written zero', () => {
    expect(supportsValue(0, bare(0), 'monetary')).toBe(true)
    expect(supportsValue(0, bare(0.5), 'monetary')).toBe(false)
    expect(supportsValue(-0, bare(0), 'percent')).toBe(true)
  })

  it('is exact: no rounding tolerance', () => {
    expect(supportsValue(18_642_000_000, scaled(18.6, 1e9), 'monetary')).toBe(false)
    expect(supportsValue(53.197, bare(53.2), 'percent')).toBe(false)
    expect(supportsValue(1.3201, bare(1.32), 'per_share')).toBe(false)
  })

  it('absorbs floating-point noise from scaling', () => {
    expect(supportsValue(0.1 + 0.2, bare(0.3), 'percent')).toBe(true)
    expect(supportsValue(0.071, bare(7.1), 'percent')).toBe(true)
    expect(supportsValue(1_482_600_000, bare(1482.6), 'monetary')).toBe(true)
  })

  it('rejects non-finite values and unknown kinds', () => {
    expect(supportsValue(Number.NaN, bare(1), 'monetary')).toBe(false)
    expect(supportsValue(Number.POSITIVE_INFINITY, bare(1), 'monetary')).toBe(false)
    expect(supportsValue(1, bare(1), 'shares' as FactKind)).toBe(false)
  })
})

describe('verifyFacts: very large and very small values', () => {
  it('supports trillions written with a scale word or as a bare cell', () => {
    expect(isSupported('Assets under custody reached $1.2 trillion.', 1.2e12)).toBe(true)
    expect(isSupported('Total notional | 4,500 |', 4.5e15)).toBe(true)
    expect(isSupported('Total notional | 4,500 |', 4.5e18)).toBe(false)
  })

  it('supports small per-share and percent values', () => {
    expect(isSupported('A dividend of $0.001 per share was declared.', 0.001, 'per_share')).toBe(true)
    expect(isSupported('The fee rate was 0.01% of assets.', 0.0001, 'percent')).toBe(true)
    expect(isSupported('The fee rate was 0.01% of assets.', 0.01, 'percent')).toBe(true)
  })

  it('a written 0 never supports a non-zero value, at any scale', () => {
    // Regression: 1000 / 1e12 = 1e-9 sits inside the absolute floor, so the
    // original logic let a "0" support any monetary value up to 1,000.
    for (const value of [1e-12, 0.001, 1, 500, 1000]) {
      expect(isSupported('Other income was 0 for the period.', value)).toBe(false)
      expect(supportsValue(value, bare(0), 'monetary')).toBe(false)
    }
  })
})

describe('verifyFacts: zero placeholders', () => {
  it.each([
    ['| Restructuring charges | – | 1,105 |', '–'],
    ['| Income tax expense | NIL | 2.4 |', 'NIL'],
    ['| Goodwill impairment | -- | 37.0 |', '--'],
    ['Impairment charges (nil) in the period', 'nil'],
    ['| Goodwill impairment | 0 | 37.0 |', '0'],
    ['| Goodwill impairment | 0.00 | 37.0 |', '0.00'],
  ])('%s supports zero via %j', (text, matched) => {
    expect(verifyFacts(text, [fact(0)]).supported[0]?.match.text).toBe(matched)
  })

  it.each([
    'Exploration write-downs were nil.',
    'Exploration write-downs were nil, unchanged.',
    '| Metric | Q3 2026 |\n|---|---|\n| Revenue | 412.5 |',
    'Results for Q3 - in line with guidance at $412 million.',
    'Revenue rose 12-15% in the period.',
  ])('%j does not support zero', text => {
    expect(isSupported(text, 0)).toBe(false)
  })

  it('reports whichever zero evidence comes first in the document', () => {
    expect(verifyFacts('Charges were nil and other items were 0.', [fact(0)]).supported[0]?.match.text).toBe('nil')
    expect(verifyFacts('Other items were 0; charges were nil here.', [fact(0)]).supported[0]?.match.text).toBe('0')
  })

  it('treats -0 as zero', () => {
    expect(isSupported('| Impairment | — |', -0)).toBe(true)
  })
})

describe('verifyFacts: result shape', () => {
  it('keeps input order and extra fields in both lists', () => {
    const text = 'Revenue was $612.4 million and diluted EPS was $0.38.'
    const facts = [
      { id: 'a', value: 612_400_000, kind: 'monetary' as const, label: 'Revenue' },
      { id: 'b', value: 999, kind: 'monetary' as const, label: 'Invented' },
      { id: 'c', value: 0.38, kind: 'per_share' as const, label: 'Diluted EPS' },
      { id: 'd', value: 0.39, kind: 'per_share' as const, label: 'Off by a cent' },
    ]
    const { supported, unsupported } = verifyFacts(text, facts)
    expect(supported.map(f => [f.id, f.label, f.match.text])).toEqual([
      ['a', 'Revenue', '612.4 million'],
      ['c', 'Diluted EPS', '0.38'],
    ])
    expect(unsupported.map(f => [f.id, f.label, f.reason])).toEqual([
      ['b', 'Invented', 'not_found_in_source'],
      ['d', 'Off by a cent', 'not_found_in_source'],
    ])
  })

  it('returns the first supporting number in document order, with the scale used', () => {
    const text = 'Revenue | 1,482.6 |\nRevenue was $1,482.6 million.'
    expect(verifyFacts(text, [fact(1_482_600_000)]).supported[0]?.match).toEqual({
      text: '1,482.6',
      start: 10,
      end: 17,
      scale: 1e6,
      context: 'Revenue | 1,482.6 | Revenue was $1,482.6 million.',
    })
  })

  it('reports the 0.01 scale for "84 cents"', () => {
    expect(verifyFacts('Basic EPS was 84 cents.', [fact(0.84, 'per_share')]).supported[0]?.match.scale).toBe(0.01)
  })

  it('limits context to 40 characters either side and collapses whitespace', () => {
    const text = `${'x'.repeat(100)}  Net income\n\n was $214.8 million  ${'y'.repeat(100)}`
    const context = verifyFacts(text, [fact(214_800_000)]).supported[0]?.match.context
    expect(context).toBe(`${'x'.repeat(20)} Net income was $214.8 million ${'y'.repeat(38)}`)
  })

  it('does not mutate the input facts', () => {
    const facts = [fact(1)]
    const copy = structuredClone(facts)
    verifyFacts('1', facts)
    expect(facts).toEqual(copy)
  })
})

describe('verifyFacts: fail-closed', () => {
  it('rejects non-finite values as invalid_value', () => {
    const text = 'NaN Infinity 1 2 3'
    const { unsupported } = verifyFacts(text, [
      fact(Number.NaN, 'monetary', 'nan'),
      fact(Number.POSITIVE_INFINITY, 'monetary', 'inf'),
      { id: 'str', value: '1' as unknown as number, kind: 'monetary' },
    ])
    expect(unsupported.map(f => [f.id, f.reason])).toEqual([
      ['nan', 'invalid_value'],
      ['inf', 'invalid_value'],
      ['str', 'invalid_value'],
    ])
  })

  it('rejects unknown kinds as unknown_kind', () => {
    expect(verifyFacts('100', [{ id: 'x', value: 100, kind: 'shares' as FactKind }]).unsupported).toEqual([
      { id: 'x', value: 100, kind: 'shares', reason: 'unknown_kind' },
    ])
  })

  it('supports nothing against an empty or missing source', () => {
    expect(verifyFacts('', [fact(0), fact(1)]).supported).toEqual([])
    expect(verifyFacts(null as unknown as string, [fact(1)]).unsupported.map(f => f.reason)).toEqual(['not_found_in_source'])
  })

  it('returns empty lists for no facts', () => {
    expect(verifyFacts('Revenue was $1 billion.', [])).toEqual({ supported: [], unsupported: [] })
  })
})
