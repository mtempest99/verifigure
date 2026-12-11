// Pre-flight check: is this document usable as evidence at all?
//
// Run it BEFORE asking a model to extract anything. An empty page, a bot
// challenge, a script dump or a page with no numbers is not evidence, and a
// model asked to "extract revenue" from one will often answer from memory
// instead of from the source.

/** Why a document was judged unusable as evidence. */
export type SourceIssue =
  | 'empty'
  | 'too_short'
  | 'no_numeric_content'
  | 'challenge_page'
  | 'script_or_markup'

/** Result of {@link assessSourceUsability}. `code` and `detail` are `null` when the source is usable. */
export type SourceUsability =
  | { usable: true; code: null; detail: null }
  | { usable: false; code: SourceIssue; detail: string }

/** Minimum number of non-whitespace characters for a document to count as evidence. */
export const MIN_SOURCE_CHARS = 200

/**
 * Bot-challenge patterns are only checked in documents up to this many
 * characters, so a genuine long release that happens to mention "captcha" is
 * not rejected.
 */
export const CHALLENGE_SCAN_MAX_CHARS = 4000

// Interstitial and bot-wall phrasing.
const CHALLENGE_PATTERNS: readonly RegExp[] = [
  /\bjust a moment\.\.\./i,
  /checking (?:if the site connection is secure|your browser)/i,
  /enable javascript and cookies to continue/i,
  /attention required!?\s*\|\s*cloudflare/i,
  /\bcf[-_]chl|challenge-platform|cf-browser-verification/i,
  /verify (?:that )?you are (?:a )?human/i,
  /are you a robot\??/i,
  /\bcaptcha\b/i,
  /access denied[\s\S]{0,120}(?:permission|reference #)/i,
  /request unsuccessful\.\s*incapsula/i,
  /pardon our interruption/i,
  /please enable (?:javascript|cookies)/i,
]

// A line that looks like code or markup rather than prose.
const CODE_LINE =
  /(?:^\s*(?:var|let|const|function|return|if|for|window\.|document\.|\}|\{|\/\/|<\/?[a-z]))|(?:[;{}]\s*$)|=>|\bfunction\s*\(/i

/** Share of non-empty lines that must look like code or markup for the document to be rejected. */
const CODE_LINE_SHARE = 0.6

/**
 * Decides whether a fetched document can serve as evidence for numeric facts.
 *
 * Checks run in this order, and the first failure is returned:
 *
 * 1. `empty`: no non-whitespace characters.
 * 2. `challenge_page`: a bot-challenge or access-denied interstitial
 *    (only checked for documents up to {@link CHALLENGE_SCAN_MAX_CHARS} characters).
 * 3. `script_or_markup`: more than 60% of non-empty lines look like code or markup.
 * 4. `too_short`: fewer than {@link MIN_SOURCE_CHARS} non-whitespace characters.
 * 5. `no_numeric_content`: no digits at all.
 *
 * Pass the text you will give the model (after HTML-to-text conversion), not raw HTML.
 */
export function assessSourceUsability(text: string | null | undefined): SourceUsability {
  const raw = text ?? ''
  const compact = raw.replace(/\s+/g, '')
  if (compact.length === 0) {
    return unusable('empty', 'Source document contained no readable text')
  }
  if (raw.length <= CHALLENGE_SCAN_MAX_CHARS && CHALLENGE_PATTERNS.some(pattern => pattern.test(raw))) {
    return unusable('challenge_page', 'Source document looks like a bot-challenge or access-denied interstitial')
  }
  const lines = raw.split('\n').map(line => line.trim()).filter(Boolean)
  if (lines.length > 0) {
    const codeLines = lines.filter(line => CODE_LINE.test(line)).length
    if (codeLines / lines.length > CODE_LINE_SHARE) {
      return unusable('script_or_markup', 'Source document is predominantly script or markup, not prose')
    }
  }
  if (compact.length < MIN_SOURCE_CHARS) {
    return unusable(
      'too_short',
      `Source document has ${compact.length} non-whitespace characters (minimum ${MIN_SOURCE_CHARS})`,
    )
  }
  if (!/\d/.test(raw)) {
    return unusable('no_numeric_content', 'Source document contains no numbers, so it cannot support numeric facts')
  }
  return { usable: true, code: null, detail: null }
}

function unusable(code: SourceIssue, detail: string): SourceUsability {
  return { usable: false, code, detail }
}
