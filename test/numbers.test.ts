import { describe, expect, it } from 'vitest'
import { extractNumbers, scaleOfWord } from 'verifigure'

const values = (text: string) => extractNumbers(text).map(n => n.value)
const scales = (text: string) => extractNumbers(text).map(n => n.declaredScale)

describe('extractNumbers: English thousands grouping', () => {
  it.each([
    ['18,642', [18642]],
    ['1,234.5', [1234.5]],
    ['12,345,678', [12345678]],
    ['1,234,567,890,123', [1234567890123]],
    ['$1,482.6 and 693.9', [1482.6, 693.9]],
  ])('%s', (text, expected) => {
    expect(values(text)).toEqual(expected)
  })
})

describe('extractNumbers: comma decimals and malformed grouping never merge', () => {
  it.each([
    ['4,2', [4, 2]],
    ['€4,2 billion', [4, 2]],
    ['1,23', [1, 23]],
    ['1,2345', [1, 2345]],
    ['12,34,567', [12, 34567]], // Indian lakh grouping is not understood
    ['3,14159', [3, 14159]],
  ])('%s', (text, expected) => {
    expect(values(text)).toEqual(expected)
  })

  it('"€4,2 billion" attaches the scale word to the 2, not to a 4.2', () => {
    expect(extractNumbers('€4,2 billion').map(n => [n.text, n.declaredScale])).toEqual([
      ['4', null],
      ['2 billion', 1e9],
    ])
  })

  it('a space-grouped number ("1 234 567") reads as separate numbers', () => {
    expect(values('1 234 567')).toEqual([1, 234, 567])
  })
})

describe('extractNumbers: adjacent scale words', () => {
  it.each([
    ['1.2 trillion', 1e12],
    ['3 trillions', 1e12],
    ['1.2tn', 1e12],
    ['1.2 T', 1e12],
    ['18.6 billion', 1e9],
    ['2 billions', 1e9],
    ['4.2bn', 1e9],
    ['4.2 BN', 1e9],
    ['1.2B', 1e9],
    ['1.2b', 1e9],
    ['125 million', 1e6],
    ['3 millions', 1e6],
    ['125mn', 1e6],
    ['125mm', 1e6],
    ['125M', 1e6],
    ['125 m', 1e6],
    ['500 thousand', 1e3],
    ['2 thousands', 1e3],
    ['$500k', 1e3],
    ['500K', 1e3],
  ])('%s', (text, scale) => {
    expect(scales(text)).toEqual([scale])
  })

  it('records the scale word as written and includes it in text/end', () => {
    expect(extractNumbers('Revenue was $18.6 billion.')).toEqual([
      { value: 18.6, text: '18.6 billion', scaleWord: 'billion', declaredScale: 1e9, start: 13, end: 25 },
    ])
  })

  it('accepts one whitespace character (including a no-break space) but not two', () => {
    expect(scales('18.6 billion')).toEqual([1e9])
    expect(scales('18.6  billion')).toEqual([null])
  })

  it.each([
    '3 months',
    '10 times',
    '125 MW',
    '5 basis points',
    '12 to 14',
    '100 Mbps',
    '4 buyers',
    '2 kilns',
    '7 terminals',
  ])('"%s" has no scale word', text => {
    expect(scales(text)[0]).toBeNull()
  })

  it('scaleOfWord maps each family', () => {
    expect(['trillion', 'tn', 't', 'T'].map(scaleOfWord)).toEqual([1e12, 1e12, 1e12, 1e12])
    expect(['billion', 'bn', 'b', 'B'].map(scaleOfWord)).toEqual([1e9, 1e9, 1e9, 1e9])
    expect(['million', 'mn', 'mm', 'M'].map(scaleOfWord)).toEqual([1e6, 1e6, 1e6, 1e6])
    expect(['thousand', 'k', 'K'].map(scaleOfWord)).toEqual([1e3, 1e3, 1e3])
  })
})

describe('extractNumbers: years, dates and identifiers', () => {
  it.each([
    ['September 30, 2026', [30, 2026]],
    ['Sep 30,2026', [30, 2026]],
    ['2026-09-30', [2026, 9, 30]],
    ['09/30/2026', [9, 30, 2026]],
    ['FY2026', [2026]],
    ['Q3 2026', [3, 2026]],
    ['Form 10-Q', [10]],
    ['H1', [1]],
  ])('%s', (text, expected) => {
    expect(values(text)).toEqual(expected)
  })
})

describe('extractNumbers: signs, parentheses and symbols are not part of the number', () => {
  it.each([
    ['(0.12)', [0.12]],
    ['$(0.12)', [0.12]],
    ['-5', [5]],
    ['−3.2%', [3.2]],
    ['(18,450)', [18450]],
    ['C$642.5 million', [642.5]],
  ])('%s', (text, expected) => {
    expect(values(text)).toEqual(expected)
  })
})

describe('extractNumbers: very large and very small numbers', () => {
  it('keeps very small decimals', () => {
    expect(values('$0.001 per share and a 0.0001 rate')).toEqual([0.001, 0.0001])
  })

  it('keeps large grouped numbers', () => {
    expect(values('123,456,789,012,345')).toEqual([123456789012345])
  })

  it('skips a numeral too long to be a finite number', () => {
    expect(extractNumbers(`1${'0'.repeat(400)}`)).toEqual([])
  })

  it('returns an empty list for text without digits', () => {
    expect(extractNumbers('no figures here')).toEqual([])
  })
})
