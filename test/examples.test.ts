// Runs each script in examples/ and asserts both its results and what it prints.
import { afterEach, describe, expect, it, vi } from 'vitest'

async function run<T>(load: () => Promise<T>): Promise<{ module: T; output: string[] }> {
  const output: string[] = []
  const spy = vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => {
    output.push(args.join(' '))
  })
  try {
    return { module: await load(), output }
  } finally {
    spy.mockRestore()
  }
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('examples/', () => {
  it('scale-slip.ts: only the correctly scaled revenue is supported', async () => {
    const { module, output } = await run(() => import('../examples/scale-slip.js'))
    expect(module.result.supported.map(f => f.id)).toEqual(['correct'])
    expect(module.result.unsupported.map(f => f.id)).toEqual(['unscaled', 'millions', 'transposed'])
    expect(output).toEqual([
      'Contoso Semiconductor: third-quarter revenue',
      '  supported    correct     18,600,000,000  <- "18.6 billion" (x 1e+9)',
      '  REJECTED     unscaled              18.6  not_found_in_source',
      '  REJECTED     millions        18,600,000  not_found_in_source',
      '  REJECTED     transposed  81,600,000,000  not_found_in_source',
    ])
  })

  it('income-statement.ts: flags the transposed net income and the computed margin', async () => {
    const { module, output } = await run(() => import('../examples/income-statement.js'))
    expect(module.facts).toHaveLength(8)
    expect(module.result.unsupported.map(f => f.id)).toEqual(['quarter.netIncome', 'margins.operating'])
    expect(output).toEqual([
      'Northwind Robotics: Q3 2026 income statement',
      '  supported  quarter.revenue          <- 1,482.6',
      '  supported  quarter.costOfRevenue    <- 693.9',
      '  supported  quarter.grossProfit      <- 788.7',
      '  supported  quarter.operatingIncome  <- 276.3',
      '  supported  quarter.dilutedEps       <- 1.32',
      '  supported  margins.gross            <- 53.2',
      '  REJECTED   quarter.netIncome        241800000 (not_found_in_source)',
      '  REJECTED   margins.operating        18.636 (not_found_in_source)',
    ])
  })

  it('preflight.ts: rejects the challenge, script and too-short documents', async () => {
    const { module, output } = await run(() => import('../examples/preflight.js'))
    expect(Object.fromEntries(Object.entries(module.results).map(([name, check]) => [name, check.code]))).toEqual({
      'cloudflare challenge': 'challenge_page',
      'script-only page': 'script_or_markup',
      'headline only': 'too_short',
      'earnings release': null,
    })
    expect(output).toEqual([
      'Pre-flight source checks',
      '  REJECTED  cloudflare challenge: challenge_page',
      '  REJECTED  script-only page: script_or_markup',
      '  REJECTED  headline only: too_short',
      '  usable    earnings release',
    ])
  })

  it('guardrail.ts: keeps supported figures, rejects two, never calls the model on a challenge page', async () => {
    const { module, output } = await run(() => import('../examples/guardrail.js'))
    expect(module.fromChallenge).toEqual({ ok: false, reason: 'challenge_page' })
    expect(module.fromRelease).toEqual({
      ok: true,
      figures: {
        'quarter.revenue': 612_400_000,
        'quarter.subscriptionRevenue': 548_900_000,
        'quarter.dilutedEps': 0.38,
        'quarter.revenueGrowthPercent': 18,
        'fiscalYear.revenue': 2_310_000_000,
        'fiscalYear.operatingCashFlow': 402_700_000,
        'guidance.revenueLow': 2_620_000_000,
        'guidance.revenueHigh': 2_660_000_000,
      },
      rejected: [
        { id: 'quarter.operatingIncome', value: 73.5, reason: 'not_found_in_source' },
        { id: 'fiscalYear.netIncome', value: 251_000_000, reason: 'not_found_in_source' },
      ],
    })
    expect(module.modelCalls).toBe(1)
    expect(output.at(-1)).toBe('model calls: 1')
    expect(output).toContain('  not evidence (challenge_page); model not called')
  })
})
