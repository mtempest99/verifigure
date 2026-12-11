import { describe, expect, it } from 'vitest'
import { collectFacts, verifyFacts } from 'verifigure'

const draft = {
  quarter: {
    revenue: 1_482_600_000,
    dilutedEps: 1.32,
    grossMarginPercent: 53.2,
    restructuring: null,
    note: 'n/a',
  },
  segments: [
    { name: 'Industrial', revenue: 912_300_000 },
    { name: 'Logistics', revenue: 570_300_000 },
    { name: 'Services', revenue: null },
  ],
  margins: { gross: 53.2, operating: 18.6 },
}

describe('collectFacts', () => {
  it('collects numbers at plain paths, in the order given', () => {
    expect(collectFacts(draft, {
      'quarter.dilutedEps': 'per_share',
      'quarter.revenue': 'monetary',
      'quarter.grossMarginPercent': 'percent',
    })).toEqual([
      { id: 'quarter.dilutedEps', value: 1.32, kind: 'per_share' },
      { id: 'quarter.revenue', value: 1_482_600_000, kind: 'monetary' },
      { id: 'quarter.grossMarginPercent', value: 53.2, kind: 'percent' },
    ])
  })

  it('expands [*] over arrays and skips null elements', () => {
    expect(collectFacts(draft, { 'segments[*].revenue': 'monetary' })).toEqual([
      { id: 'segments[0].revenue', value: 912_300_000, kind: 'monetary' },
      { id: 'segments[1].revenue', value: 570_300_000, kind: 'monetary' },
    ])
  })

  it('supports a fixed index', () => {
    expect(collectFacts(draft, { 'segments[1].revenue': 'monetary' }).map(f => f.id)).toEqual(['segments[1].revenue'])
    expect(collectFacts(draft, { 'segments[9].revenue': 'monetary' })).toEqual([])
  })

  it('expands .* over an object\'s own keys', () => {
    expect(collectFacts(draft, { 'margins.*': 'percent' })).toEqual([
      { id: 'margins.gross', value: 53.2, kind: 'percent' },
      { id: 'margins.operating', value: 18.6, kind: 'percent' },
    ])
  })

  it('accepts a top-level wildcard and a top-level array', () => {
    expect(collectFacts({ a: 1, b: 'x', c: 3 }, { '*': 'monetary' }).map(f => f.id)).toEqual(['a', 'c'])
    expect(collectFacts([5, 6], { '[*]': 'monetary' }).map(f => f.id)).toEqual(['[0]', '[1]'])
  })

  it('skips missing paths, null, strings and objects', () => {
    expect(collectFacts(draft, {
      'quarter.restructuring': 'monetary',
      'quarter.note': 'monetary',
      'quarter.missing': 'monetary',
      'quarter': 'monetary',
      'nothing.here[0]': 'monetary',
    })).toEqual([])
    expect(collectFacts(null, { a: 'monetary' })).toEqual([])
    expect(collectFacts('text', { length: 'monetary' })).toEqual([])
  })

  it('does not walk inherited properties', () => {
    expect(collectFacts({}, { 'constructor.length': 'monetary' })).toEqual([])
  })

  it('collects NaN so that verifyFacts rejects it', () => {
    const facts = collectFacts({ revenue: Number.NaN }, { revenue: 'monetary' })
    expect(verifyFacts('Revenue was $1 billion.', facts).unsupported).toEqual([
      { id: 'revenue', value: Number.NaN, kind: 'monetary', reason: 'invalid_value' },
    ])
  })

  it.each(['', '.a', 'a.', 'a..b', 'a[x]', 'a[', 'a]', 'a[-1]'])('throws on the malformed path %j', path => {
    expect(() => collectFacts(draft, { [path]: 'monetary' })).toThrow(TypeError)
  })
})
