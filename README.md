# verifigure

**Check that the figures an LLM extracted from a financial document actually appear in that document.**

TypeScript, zero dependencies, deterministic, and aware of how finance writes numbers: "$18.6 billion", "4.2bn", table cells "(in millions)", "86 cents", "(0.12)", "—".

```bash
npm install verifigure
```

## The problem

Ask a model to pull revenue, EPS and margins out of an earnings release and most of what comes back is right. The rest looks just as right:

- **Scale slips.** The release says "$18.6 billion"; the model returns `18.6`, or `18_600_000`.
- **Transposed or invented figures.** `81_600_000_000` instead of `18_600_000_000`, or an operating income the release never states.
- **No source at all.** The fetch returned a bot-challenge page, and the model answered from memory.

verifigure is a deterministic guardrail for that pipeline. Before you call the model, `assessSourceUsability` tells you whether the text is evidence at all. After the model answers, `verifyFacts` checks every figure: it must literally appear in the source text, at a unit scale its kind allows, or it is flagged as unsupported.

## Quick start

```ts
import { assessSourceUsability, verifyFacts } from 'verifigure'

const release = `Contoso Semiconductor reports third-quarter fiscal 2026 results

Revenue was $18.6 billion, up 34% from $13.9 billion a year ago.
GAAP gross margin was 71.2%. Net income was $4.1 billion.
Diluted earnings per share were $0.84; basic earnings per share were 86 cents.
Data Center revenue was $11.2 billion and Gaming revenue was $4.9 billion.`

// 1. Before calling the model: is this text evidence at all?
assessSourceUsability(release).usable // => true

// 2. After calling the model: is every figure it returned in the source?
const { supported, unsupported } = verifyFacts(release, [
  { id: 'revenue', value: 18_600_000_000, kind: 'monetary' },
  { id: 'netIncome', value: 4_100_000, kind: 'monetary' }, // scale slip: millions, not billions
  { id: 'grossMargin', value: 0.712, kind: 'percent' },
  { id: 'dilutedEps', value: 0.84, kind: 'per_share' },
  { id: 'operatingIncome', value: 5_200_000_000, kind: 'monetary' }, // not in the release at all
])

supported.map(f => `${f.id} <- "${f.match.text}"`) // => ['revenue <- "18.6 billion"', 'grossMargin <- "71.2"', 'dilutedEps <- "0.84"']
unsupported.map(f => `${f.id}: ${f.reason}`) // => ['netIncome: not_found_in_source', 'operatingIncome: not_found_in_source']
```

Values are compared in base units: "$18.6 billion" is `18_600_000_000`. That is what makes a scale slip detectable.

## Examples

Every `ts` example in this README and in the [cookbook](docs/examples.md) runs in the test suite, and every `// =>` result is asserted. All companies and figures are fictional.

### The headline number, at the wrong scale

A number written with a scale word supports the value at that scale only.

```ts
import { verifyFacts } from 'verifigure'

const release = 'Contoso Semiconductor: third-quarter revenue was $18.6 billion, up 34% from $13.9 billion a year ago.'

const result = verifyFacts(release, [
  { id: 'correct', value: 18_600_000_000, kind: 'monetary' },
  { id: 'unscaled', value: 18.6, kind: 'monetary' },
  { id: 'millions', value: 18_600_000, kind: 'monetary' },
  { id: 'transposed', value: 81_600_000_000, kind: 'monetary' },
])

result.supported.map(f => f.id) // => ['correct']
result.unsupported.map(f => f.id) // => ['unscaled', 'millions', 'transposed']
```

### Per-share figures: cents and accounting parentheses

`per_share` values match "$0.84" or "84 cents". Magnitudes are compared, so "$(0.12)" supports a loss per share of `-0.12`.

```ts
import { verifyFacts } from 'verifigure'

const release = `Basic earnings per share were 86 cents.
Adventure Works Outdoor reported a net loss of $18.5 million, or $(0.12) per share.`

const result = verifyFacts(release, [
  { id: 'basicEps', value: 0.86, kind: 'per_share' },
  { id: 'lossPerShare', value: -0.12, kind: 'per_share' },
])

result.supported.map(f => [f.id, f.match.text, f.match.scale]) // => [['basicEps', '86', 0.01], ['lossPerShare', '0.12', 1]]
```

### A statement table "(in millions, except per share data)"

Table cells are bare numbers whose unit lives in a header, so a bare number may match at any scale.

