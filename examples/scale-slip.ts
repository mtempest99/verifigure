// A headline revenue figure, extracted four ways. Only the correctly scaled
// value is supported by "$18.6 billion".
//
//   npx tsx examples/scale-slip.ts

import { verifyFacts } from 'verifigure'

export const release = `Contoso Semiconductor reports third-quarter fiscal 2026 results

Revenue was $18.6 billion, up 34% from $13.9 billion a year ago.
GAAP gross margin was 71.2%. Net income was $4.1 billion.
Diluted earnings per share were $0.84; basic earnings per share were 86 cents.`

export const result = verifyFacts(release, [
  { id: 'correct', value: 18_600_000_000, kind: 'monetary' },
  { id: 'unscaled', value: 18.6, kind: 'monetary' },
  { id: 'millions', value: 18_600_000, kind: 'monetary' },
  { id: 'transposed', value: 81_600_000_000, kind: 'monetary' },
])

const amount = (value: number) => value.toLocaleString('en-US')

console.log('Contoso Semiconductor: third-quarter revenue')
for (const fact of result.supported) {
  console.log(`  supported    ${fact.id.padEnd(11)} ${amount(fact.value).padStart(14)}  <- "${fact.match.text}" (x ${fact.match.scale.toExponential()})`)
}
for (const fact of result.unsupported) {
  console.log(`  REJECTED     ${fact.id.padEnd(11)} ${amount(fact.value).padStart(14)}  ${fact.reason}`)
}
