// Collecting facts from a nested object, such as an LLM's JSON output.

import type { Fact, FactKind } from './verify.js'

type Step = { key: string } | { index: number } | { wildcard: true }

// One path step: ".name" / "name", "[3]" or "[*]". A "*" name is a wildcard
// over an object's own keys.
const STEP = /\.?([^.[\]]+)|\[(\d+|\*)\]/y

function parsePath(path: string): Step[] {
  if (path === '' || path.startsWith('.') || path.endsWith('.') || path.includes('..')) {
    throw new TypeError(`Invalid fact path "${path}"`)
  }
  const steps: Step[] = []
  let pos = 0
  while (pos < path.length) {
    STEP.lastIndex = pos
    const m = STEP.exec(path)
    if (!m) throw new TypeError(`Invalid fact path "${path}" at position ${pos}`)
    const [, name, bracket] = m
    if (name !== undefined) steps.push(name === '*' ? { wildcard: true } : { key: name })
    else steps.push(bracket === '*' ? { wildcard: true } : { index: Number(bracket) })
    pos = STEP.lastIndex
  }
  return steps
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function walk(node: unknown, steps: Step[], i: number, path: string, out: Array<{ path: string; value: unknown }>): void {
  if (i === steps.length) {
    out.push({ path, value: node })
    return
  }
  const step = steps[i]!
  if ('key' in step) {
    if (isRecord(node) && Object.prototype.hasOwnProperty.call(node, step.key)) {
      walk(node[step.key], steps, i + 1, path ? `${path}.${step.key}` : step.key, out)
    }
  } else if ('index' in step) {
    if (Array.isArray(node) && step.index < node.length) {
      walk(node[step.index], steps, i + 1, `${path}[${step.index}]`, out)
    }
  } else if (Array.isArray(node)) {
    node.forEach((item, index) => walk(item, steps, i + 1, `${path}[${index}]`, out))
  } else if (isRecord(node)) {
    for (const key of Object.keys(node)) walk(node[key], steps, i + 1, path ? `${path}.${key}` : key, out)
  }
}

/**
 * Collects facts from a nested object by path, ready for {@link verifyFacts}.
 *
 * `paths` maps a path to the kind of value found there. A path is dot-separated
 * property names with optional array steps: `financials.quarter.revenue`,
 * `segments[0].revenue`, `segments[*].revenue` (every element) or
 * `margins.*` (every own property). Each fact's `id` is its concrete path,
 * such as `segments[2].revenue`.
 *
 * Only `number` values become facts. Missing paths, `null`, strings and other
 * non-numbers are skipped, so parse numeric strings before collecting.
 * NaN and Infinity are collected, and {@link verifyFacts} rejects them.
 *
 * @throws TypeError when a path is malformed.
 */
export function collectFacts(source: unknown, paths: Readonly<Record<string, FactKind>>): Fact[] {
  const facts: Fact[] = []
  for (const [path, kind] of Object.entries(paths)) {
    const found: Array<{ path: string; value: unknown }> = []
    walk(source, parsePath(path), 0, '', found)
    for (const { path: id, value } of found) {
      if (typeof value === 'number') facts.push({ id, value, kind })
    }
  }
  return facts
}
