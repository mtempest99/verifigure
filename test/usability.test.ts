import { describe, expect, it } from 'vitest'
import { assessSourceUsability, CHALLENGE_SCAN_MAX_CHARS, MIN_SOURCE_CHARS } from 'verifigure'

// A usable synthetic release, comfortably over MIN_SOURCE_CHARS.
const RELEASE = `Northwind Robotics reports third-quarter 2026 results.
Revenue was $1.48 billion, up 18% from $1.25 billion a year ago.
Gross margin was 53.2% and operating margin was 18.6%.
Net income was $214.8 million, or $1.32 per diluted share.
The company expects fourth-quarter revenue of $1.52 billion to $1.56 billion.`

const codeOf = (text: string | null | undefined) => assessSourceUsability(text).code

describe('assessSourceUsability: usable sources', () => {
  it('accepts a normal earnings release', () => {
    expect(assessSourceUsability(RELEASE)).toEqual({ usable: true, code: null, detail: null })
  })

  it('accepts exactly MIN_SOURCE_CHARS non-whitespace characters, rejects one fewer', () => {
    const exact = '1' + 'a'.repeat(MIN_SOURCE_CHARS - 1)
    expect(codeOf(exact)).toBeNull()
    expect(codeOf(exact.slice(1))).toBe('too_short')
  })

  it('counts non-whitespace characters only', () => {
    const spaced = ('7 ' + 'b '.repeat(MIN_SOURCE_CHARS - 2)).trim()
    expect(spaced.replace(/\s+/g, '').length).toBe(MIN_SOURCE_CHARS - 1)
    expect(codeOf(spaced)).toBe('too_short')
  })

  it('does not scan long documents for challenge phrases (a long release may mention "captcha")', () => {
    const long = `${RELEASE}\n${'Product update: our new captcha-free checkout flow shipped in 2026. '.repeat(80)}`
    expect(long.length).toBeGreaterThan(CHALLENGE_SCAN_MAX_CHARS)
    expect(codeOf(long)).toBeNull()
  })
})

describe('assessSourceUsability: empty', () => {
  it.each([[''], ['   \n\t   \n  '], [null], [undefined]])('rejects %j as empty', input => {
    expect(assessSourceUsability(input)).toEqual({
      usable: false,
      code: 'empty',
      detail: 'Source document contained no readable text',
    })
  })
})

describe('assessSourceUsability: bot-challenge and interstitial pages', () => {
  it('rejects a Cloudflare challenge page (HTML)', () => {
    const challengeHtml = `<html><body>
      <h1>Just a moment...</h1>
      <p>Checking your browser before accessing this site. This process is automatic. Please wait
      while we verify you are a human. Enable JavaScript and cookies to continue. This may take a
      few seconds.</p>
    </body></html>`
    expect(codeOf(challengeHtml)).toBe('challenge_page')
  })

  it('rejects a challenge page that arrives as extracted text', () => {
    const text = 'Just a moment... Checking your browser before accessing this site. '
      + 'Please enable JavaScript and cookies to continue. Verify you are a human before proceeding.'
    expect(assessSourceUsability(text)).toEqual({
      usable: false,
      code: 'challenge_page',
      detail: 'Source document looks like a bot-challenge or access-denied interstitial',
    })
  })

  it.each([
    'Just a moment...',
    'Checking if the site connection is secure',
    'Checking your browser before accessing ir.example.com',
    'Enable JavaScript and cookies to continue',
    'Attention Required! | Cloudflare',
    '<script src="/cdn-cgi/challenge-platform/h/b/orchestrate/jsch/v1"></script>',
    '<form action="/?cf_chl_tk=abc" method="POST">',
    '<div id="cf-browser-verification">',
    'Please verify that you are a human',
    'Are you a robot?',
    'Complete the CAPTCHA to continue',
    'Access Denied. You don\'t have permission to access this resource. Reference #18.2f',
    'Request unsuccessful. Incapsula incident ID: 1234',
    'Pardon Our Interruption',
    'Please enable cookies.',
  ])('rejects %j', phrase => {
    expect(codeOf(`${phrase}\n${RELEASE}`)).toBe('challenge_page')
  })

  it('reports a short challenge page as challenge_page, not too_short', () => {
    expect(codeOf('Just a moment...')).toBe('challenge_page')
  })
})

describe('assessSourceUsability: script or markup', () => {
  it('rejects a script-only page', () => {
    const scriptOnly = '<html><head><script>'
      + Array.from({ length: 20 }, (_, i) => `var x${i} = ${i}; function f${i}() { return x${i} + 1; }`).join('\n')
      + '</script></head><body></body></html>'
    expect(codeOf(scriptOnly)).toBe('script_or_markup')
  })

  it('rejects raw HTML where most lines are tags', () => {
    const html = [
      '<html>',
      '<head><title>Q3 2026 results</title></head>',
      '<body>',
      '<h1>Northwind Robotics reports third-quarter results</h1>',
      '<p>Revenue was $1.48 billion, up 18% from $1.25 billion a year ago. Net income was $214.8 million.</p>',
      '<p>Gross margin was 53.2% and operating margin was 18.6%. Diluted EPS was $1.32.</p>',
      '</body>',
      '</html>',
    ].join('\n')
    expect(codeOf(html)).toBe('script_or_markup')
  })

  it('needs MORE than 60% code-like lines: exactly 60% passes', () => {
    const text = [
      'const a = 1;',
      'let b = 2;',
      'return a + b;',
      'Revenue was $1.48 billion, up 18% from $1.25 billion a year ago, and net income was $214.8 million in the period',
      'Gross margin was 53.2% and operating margin was 18.6%, while diluted earnings per share were $1.32 in the quarter',
    ].join('\n')
    expect(codeOf(text)).toBeNull()
    expect(codeOf(`${text}\nvar c = 3;`)).toBe('script_or_markup')
  })
})

describe('assessSourceUsability: too short and non-numeric', () => {
  it('rejects a one-line snippet as too short, with the count in the detail', () => {
    expect(assessSourceUsability('Revenue was $4.2 billion.')).toEqual({
      usable: false,
      code: 'too_short',
      detail: 'Source document has 22 non-whitespace characters (minimum 200)',
    })
  })

  it('rejects a long page with no digits', () => {
    const text = 'Welcome to the investor relations site. Here you will find press releases, '
      + 'presentations, filings, governance documents, stock information and contact details for '
      + 'our investor relations team. Sign up for email alerts to be notified of new releases and events.'
    expect(codeOf(text)).toBe('no_numeric_content')
  })
})
