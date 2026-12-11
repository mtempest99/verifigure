# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses
[Semantic Versioning](https://semver.org/).

## [0.1.0] - Unreleased

Initial release.

### Added

- `assessSourceUsability(text)`: pre-flight check that rejects empty text,
  bot-challenge and interstitial pages, script- or markup-dominated text, text
  under 200 non-whitespace characters, and text with no digits.
- `verifyFacts(sourceText, facts)`: scale-aware membership check for
  `monetary`, `per_share` and `percent` facts. Returns supported facts with the
  matching source text, offsets, scale and context, and unsupported facts with a
  reason (`not_found_in_source`, `invalid_value`, `unknown_kind`).
- `collectFacts(object, paths)`: collects facts from nested JSON by path, with
  `[n]`, `[*]` and `.*` steps.
- `extractNumbers(text)`, `supportsValue(value, written, kind)` and
  `scaleOfWord(word)` for working with the numbers directly.
- A cookbook of finance and earnings examples (`docs/examples.md`), each run
  and asserted by the test suite.

### Fixed (relative to the code this was extracted from)

- A written `0` no longer supports small non-zero monetary values. The
  absolute 1e-9 equality floor, applied after dividing by the 1e12 scale, let a
  literal "0" anywhere in the document support any monetary value up to 1,000.