```ts
import { verifyFacts } from 'verifigure'

const statement = `Northwind Robotics, Inc. (in millions, except per share data)
|                            | Q3 2026 | Q3 2025 |
| Revenue                    | 1,482.6 | 1,251.3 |
| Net income                 |   214.8 |   139.2 |
| Diluted earnings per share |    1.32 |    0.86 |
| Impairment charges         |       — |    23.4 |`

const result = verifyFacts(statement, [
  { id: 'revenue', value: 1_482_600_000, kind: 'monetary' },
  { id: 'netIncome', value: 241_800_000, kind: 'monetary' }, // digits transposed
  { id: 'dilutedEps', value: 1.32, kind: 'per_share' },
  { id: 'impairmentCharges', value: 0, kind: 'monetary' },
])

result.supported.map(f => `${f.id} <- ${f.match.text}`) // => ['revenue <- 1,482.6', 'dilutedEps <- 1.32', 'impairmentCharges <- —']
result.unsupported.map(f => f.id) // => ['netIncome']
```

### A guardrail around your extraction

Check the source, ask the model, verify, keep what is supported. `collectFacts` pulls figures out of the model's JSON by path.

```ts
import { assessSourceUsability, collectFacts, verifyFacts } from 'verifigure'

const release = `Litware Software reports fourth-quarter and fiscal 2026 results
Fourth-quarter revenue was $612.4 million, up 18% year over year, and subscription revenue was $548.9 million.
GAAP operating income was $73.5 million and GAAP diluted earnings per share were $0.38.
For fiscal 2027, Litware expects revenue of $2.62 billion to $2.66 billion.`

if (!assessSourceUsability(release).usable) throw new Error('not evidence: do not call the model')

// Your model's JSON. Operating income slipped a scale.
const draft = { revenue: 612_400_000, operatingIncome: 73.5, dilutedEps: 0.38, guidance: { low: 2_620_000_000, high: 2_660_000_000 } }

const facts = collectFacts(draft, {
  revenue: 'monetary',
  operatingIncome: 'monetary',
  dilutedEps: 'per_share',
  'guidance.*': 'monetary',
})
const { supported, unsupported } = verifyFacts(release, facts)

Object.fromEntries(supported.map(f => [f.id, f.value])) // => { revenue: 612_400_000, dilutedEps: 0.38, 'guidance.low': 2_620_000_000, 'guidance.high': 2_660_000_000 }
unsupported.map(f => f.id) // => ['operatingIncome']
```

The [cookbook](docs/examples.md) has the full set: challenge and script-only pages, gross and operating margins, net losses in parentheses, zero cells, cash-flow lines, segment revenue, guidance ranges, year-over-year growth, a Canadian issuer reporting in C$, quarter vs year-to-date tables, a complete end-to-end guardrail, and every failure mode below shown as it behaves today. Runnable scripts are in [`examples/`](examples/).

## API

```ts no-test
function assessSourceUsability(text: string | null | undefined): SourceUsability
function verifyFacts<F extends Fact>(sourceText: string, facts: readonly F[]): VerificationResult<F>
function collectFacts(source: unknown, paths: Readonly<Record<string, FactKind>>): Fact[]
function extractNumbers(text: string): ExtractedNumber[]
function supportsValue(value: number, written: { value: number; declaredScale: number | null }, kind: FactKind): boolean
function scaleOfWord(word: string): number

type FactKind = 'monetary' | 'per_share' | 'percent'
interface Fact { id: string; value: number; kind: FactKind }

type SourceUsability =
  | { usable: true; code: null; detail: null }
  | { usable: false; code: 'empty' | 'too_short' | 'no_numeric_content' | 'challenge_page' | 'script_or_markup'; detail: string }

interface VerificationResult<F extends Fact> {
  supported: Array<F & { match: SourceMatch }>
  unsupported: Array<F & { reason: 'not_found_in_source' | 'invalid_value' | 'unknown_kind' }>
}
interface SourceMatch { text: string; start: number; end: number; scale: number; context: string }

interface ExtractedNumber {
  value: number; text: string; scaleWord: string | null; declaredScale: number | null; start: number; end: number
}

const MIN_SOURCE_CHARS = 200
const CHALLENGE_SCAN_MAX_CHARS = 4000
```

**`assessSourceUsability(text)`** decides whether fetched text can serve as evidence. It rejects, in this order: empty text; bot-challenge and interstitial pages (Cloudflare "Just a moment...", captcha, Incapsula, "Pardon Our Interruption" and others, checked only in documents up to 4,000 characters); text where more than 60% of lines look like script or markup; fewer than 200 non-whitespace characters; and text with no digits. Pass the text you will give the model, after HTML-to-text conversion.

**`verifyFacts(sourceText, facts)`** splits facts into `supported` (with the first matching source text in document order, its offsets, the scale applied and 40 characters of context either side) and `unsupported` (with a reason). Both lists keep the input order and any extra fields you put on a fact.

