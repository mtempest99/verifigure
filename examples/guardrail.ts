// End to end: check the source, ask the model, verify every figure, keep only
// what the source supports. The model is a stand-in that returns a canned
// draft with a scale slip and an invented figure; swap in your own call.
//
//   npx tsx examples/guardrail.ts

import { assessSourceUsability, collectFacts, verifyFacts, type FactKind } from 'verifigure'

const FIGURES = {
  'quarter.revenue': 'monetary',
  'quarter.subscriptionRevenue': 'monetary',
  'quarter.operatingIncome': 'monetary',
  'quarter.dilutedEps': 'per_share',
  'quarter.revenueGrowthPercent': 'percent',
  'fiscalYear.revenue': 'monetary',
  'fiscalYear.operatingCashFlow': 'monetary',
  'fiscalYear.netIncome': 'monetary',
  'guidance.revenueLow': 'monetary',
  'guidance.revenueHigh': 'monetary',
} satisfies Record<string, FactKind>

export let modelCalls = 0

async function extractWithModel(_text: string): Promise<unknown> {
  modelCalls++
  return {
    quarter: {
      revenue: 612_400_000,
      subscriptionRevenue: 548_900_000,
      operatingIncome: 73.5, // scale slip: should be 73_500_000
      dilutedEps: 0.38,
      revenueGrowthPercent: 18,
    },
    fiscalYear: {
      revenue: 2_310_000_000,
      operatingCashFlow: 402_700_000,
      netIncome: 251_000_000, // not in the release
    },
    guidance: { revenueLow: 2_620_000_000, revenueHigh: 2_660_000_000 },
  }
}

export type Outcome =
  | { ok: false; reason: string }
  | { ok: true; figures: Record<string, number>; rejected: Array<{ id: string; value: number; reason: string }> }

export async function extractVerifiedFigures(text: string): Promise<Outcome> {
  const usability = assessSourceUsability(text)
  if (!usability.usable) return { ok: false, reason: usability.code }

  const draft = await extractWithModel(text)
  const { supported, unsupported } = verifyFacts(text, collectFacts(draft, FIGURES))

  return {
    ok: true,
    figures: Object.fromEntries(supported.map(f => [f.id, f.value])),
    rejected: unsupported.map(({ id, value, reason }) => ({ id, value, reason })),
  }
}

export const release = `Litware Software reports fourth-quarter and fiscal 2026 results

Fourth-quarter revenue was $612.4 million, up 18% year over year, and subscription revenue was $548.9 million.
GAAP operating income was $73.5 million and GAAP diluted earnings per share were $0.38.
Fiscal 2026 revenue was $2.31 billion. Operating cash flow for the year was $402.7 million.
For fiscal 2027, Litware expects revenue of $2.62 billion to $2.66 billion.`

export const challengePage = `Just a moment...
Checking if the site connection is secure
Enable JavaScript and cookies to continue`

export const fromRelease = await extractVerifiedFigures(release)
export const fromChallenge = await extractVerifiedFigures(challengePage)

for (const [name, outcome] of [['earnings release', fromRelease], ['challenge page', fromChallenge]] as const) {
  console.log(`${name}:`)
  if (!outcome.ok) {
    console.log(`  not evidence (${outcome.reason}); model not called`)
    continue
  }
  for (const [id, value] of Object.entries(outcome.figures)) console.log(`  kept      ${id} = ${value}`)
  for (const { id, value, reason } of outcome.rejected) console.log(`  REJECTED  ${id} = ${value} (${reason})`)
}
console.log(`model calls: ${modelCalls}`)
