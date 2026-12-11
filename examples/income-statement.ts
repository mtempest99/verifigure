// Verifying a model's reading of an income statement whose cells are
// "(in millions, except per share data)", plus margins stated in the text.
//
//   npx tsx examples/income-statement.ts

import { collectFacts, verifyFacts } from 'verifigure'

export const statement = `Northwind Robotics, Inc.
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
| Diluted earnings per share |    1.32 |    0.86 |

Gross margin was 53.2% (Q3 2025: 51.2%) and operating margin was 18.6% (Q3 2025: 14.9%).`

// What a model returned for this document. Two figures are wrong:
// net income has transposed digits, and the operating margin was computed
// from the table instead of read from the text.
export const draft = {
  quarter: {
    revenue: 1_482_600_000,
    costOfRevenue: 693_900_000,
    grossProfit: 788_700_000,
    operatingIncome: 276_300_000,
    netIncome: 241_800_000,
    dilutedEps: 1.32,
  },
  margins: {
    gross: 53.2,
    operating: 18.636,
  },
}

export const facts = collectFacts(draft, {
  'quarter.revenue': 'monetary',
  'quarter.costOfRevenue': 'monetary',
  'quarter.grossProfit': 'monetary',
  'quarter.operatingIncome': 'monetary',
  'quarter.netIncome': 'monetary',
  'quarter.dilutedEps': 'per_share',
  'margins.*': 'percent',
})

export const result = verifyFacts(statement, facts)

console.log('Northwind Robotics: Q3 2026 income statement')
for (const fact of result.supported) {
  console.log(`  supported  ${fact.id.padEnd(24)} <- ${fact.match.text}`)
}
for (const fact of result.unsupported) {
  console.log(`  REJECTED   ${fact.id.padEnd(24)} ${fact.value} (${fact.reason})`)
}