**`collectFacts(object, paths)`** turns a nested object, such as a model's JSON, into facts. Paths are dot-separated with optional array steps: `quarter.revenue`, `segments[0].revenue`, `segments[*].revenue`, `margins.*`. Each fact's `id` is its concrete path. Only `number` values are collected; `null`, missing paths and strings are skipped.

**`extractNumbers(text)`** returns every number as written, and **`supportsValue`** applies the matching rules to one of them.

### Matching rules

| `kind` | Written number × | Source → value |
|---|---|---|
| `monetary` | 1, 1e3, 1e6, 1e9, 1e12 | "$18.6 billion" → `18_600_000_000`; table cell "1,482.6" → `1_482_600_000` |
| `per_share` | 1, 0.01 | "$0.84" → `0.84`; "84 cents" → `0.84` |
| `percent` | 1, 0.01 | "53.2%" → `53.2` or `0.532` |

- **Scale words pin monetary values.** A number followed by trillion/tn/t, billion/bn/b, million/mn/mm/m or thousand/k supports the value at that scale only. A bare number may match at any scale, which covers tables headed "(in millions)".
- **Magnitudes are compared.** "(0.12)" supports `-0.12`.
- **Exact, no rounding.** Values must be equal within a relative 1e-9, which absorbs floating-point noise and nothing else.
- **Zero** is supported only by a written `0` or a zero placeholder: a standalone em dash, en dash or "nil", or a hyphen filling a whole table cell ("| - |").
- **English number formatting.** Thousands grouping "18,642" and "1,234.5" is understood. A comma not followed by exactly three digits ends the number, so "4,2" never becomes 4.2.
- **Fail-closed.** NaN, Infinity, non-numbers and unknown kinds are unsupported (`invalid_value`, `unknown_kind`).

## Design principles

- **Deterministic.** The same text and facts always give the same result. No network, no clock, no randomness.
- **No LLM in the loop.** Checking a model's output with another model moves the problem rather than solving it. verifigure is string matching and arithmetic you can read in an afternoon.
- **Fail-closed.** Anything that cannot be shown to be present is unsupported. A source that is not evidence should stop the pipeline before the model is called.
- **Necessary, not sufficient.** Passing proves a number is present in the source. It does not prove the number means what the model says it means. See the limitations.
- **Zero dependencies.** Plain ES2022, so it runs in Node.js, Deno, Bun, Cloudflare Workers and browsers. CI tests Node.js 22 and 24.

## Limitations

verifigure checks document-wide membership. Each item below is demonstrated in [cookbook section 11](docs/examples.md#11-what-verifigure-does-not-catch).

- **No row, label or period binding.** A number from the wrong row, or the year-to-date column reported as the quarter, passes.
- **Currency is not checked.** A fact labelled USD is supported by "C$642.5 million".
- **Sign is not checked.** Magnitudes are compared, so a loss stored as a positive number passes.
- **No rounding tolerance.** "$18.6 billion" does not support `18_642_000_000`. Derived values (midpoints, computed margins and growth rates) are rejected because they are not written.
- **Bare table cells match at any scale,** so a thousands-for-millions slip against a table figure passes. Only a scale word pins the scale.
- **Units are not read for per-share and percent values.** "86 cents" supports both `0.86` and `86`.
- **Short numbers are weak evidence.** Digits inside words count, so "Q3" supports an invented `3_000_000_000`.
- **Zero placeholders are document-wide.** An em dash used as punctuation supports any zero.
- **English number formatting only.** Comma decimals ("4,2"), space or apostrophe grouping and lakh/crore grouping are not understood.

## Roadmap

- **v0.2: period binding.** Tell quarter, year-to-date, annual and trailing-twelve-month columns apart, so a nine-month figure cannot support a quarterly claim.
- **Row and label binding.** Tie each value to the row label it sits on.
- **Currency checks.** Match the currency symbol or code next to the number (C$, US$, €, GBP).
- **Opt-in rounding tolerance.** Let "$18.6 billion" support values that round to it, reported as approximate.
- **Sign checks.** Read parentheses, minus signs and words like "loss".
- **Unit words** for per-share and percent values ("cents", "%", "basis points").
- **Locale number formats.** Comma decimals, space and apostrophe grouping, lakh and crore.

## Development

```bash
npm install
npm test           # unit tests and every documentation example
npm run typecheck  # strict TypeScript, including the documentation examples
npm run build      # dist/ with .d.ts
npm run examples   # run the scripts in examples/
```

`scripts/doctest.mjs` turns each `ts` block in this README and in `docs/` into a Vitest test: a line `expression // => expected` becomes `expect(expression).toEqual(expected)`, and a block without one fails the build. Mark a block `ts no-test` only for type signatures.

## Origin

Extracted from a private personal-finance platform.

## License

[MIT](LICENSE)
