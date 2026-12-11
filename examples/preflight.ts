// Pre-flight: decide whether fetched text is evidence before any model sees it.
//
//   npx tsx examples/preflight.ts

import { assessSourceUsability } from 'verifigure'

export const documents: Record<string, string> = {
  'cloudflare challenge': `Just a moment...
Checking if the site connection is secure
ir.northwind.example needs to review the security of your connection before proceeding.
Enable JavaScript and cookies to continue
Ray ID: 8c1f2a7e9b3d4c56`,

  'script-only page': `window.__APP_STATE__ = {"route":"/investors/q3-2026","locale":"en-US"};
(function () { var s = document.createElement('script'); s.src = '/static/app.4f9c2b.js'; document.head.appendChild(s); })();
function track(e) { return window.dataLayer && window.dataLayer.push(e); }`,

  'headline only': 'Northwind Robotics: revenue was $1.48 billion.',

  'earnings release': `Northwind Robotics reports third-quarter 2026 results
Revenue was $1.48 billion, up 18% from $1.25 billion a year ago.
Gross margin was 53.2% and operating margin was 18.6%.
Net income was $214.8 million, or $1.32 per diluted share.
The company expects fourth-quarter revenue of $1.52 billion to $1.56 billion.`,
}

export const results = Object.fromEntries(
  Object.entries(documents).map(([name, text]) => [name, assessSourceUsability(text)]),
)

console.log('Pre-flight source checks')
for (const [name, check] of Object.entries(results)) {
  console.log(check.usable ? `  usable    ${name}` : `  REJECTED  ${name}: ${check.code}`)
}
