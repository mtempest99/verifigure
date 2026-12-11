// verifigure: deterministic checks that the figures an LLM extracted from a
// financial document actually appear in that document.

export {
  assessSourceUsability,
  MIN_SOURCE_CHARS,
  CHALLENGE_SCAN_MAX_CHARS,
  type SourceIssue,
  type SourceUsability,
} from './usability.js'

export { extractNumbers, scaleOfWord, type ExtractedNumber } from './numbers.js'

export {
  verifyFacts,
  supportsValue,
  type Fact,
  type FactKind,
  type SourceMatch,
  type SupportedFact,
  type UnsupportedFact,
  type UnsupportedReason,
  type VerificationResult,
} from './verify.js'

export { collectFacts } from './collect.js'
