# verifigure cookbook

Worked finance and earnings examples, from pre-flight checks to the cases verifigure deliberately does not catch.

Every example on this page runs in the test suite. `npm test` turns each `ts` block into a Vitest test, and every `// =>` comment is asserted with `toEqual`. If an example here stops being true, the build fails.

All companies, documents and figures are fictional.

**Contents**

1. [Pre-flight: is the source usable?](#1-pre-flight-is-the-source-usable)
2. [Headline figures and scale](#2-headline-figures-and-scale)
3. [Per-share figures](#3-per-share-figures)
4. [Margins and percentages](#4-margins-and-percentages)
5. [Financial statement tables](#5-financial-statement-tables)
6. [Segment revenue](#6-segment-revenue)
7. [Guidance ranges](#7-guidance-ranges)
8. [Currency: a Canadian issuer reporting in C$](#8-currency-a-canadian-issuer-reporting-in-c)
9. [Periods: quarter vs nine-month year-to-date](#9-periods-quarter-vs-nine-month-year-to-date)
10. [End to end: an LLM extraction guardrail](#10-end-to-end-an-llm-extraction-guardrail)
11. [What verifigure does not catch](#11-what-verifigure-does-not-catch)
12. [Looking at the numbers yourself](#12-looking-at-the-numbers-yourself)

A note on values: verifigure compares the value you store, in base units. "$18.6 billion" is `18_600_000_000`, not `18.6`. That is what makes scale slips detectable.

---

## 1. Pre-flight: is the source usable?

Run `assessSourceUsability` on the text *before* you ask a model to extract anything. A model handed a bot-challenge page and asked for "third-quarter revenue" will often answer from memory, and that answer can look perfectly plausible.

The checks run in order, and the first failure is returned: `empty`, `challenge_page` (documents up to 4,000 characters only), `script_or_markup` (more than 60% of lines look like code or tags), `too_short` (under 200 non-whitespace characters) and `no_numeric_content`.

### 1.1 A Cloudflare challenge page

The fetch succeeded with HTTP 200, but the body is an interstitial, not the release.

```ts
import { assessSourceUsability } from 'verifigure'

const page = `Just a moment...
Checking if the site connection is secure
ir.northwind.example needs to review the security of your connection before proceeding.
Enable JavaScript and cookies to continue
Ray ID: 8c1f2a7e9b3d4c56`

assessSourceUsability(page) // => { usable: false, code: 'challenge_page', detail: 'Source document looks like a bot-challenge or access-denied interstitial' }
```

Other recognised interstitials include "Attention Required! | Cloudflare", captcha prompts, "Are you a robot?", "Access Denied … Reference #", Incapsula's "Request unsuccessful" and "Pardon Our Interruption". These phrases are only checked in documents up to 4,000 characters, so a long release that happens to mention a captcha is not rejected.

### 1.2 A script-only page

An investor-relations page rendered by JavaScript, fetched without a browser, often yields nothing but the app bootstrap.

```ts
import { assessSourceUsability } from 'verifigure'

const page = `window.__APP_STATE__ = {"route":"/investors/q3-2026","locale":"en-US"};
(function () { var s = document.createElement('script'); s.src = '/static/app.4f9c2b.js'; document.head.appendChild(s); })();
function track(e) { return window.dataLayer && window.dataLayer.push(e); }`

assessSourceUsability(page).code // => 'script_or_markup'
```

### 1.3 Raw HTML: convert it to text first

Run the check on the text you will give the model, not on raw HTML. HTML where most lines start with a tag is rejected as markup.

```ts
import { assessSourceUsability } from 'verifigure'

const html = `<html>
<head><title>Q3 2026 results</title></head>
<body>
<h1>Northwind Robotics reports third-quarter 2026 results</h1>
<p>Revenue was $1.48 billion, up 18% from $1.25 billion a year ago. Net income was $214.8 million, or $1.32 per diluted share.</p>
<p>Gross margin was 53.2% and operating margin was 18.6%. The company expects fourth-quarter revenue of $1.52 billion to $1.56 billion.</p>
</body>
</html>`

assessSourceUsability(html).code // => 'script_or_markup'

// A crude stand-in for a real HTML-to-text step:
const text = html.replace(/<[^>]+>/g, ' ')
assessSourceUsability(text).usable // => true
```

### 1.4 Too short, or no numbers

```ts
import { assessSourceUsability } from 'verifigure'

assessSourceUsability('Revenue was $4.2 billion.') // => { usable: false, code: 'too_short', detail: 'Source document has 22 non-whitespace characters (minimum 200)' }

const landingPage = 'Welcome to the Contoso Semiconductor investor relations site. Here you will find press releases, '
  + 'presentations, regulatory filings, governance documents, stock information and upcoming events. '
  + 'Sign up for email alerts to be notified when we publish new results or announce a conference call.'

assessSourceUsability(landingPage).code // => 'no_numeric_content'
```

---

## 2. Headline figures and scale

### 2.1 A headline revenue scale slip

The release says "$18.6 billion". A model can return the right digits at the wrong scale, or transpose them. Only the correct value is supported, because a number written with a scale word ("billion") supports the value at that scale only.

```ts
import { verifyFacts } from 'verifigure'

const release = `Contoso Semiconductor reports third-quarter fiscal 2026 results

Revenue was $18.6 billion, up 34% from $13.9 billion a year ago.
GAAP gross margin was 71.2%. Net income was $4.1 billion.
Diluted earnings per share were $0.84; basic earnings per share were 86 cents.`

const { supported, unsupported } = verifyFacts(release, [
  { id: 'correct', value: 18_600_000_000, kind: 'monetary' },
  { id: 'unscaled', value: 18.6, kind: 'monetary' },
  { id: 'millions', value: 18_600_000, kind: 'monetary' },
  { id: 'transposed', value: 81_600_000_000, kind: 'monetary' },
])

supported.map(f => f.id) // => ['correct']
supported[0]?.match.text // => '18.6 billion'
supported[0]?.match.scale // => 1e9
unsupported.map(f => `${f.id}: ${f.reason}`) // => ['unscaled: not_found_in_source', 'millions: not_found_in_source', 'transposed: not_found_in_source']
```

### 2.2 A fabricated figure

The model reports an operating income the release never states. It may be a figure from another quarter, another company, or nowhere.

```ts
import { verifyFacts } from 'verifigure'

const release = `Contoso Semiconductor reports third-quarter fiscal 2026 results

Revenue was $18.6 billion, up 34% from $13.9 billion a year ago.
GAAP gross margin was 71.2%. Net income was $4.1 billion.`

const result = verifyFacts(release, [
  { id: 'netIncome', value: 4_100_000_000, kind: 'monetary' },
  { id: 'operatingIncome', value: 6_300_000_000, kind: 'monetary' },
])

result.supported.map(f => f.id) // => ['netIncome']
result.unsupported // => [{ id: 'operatingIncome', value: 6_300_000_000, kind: 'monetary', reason: 'not_found_in_source' }]
```

### 2.3 Year-over-year growth

A stated growth rate is supported whether you store it as 34 or 0.34. A growth rate the model *computed* is not in the text, so it is rejected: verify what the document states and derive figures yourself.

```ts
import { verifyFacts } from 'verifigure'

const release = 'Contoso Semiconductor: third-quarter revenue was $18.6 billion, up 34% from $13.9 billion a year ago.'

const result = verifyFacts(release, [
  { id: 'revenueGrowth', value: 34, kind: 'percent' },
  { id: 'revenueGrowthFraction', value: 0.34, kind: 'percent' },
  { id: 'priorYearRevenue', value: 13_900_000_000, kind: 'monetary' },
  { id: 'computedGrowth', value: 33.81, kind: 'percent' }, // (18.6 / 13.9 - 1) x 100, computed by the model
])

result.supported.map(f => f.id) // => ['revenueGrowth', 'revenueGrowthFraction', 'priorYearRevenue']
result.unsupported.map(f => f.id) // => ['computedGrowth']
```

---

## 3. Per-share figures

`per_share` values match the written number at 1 ("$0.84") or 0.01 ("84 cents"). Signs and parentheses are ignored, so magnitudes are compared.

### 3.1 Diluted and basic EPS: "$0.84" and "86 cents"

```ts
import { verifyFacts } from 'verifigure'

const release = 'Diluted earnings per share were $0.84; basic earnings per share were 86 cents.'

const { supported, unsupported } = verifyFacts(release, [
  { id: 'dilutedEps', value: 0.84, kind: 'per_share' },
  { id: 'basicEps', value: 0.86, kind: 'per_share' },
  { id: 'dilutedEpsDigitsSwapped', value: 0.48, kind: 'per_share' },
])

supported.map(f => [f.id, f.match.text, f.match.scale]) // => [['dilutedEps', '0.84', 1], ['basicEps', '86', 0.01]]
unsupported.map(f => f.id) // => ['dilutedEpsDigitsSwapped']

// "84 cents" supports 0.84 exactly as "$0.84" does, at scale 0.01:
const eps = [{ id: 'dilutedEps', value: 0.84, kind: 'per_share' as const }]
verifyFacts('Diluted earnings per share were 84 cents.', eps).supported[0]?.match.scale // => 0.01
verifyFacts('Diluted earnings per share were $0.84.', eps).supported[0]?.match.scale // => 1
```

Because both scales are allowed, a 100x slip between dollars and cents is *not* caught. See [11.5](#115-per-share-dollars-and-cents-are-both-accepted).

### 3.2 A loss per share written "(0.12)"

```ts
import { verifyFacts } from 'verifigure'

const release = `Adventure Works Outdoor reported a net loss of $18.5 million, or $(0.12) per share,
compared with a net loss of $9.9 million, or $(0.07) per share, a year ago.`

const result = verifyFacts(release, [
  { id: 'lossPerShare', value: -0.12, kind: 'per_share' },
  { id: 'netLoss', value: -18_500_000, kind: 'monetary' },
  { id: 'priorLossPerShare', value: -0.07, kind: 'per_share' },
])

result.supported.map(f => f.match.text) // => ['0.12', '18.5 million', '0.07']
result.unsupported.length // => 0
```

---

## 4. Margins and percentages

`percent` values match the written number at 1 or 0.01, so a 53.2% margin can be stored as `53.2` or `0.532`. A margin you compute from the statement to more decimal places is not in the text and is rejected: there is no rounding tolerance.

```ts
import { verifyFacts } from 'verifigure'

const release = 'Northwind Robotics: gross margin was 53.2% (Q3 2025: 51.2%) and operating margin was 18.6% (Q3 2025: 14.9%).'

const result = verifyFacts(release, [
  { id: 'grossMargin', value: 53.2, kind: 'percent' },
  { id: 'grossMarginFraction', value: 0.532, kind: 'percent' },
  { id: 'operatingMargin', value: 18.6, kind: 'percent' },
  { id: 'operatingMarginFraction', value: 0.186, kind: 'percent' },
  { id: 'grossMarginComputed', value: 53.197, kind: 'percent' }, // 788.7 / 1,482.6 from the income statement
])

result.supported.map(f => f.id) // => ['grossMargin', 'grossMarginFraction', 'operatingMargin', 'operatingMarginFraction']
result.unsupported.map(f => f.id) // => ['grossMarginComputed']
```

---

## 5. Financial statement tables

Statement tables usually put the unit in a header, such as "(in millions, except per share data)", and leave the cells bare. A bare number can therefore match at any allowed scale: `1,482.6` supports `1_482_600_000`. (The cost of that is shown in [11.3](#113-bare-table-cells-match-at-any-scale).)

### 5.1 An income statement "(in millions, except per share data)"

`collectFacts` pulls the figures out of a model's JSON by path; each fact's `id` is its path.

```ts
import { collectFacts, verifyFacts } from 'verifigure'

const statement = `Northwind Robotics, Inc.
Condensed Consolidated Statements of Operations (unaudited)
(in millions, except per share data)

|                            | Q3 2026 | Q3 2025 |
|----------------------------|---------|---------|
| Revenue                    | 1,482.6 | 1,251.3 |
| Cost of revenue            |   693.9 |   610.4 |
| Gross profit               |   788.7 |   640.9 |
| Operating expenses         |   512.4 |   455.0 |
| Operating income           |   276.3 |   185.9 |
| Net income                 |   214.8 |   139.2 |
| Diluted earnings per share |    1.32 |    0.86 |`

// The model's draft. Net income has two digits transposed.
const draft = {
  revenue: 1_482_600_000,
  grossProfit: 788_700_000,
  operatingIncome: 276_300_000,
  netIncome: 241_800_000,
  dilutedEps: 1.32,
}

const facts = collectFacts(draft, {
  revenue: 'monetary',
  grossProfit: 'monetary',
  operatingIncome: 'monetary',
  netIncome: 'monetary',
  dilutedEps: 'per_share',
})

const { supported, unsupported } = verifyFacts(statement, facts)

supported.map(f => `${f.id} <- ${f.match.text}`) // => ['revenue <- 1,482.6', 'grossProfit <- 788.7', 'operatingIncome <- 276.3', 'dilutedEps <- 1.32']
unsupported.map(f => f.id) // => ['netIncome']
```

### 5.2 A net loss in parentheses, in thousands

Accounting parentheses mark negatives. verifigure compares magnitudes, so `(18,450)` supports `-18_450_000`. The `—` in the impairment row supports a zero.

```ts
import { verifyFacts } from 'verifigure'

const statement = `Adventure Works Outdoor, Inc.
Condensed Consolidated Statements of Operations (unaudited)
(in thousands, except per share amounts)

|                                       | Q2 2026  | Q2 2025  |
|---------------------------------------|----------|----------|
| Net sales                             | 312,480  | 298,115  |
| Gross profit                          | 118,742  | 116,265  |
| Impairment charges                    | —        | 2,310    |
| Operating loss                        | (14,906) | (6,240)  |
| Net loss                              | (18,450) | (9,870)  |
| Net loss per share, basic and diluted | (0.12)   | (0.07)   |`

const result = verifyFacts(statement, [
  { id: 'netSales', value: 312_480_000, kind: 'monetary' },
  { id: 'operatingLoss', value: -14_906_000, kind: 'monetary' },
  { id: 'netLoss', value: -18_450_000, kind: 'monetary' },
  { id: 'lossPerShare', value: -0.12, kind: 'per_share' },
  { id: 'impairmentCharges', value: 0, kind: 'monetary' },
])

result.unsupported // => []
result.supported.map(f => f.match.text) // => ['312,480', '14,906', '18,450', '0.12', '—']
```

### 5.3 Zero cells: "—", "–", "nil", "| - |" and 0

A zero is supported only by a written `0` or by a zero placeholder: a standalone em dash, en dash or "nil", or a plain hyphen that fills a whole table cell. A hyphen in prose is not a zero.

```ts
import { verifyFacts } from 'verifigure'

const zero = { id: 'charge', value: 0, kind: 'monetary' as const }
const matchOf = (text: string) => verifyFacts(text, [zero]).supported[0]?.match.text

matchOf('| Impairment charges | — | 2,310 |') // => '—'
matchOf('| Restructuring charges | – | 1,105 |') // => '–'
matchOf('| Exploration write-downs | nil | 4.2 |') // => 'nil'
matchOf('| Goodwill impairment | - | 37.0 |') // => '-'
matchOf('| Goodwill impairment | 0 | 37.0 |') // => '0'

// A prose hyphen is not a zero placeholder:
matchOf('Results for Q3 - in line with guidance at $412 million.') // => undefined

// "nil" must stand alone: followed by whitespace, "|", ")" or the end of a line.
matchOf('Exploration write-downs were nil.') // => undefined
matchOf('Exploration write-downs were nil for the quarter.') // => 'nil'
```

### 5.4 Cash-flow lines

When a release states a rounded headline and the table states the precise figure, both are written, so both are supported. A figure combined from the two is in neither.

```ts
import { verifyFacts } from 'verifigure'

const release = `Fabrikam Networks reports third-quarter 2026 results
Operating cash flow was $1.1 billion for the quarter.

Selected cash flow data (in millions)
| Net cash provided by operating activities | 1,104 | 962   |
| Purchases of property and equipment       | (312) | (287) |
| Free cash flow (non-GAAP)                 | 792   | 675   |`

const result = verifyFacts(release, [
  { id: 'operatingCashFlowRounded', value: 1_100_000_000, kind: 'monetary' },
  { id: 'operatingCashFlow', value: 1_104_000_000, kind: 'monetary' },
  { id: 'capitalExpenditures', value: -312_000_000, kind: 'monetary' },
  { id: 'freeCashFlow', value: 792_000_000, kind: 'monetary' },
  { id: 'freeCashFlowCombined', value: 788_000_000, kind: 'monetary' }, // 1,100 - 312: rounded headline minus table capex
])

result.supported.map(f => f.match.text) // => ['1.1 billion', '1,104', '312', '792']
result.unsupported.map(f => f.id) // => ['freeCashFlowCombined']
```

---

## 6. Segment revenue

`collectFacts` expands `[*]` over arrays, so every segment row is checked. Here the model slipped a scale on one segment.

```ts
import { collectFacts, verifyFacts } from 'verifigure'

const release = `Contoso Semiconductor third-quarter fiscal 2026 segment results
Data Center revenue was $11.2 billion, up 65% from a year ago.
Gaming revenue was $4.9 billion, up 9%.
Embedded revenue was $2.5 billion, down 4%.`

const draft = {
  segments: [
    { name: 'Data Center', revenue: 11_200_000_000, growthPercent: 65 },
    { name: 'Gaming', revenue: 4_900_000_000, growthPercent: 9 },
    { name: 'Embedded', revenue: 2_500_000_000_000, growthPercent: -4 }, // 1,000x too large
  ],
}

const facts = collectFacts(draft, {
  'segments[*].revenue': 'monetary',
  'segments[*].growthPercent': 'percent',
})

facts.length // => 6
verifyFacts(release, facts).unsupported.map(f => f.id) // => ['segments[2].revenue']
```

verifigure checks each figure on its own. It does not check that segments add up to the total; do that yourself after verification if you need it.

---

## 7. Guidance ranges

Each end of a range is written, so each is supported. The midpoint is not written, so it is rejected. Store the endpoints you verified and compute the midpoint from them.

```ts
import { verifyFacts } from 'verifigure'

const release = `Fabrikam Networks reports third-quarter 2026 results
Third-quarter revenue was $4.2 billion, up 11% year over year.
Outlook: for the fourth quarter of 2026, Fabrikam expects revenue of $4.5 billion to $4.7 billion,
representing growth of 15% to 21% from $3.9 billion in the fourth quarter of 2025,
and a non-GAAP operating margin of 24% to 26%.`

const result = verifyFacts(release, [
  { id: 'quarter.revenue', value: 4_200_000_000, kind: 'monetary' },
  { id: 'quarter.revenueGrowth', value: 11, kind: 'percent' },
  { id: 'guidance.revenueLow', value: 4_500_000_000, kind: 'monetary' },
  { id: 'guidance.revenueHigh', value: 4_700_000_000, kind: 'monetary' },
  { id: 'guidance.growthLow', value: 15, kind: 'percent' },
  { id: 'guidance.growthHigh', value: 21, kind: 'percent' },
  { id: 'guidance.operatingMarginLow', value: 0.24, kind: 'percent' },
  { id: 'guidance.operatingMarginHigh', value: 0.26, kind: 'percent' },
  { id: 'guidance.revenueMidpoint', value: 4_600_000_000, kind: 'monetary' },
])

result.supported.length // => 8
result.unsupported.map(f => f.id) // => ['guidance.revenueMidpoint']
```

---

## 8. Currency: a Canadian issuer reporting in C$

verifigure checks numbers, not currencies. A fact labelled USD is supported by a C$ figure with the same digits. Any extra fields on your facts (here `currency`) come back unchanged, so you can check them separately.

```ts
import { verifyFacts } from 'verifigure'

const release = `Woodgrove Minerals Ltd. reports third-quarter 2026 results
(All amounts are in Canadian dollars unless otherwise stated.)
Revenue was C$642.5 million and adjusted EBITDA was C$211.4 million.
Net earnings were C$88.0 million, or C$0.41 per share.`

const result = verifyFacts(release, [
  { id: 'revenue', value: 642_500_000, kind: 'monetary', currency: 'CAD' },
  { id: 'revenueMislabelled', value: 642_500_000, kind: 'monetary', currency: 'USD' },
  { id: 'netEarnings', value: 88_000_000, kind: 'monetary', currency: 'CAD' },
  { id: 'eps', value: 0.41, kind: 'per_share', currency: 'CAD' },
])

result.supported.map(f => `${f.id} (${f.currency})`) // => ['revenue (CAD)', 'revenueMislabelled (USD)', 'netEarnings (CAD)', 'eps (CAD)']
result.unsupported.length // => 0
```

---

## 9. Periods: quarter vs nine-month year-to-date

A 10-Q style table shows the quarter and the year to date side by side. Both columns are in the document, so membership passes whether the model puts each value in the right period or swaps them. Binding a value to its column (quarter, year-to-date, annual, trailing twelve months) is on the [roadmap](../README.md#roadmap).

```ts
import { verifyFacts } from 'verifigure'

const statement = `Northwind Robotics, Inc.
Condensed Consolidated Statements of Operations (unaudited)
(in millions, except per share data)

|                            | Three Months Ended | Nine Months Ended  |
|                            | September 30, 2026 | September 30, 2026 |
|----------------------------|--------------------|--------------------|
| Revenue                    | 1,482.6            | 4,108.9            |
| Operating income           |   276.3            |   702.4            |
| Net income                 |   214.8            |   562.3            |
| Diluted earnings per share |    1.32            |    3.46            |`

const correct = verifyFacts(statement, [
  { id: 'quarter.revenue', value: 1_482_600_000, kind: 'monetary' },
  { id: 'ytd.revenue', value: 4_108_900_000, kind: 'monetary' },
])
const swapped = verifyFacts(statement, [
  { id: 'quarter.revenue', value: 4_108_900_000, kind: 'monetary' },
  { id: 'ytd.revenue', value: 1_482_600_000, kind: 'monetary' },
])

correct.unsupported.length // => 0
swapped.unsupported.length // => 0
```

---

## 10. End to end: an LLM extraction guardrail

The full pattern: check the source, ask the model, verify every figure against the exact text the model saw, and keep only what the source supports. The model call is a stand-in that returns a canned draft with two typical errors: a scale slip and an invented figure.

```ts
import { assessSourceUsability, collectFacts, verifyFacts, type FactKind } from 'verifigure'

// Where each figure lives in the model's JSON, and what kind of value it is.
const FIGURES = {
  'quarter.revenue': 'monetary',
  'quarter.subscriptionRevenue': 'monetary',
  'quarter.operatingIncome': 'monetary',
  'quarter.dilutedEps': 'per_share',
  'fiscalYear.revenue': 'monetary',
  'fiscalYear.operatingCashFlow': 'monetary',
  'fiscalYear.netIncome': 'monetary',
  'guidance.revenueLow': 'monetary',
  'guidance.revenueHigh': 'monetary',
} satisfies Record<string, FactKind>

// Stand-in for your LLM call. Operating income came back as 73.5 instead of
// 73_500_000, and net income is not in the release at all.
let modelCalls = 0
async function extractWithModel(_text: string): Promise<unknown> {
  modelCalls++
  return {
    quarter: { revenue: 612_400_000, subscriptionRevenue: 548_900_000, operatingIncome: 73.5, dilutedEps: 0.38 },
    fiscalYear: { revenue: 2_310_000_000, operatingCashFlow: 402_700_000, netIncome: 251_000_000 },
    guidance: { revenueLow: 2_620_000_000, revenueHigh: 2_660_000_000 },
  }
}

async function extractVerifiedFigures(text: string) {
  // 1. Pre-flight: never ask the model to read a page that is not evidence.
  const usability = assessSourceUsability(text)
  if (!usability.usable) return { ok: false, reason: usability.code }

  // 2. Ask the model.
  const draft = await extractWithModel(text)

  // 3. Verify every figure against the exact text the model saw.
  const { supported, unsupported } = verifyFacts(text, collectFacts(draft, FIGURES))

  // 4. Keep only what the source supports. Log or queue the rest for review.
  return {
    ok: true,
    figures: Object.fromEntries(supported.map(f => [f.id, f.value])),
    rejected: unsupported.map(f => f.id),
  }
}

const release = `Litware Software reports fourth-quarter and fiscal 2026 results

Fourth-quarter revenue was $612.4 million, up 18% year over year, and subscription revenue was $548.9 million.
GAAP operating income was $73.5 million and GAAP diluted earnings per share were $0.38.
Fiscal 2026 revenue was $2.31 billion. Operating cash flow for the year was $402.7 million.
For fiscal 2027, Litware expects revenue of $2.62 billion to $2.66 billion.`

const result = await extractVerifiedFigures(release)
result.rejected // => ['quarter.operatingIncome', 'fiscalYear.netIncome']
result.figures // => { 'quarter.revenue': 612_400_000, 'quarter.subscriptionRevenue': 548_900_000, 'quarter.dilutedEps': 0.38, 'fiscalYear.revenue': 2_310_000_000, 'fiscalYear.operatingCashFlow': 402_700_000, 'guidance.revenueLow': 2_620_000_000, 'guidance.revenueHigh': 2_660_000_000 }

// A challenge page never reaches the model:
await extractVerifiedFigures('Just a moment...\nChecking if the site connection is secure') // => { ok: false, reason: 'challenge_page' }
modelCalls // => 1
```

Verify against the *exact* text the model received. If you trim, chunk or clean the document before prompting, verify against that version, not the original fetch.

---

## 11. What verifigure does not catch

verifigure answers one question: does this number appear in the source, at a scale its kind allows? Passing proves presence, not meaning. These are the known gaps, each shown as it behaves today.

### 11.1 Rounding

There is no rounding tolerance. A release that says "$18.6 billion" does not support the precise `18_642_000_000` from the financial statements. Verify against the document where the precise figure appears, or store what the release states.

```ts
import { verifyFacts } from 'verifigure'

const release = 'Contoso Semiconductor reported revenue of $18.6 billion for the third quarter.'

verifyFacts(release, [{ id: 'revenue', value: 18_642_000_000, kind: 'monetary' }]).unsupported.length // => 1
```

### 11.2 A number from the wrong row

Membership is document-wide. If the model puts net income's value in the operating income field, the number is still in the document, so it passes. The match context shows where it was found, which helps a reviewer.

```ts
import { verifyFacts } from 'verifigure'

const statement = `(in millions)
| Operating income           |   276.3 |   185.9 |
| Net income                 |   214.8 |   139.2 |`

const result = verifyFacts(statement, [{ id: 'operatingIncome', value: 214_800_000, kind: 'monetary' }])

result.supported.length // => 1
result.supported[0]?.match.context.includes('Net income') // => true
```

### 11.3 Bare table cells match at any scale

verifigure does not read "(in millions)" headers. A bare cell may match at any monetary scale, so a thousands-for-millions slip against a table figure passes. Only a scale word next to the number pins the scale.

```ts
import { verifyFacts } from 'verifigure'

const slip = { id: 'operatingExpenses', value: 512_400, kind: 'monetary' as const } // should be 512_400_000

verifyFacts('(in millions)\n| Operating expenses | 512.4 | 455.0 |', [slip]).supported[0]?.match.scale // => 1000
verifyFacts('Operating expenses were $512.4 million.', [slip]).unsupported.length // => 1
```

### 11.4 Short bare numbers are weak evidence

Digits inside words count as numbers, so "Q3" contains a bare 3, which supports any monetary value of 3 at any scale. An invented "$3 billion buyback" passes against a document that mentions Q3. The fewer significant digits a value has, the weaker its support.

```ts
import { verifyFacts } from 'verifigure'

const release = 'Northwind Robotics Q3 2026 results: revenue was $1.48 billion and net income was $214.8 million.'

const result = verifyFacts(release, [{ id: 'buybackAuthorization', value: 3_000_000_000, kind: 'monetary' }])

result.supported[0]?.match.text // => '3'
result.supported[0]?.match.context // => 'Northwind Robotics Q3 2026 results: revenue was $1.48 billion'
```

### 11.5 Per-share: dollars and cents are both accepted

`per_share` allows scales 1 and 0.01 so that "$0.84" and "84 cents" both work. The price is that a 100x slip between dollars and cents passes, in either direction. The unit word "cents" is not checked. The same applies to `percent` (53.2 and 0.532 are both accepted by design).

```ts
import { verifyFacts } from 'verifigure'

const release = 'Basic earnings per share were 86 cents; diluted earnings per share were $0.84.'

const result = verifyFacts(release, [
  { id: 'basicEps', value: 86, kind: 'per_share' }, // stored in cents by mistake
  { id: 'dilutedEps', value: 0.0084, kind: 'per_share' }, // 100x too small
])

result.unsupported.length // => 0
```

### 11.6 The sign is not checked

Magnitudes are compared, so a net loss stored as a positive number passes.

```ts
import { verifyFacts } from 'verifigure'

const statement = '(in thousands)\n| Net loss | (18,450) | (9,870) |'

verifyFacts(statement, [{ id: 'netLoss', value: 18_450_000, kind: 'monetary' }]).unsupported.length // => 0
```

### 11.7 A stylistic em dash supports any zero

Zero placeholders are recognised anywhere in the document, so an em dash used as punctuation supports a zero for any fact.

```ts
import { verifyFacts } from 'verifigure'

const release = 'Revenue rose 12% — a record — to $2.1 billion.'

verifyFacts(release, [{ id: 'impairment', value: 0, kind: 'monetary' }]).supported[0]?.match.text // => '—'
```

### 11.8 Comma decimals are not understood

Only English number formatting is supported. A comma that is not followed by exactly three digits ends the number, so "€4,2 billion" reads as 4 and "2 billion". The intended 4.2 billion is rejected, and an unrelated 2 billion would pass.

```ts
import { verifyFacts } from 'verifigure'

const result = verifyFacts('Revenue for the quarter reached €4,2 billion.', [
  { id: 'revenue', value: 4_200_000_000, kind: 'monetary' },
  { id: 'misread', value: 2_000_000_000, kind: 'monetary' },
])

result.unsupported.map(f => f.id) // => ['revenue']
result.supported[0]?.match.text // => '2 billion'
```

Currency ([section 8](#8-currency-a-canadian-issuer-reporting-in-c)) and period ([section 9](#9-periods-quarter-vs-nine-month-year-to-date)) are not checked either.

---

## 12. Looking at the numbers yourself

`extractNumbers` returns every number verifigure sees, with its scale word and offsets. `supportsValue` applies the matching rules to one written number.

```ts
import { extractNumbers, supportsValue } from 'verifigure'

extractNumbers('Revenue was $18.6 billion; EPS was $(0.12).').map(n => [n.text, n.value, n.declaredScale]) // => [['18.6 billion', 18.6, 1e9], ['0.12', 0.12, null]]
extractNumbers('| Revenue | 18,642 | 4,2 |').map(n => n.value) // => [18642, 4, 2]
extractNumbers('FY2026 Q3 results, filed on Form 10-Q').map(n => n.value) // => [2026, 3, 10]
extractNumbers('4.2bn, 125M, $500k and 1.2 tn').map(n => n.declaredScale) // => [1e9, 1e6, 1e3, 1e12]

supportsValue(18_600_000_000, { value: 18.6, declaredScale: 1e9 }, 'monetary') // => true
supportsValue(18.6, { value: 18.6, declaredScale: 1e9 }, 'monetary') // => false
supportsValue(1_482_600_000, { value: 1482.6, declaredScale: null }, 'monetary') // => true
```
