# Will this Arabic UI break when it flips to RTL?

[![CI](https://github.com/9bzero/rtl-check/actions/workflows/ci.yml/badge.svg)](https://github.com/9bzero/rtl-check/actions/workflows/ci.yml) [![Release](https://img.shields.io/github/v/release/9bzero/rtl-check)](https://github.com/9bzero/rtl-check/releases) [![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE) [![Node >=18](https://img.shields.io/badge/node-%3E%3D18-brightgreen.svg)](package.json)

**Catch Arabic/BiDi bugs before your users do.** `rtl-check` flags
paragraphs laid out in the wrong direction, punctuation on the wrong
side, mixed numeral systems, URLs/emails/mentions jumping around inside
Arabic sentences, unbalanced brackets and bidi controls, Arabic AI-output
slop, and physical CSS/Tailwind properties that should be logical ones —
with a concrete fix for each finding, and safe autofixes for the
mechanical ones.

- **Local and heuristic:** zero runtime dependencies, no network, runs on the string you pass in.
- **Fix, don't just flag:** `--fix` rewrites physical CSS to logical and isolates embedded LTR values.
- **CI-ready:** exit codes, `--fail-on`, JSON and SARIF for code scanning, plus a composite GitHub Action.
- **Arabic-first:** numeral systems, Arabic punctuation, presentation forms and AI-output rules are first-class.

أداة TypeScript بدون أي اعتماديات لفحص مشاكل العربية والاتجاه الثنائي
(BiDi) في النصوص وCSS قبل الإطلاق، مع إصلاحات آمنة تلقائية.

**[Try it in your browser](https://9bzero.github.io/rtl-check/)** — paste text and CSS, preview both directions, apply safe fixes. Nothing leaves the device.

## 10-second demo

```bash
git clone https://github.com/9bzero/rtl-check.git && cd rtl-check
npm install && npm run build
echo 'راجع https://example.com/docs للمزيد' | node dist/cli.js
node dist/cli.js --fix src/*.css        # physical -> logical, in place
node benchmark/run.mjs                  # published labeled corpus
```

Requires Node.js ≥ 18 (or a modern browser for the library). Not on the
npm registry yet; clone-and-build is the supported install path.

## Evidence, not adjectives

| Check | Published result |
| --- | ---: |
| Labeled benchmark cases | 26 (Arabic text, CSS, utility classes, AI output, clean controls) |
| Precision / recall on that corpus | 1.00 / 1.00 (tp 20, fp 0, fn 0) |
| Tests | 112 passing |
| Rules | 20+ text rules, 8 CSS/class rules, 7 Arabic AI-output rules |

Reproduce it: `npm run build && node benchmark/run.mjs`. The corpus is
synthetic and published in [`benchmark/`](benchmark/) — regression
evidence, not field accuracy. How it compares with rtlint, rtl-text-tools,
stylelint plugins and RTLCSS, including where they are stronger:
[`docs/COMPARISON.md`](docs/COMPARISON.md).

## Usage

```ts
import {
  checkText,
  checkCss,
  check,
  detectDirection,
  analyzeText,
  isolate,
  summarize,
} from "rtl-check";

// Paragraph direction: dir="auto" follows the first strong character,
// so this Arabic paragraph would be laid out LTR.
detectDirection("123 مرحبا"); // "rtl" (digits are weak, skipped)
checkText("React مكتبة لبناء واجهات المستخدم").map((f) => f.ruleId);
// ["paragraph-direction"]

// Embedded LTR values inside Arabic text need isolation.
checkText("راجع https://example.com/docs للمزيد من التفاصيل")[0];
// {
//   ruleId: "unisolated-url", severity: "warning",
//   index: 5, length: 24, line: 1, column: 6,
//   message: "URL \"https://example.com/docs\" is embedded in RTL text …",
//   suggestion: "Wrap it in <bdi> or an element with dir=\"ltr\" …",
//   fix: "⁨https://example.com/docs⁩", source: "text", …
// }

// Already isolated? No finding.
checkText("راجع <bdi>https://example.com/docs</bdi> للمزيد"); // []

// Numerals: mixing systems in one paragraph is a warning;
// a preferred system can be enforced.
checkText("لديك ٥ رسائل و 3 إشعارات")[0]?.ruleId; // "mixed-numerals"
checkText("لديك ٥ رسائل", { numeralStyle: "western" })[0]?.ruleId; // "numeral-style"

// CSS: physical → logical.
checkCss(".card { margin-left: 16px; text-align: left; }").map((f) => [f.ruleId, f.fix]);
// [["physical-property", "margin-inline-start"], ["physical-value", "start"]]

// HTML snippets: text + CSS + utility classes in one pass.
summarize(check('<div class="ml-4">راجع https://example.com للمزيد من التفاصيل هنا</div>'));
// { error: 0, warning: 1, info: 1, total: 2 }

analyzeText("السعر ١٢٣ ريال").direction; // "rtl"
isolate("support@example.com"); // FSI … PDI wrapped value for plain text
```

Every finding is structured for tooling:
`{ ruleId, severity, message, suggestion, index, length, line, column, excerpt, fix?, source }`.
`index`/`length`/`column` are UTF-16 code units, matching JS string
indexing. Severities: `error` (unbalanced brackets/quotes/controls),
`warning` (likely wrong rendering), `info` (worth a look; often a
style choice).

### Options

```ts
checkText(text, {
  direction: "rtl",        // container direction: "auto" (default) | "rtl" | "ltr"
  numeralStyle: "western", // "any" (default) | "western" | "arabic"
});
checkCss(css, {
  allowPhysicalProperties: ["left"], // physical by design, e.g. a map pin
});
```

## What it checks

Text (`checkText`):

| Rule | Severity | Catches |
| --- | --- | --- |
| `paragraph-direction` | warning/info | First strong character disagrees with the paragraph's majority content or the container direction |
| `leading-weak-character` | info | RTL paragraph starting with a digit, `+`, `#`, … that can jump ends outside `dir="rtl"` |
| `leading-punctuation` | warning | Sentence punctuation at the start of an Arabic paragraph (visual-order typing) |
| `unisolated-url` / `-email` / `-code` / `-phone` | warning | LTR values embedded in RTL text without `<bdi>`/`dir`/isolates |
| `unisolated-unit` | info | `25 MB`, `100 SAR`, … inside Arabic text |
| `unisolated-mention` | warning | `@handle` inside Arabic text — the neutral `@` can render on the far side of the handle |
| `unisolated-hashtag` | info | Latin `#hashtag` inside Arabic text (Arabic hashtags and hex colours are not flagged) |
| `unisolated-rtl-run` | info | Arabic run next to a number/bracket inside LTR text |
| `arabic-punctuation` | info | `,` `;` `?` inside Arabic text instead of `،` `؛` `؟` |
| `space-before-punctuation` | info | `مرحبا .` — gap before punctuation |
| `missing-space-after-punctuation` | info | `مرحبا،كيف` |
| `straight-quotes` | info | `"…"` inside Arabic text instead of `«…»` |
| `percent-sign` | info | `50%` in Arabic text instead of `٥٠٪` or an isolated value |
| `numeral-separator` | info | `١٬٢٣٤.٥٦` — separator from the other digit system |
| `mixed-numerals` | warning/info | `٥ رسائل و 3 إشعارات` in one paragraph (warning) or document (info) |
| `numeral-style` | info | Digit runs outside the configured `numeralStyle` |
| `unbalanced-bracket` | error | Unclosed/mismatched `() [] {} «» “”` etc., incl. visual-order brackets |
| `unbalanced-quote` | error | Odd number of straight double quotes in a paragraph |
| `bidi-override` | warning | U+202D/U+202E override controls (spoofing vector) |
| `unbalanced-bidi-control` | error | Isolate/embedding controls without their closer |
| `presentation-forms` | info | Arabic presentation-form code points, usually pasted from a PDF |

Arabic AI/LLM output (`checkAiOutput`, CLI `--ai-output`) — deterministic
heuristics over the Markdown-ish text models emit, run locally before
pasting model output into a UI. No model is called:

| Rule | Severity | Catches |
| --- | --- | --- |
| `ai-placeholder` | warning | `{{name}}`, `[اسم الشركة]`, `TODO` leftovers |
| `ai-inline-code` / `ai-markdown-link` | info | `` `code` `` / `[label](url)` inside Arabic prose without isolation |
| `ai-code-fence` | info | Fenced code block in a mostly-Arabic document (needs `dir="ltr"` when rendered) |
| `ai-english-heading` | info | English-only heading in a mostly-Arabic document |
| `ai-numbered-list` | info | `1.` marker before Arabic list text |
| `ai-table-row` | info | Markdown table row mixing Arabic with Latin/number cells |
| `ai-trailing-ellipsis` | info | Arabic line ending in Latin `...` instead of `…` |

CSS (`checkCss`) and utility classes (`checkUtilityClasses`):

| Rule | Severity | Catches |
| --- | --- | --- |
| `physical-property` | warning | `margin-left`, `left`, `border-right`, corner radii, scroll sides… with the logical replacement as `fix` |
| `physical-value` | info | `text-align: left`, `float: right`, `background-position: left …` |
| `asymmetric-shorthand` | info | `margin: 0 8px 0 16px`, asymmetric `border-radius` |
| `dir-override` | info | `[dir="rtl"]` blocks that only flip physical properties |
| `css-direction` | info | `direction: rtl` in CSS instead of the `dir` attribute |
| `bidi-override` | warning | `unicode-bidi: bidi-override` |
| `physical-transform` | info | `translateX(…)` whose sign usually flips in RTL |
| `physical-utility-class` | info | Tailwind-style `ml-4`, `text-left`, `left-0`, `border-l`… in `class="…"` or a bare class list, with `ms-4`/`text-start`/`start-0`/`border-s` as `fix` |

## CLI

```bash
npm run build
node dist/cli.js strings.txt          # text checks
node dist/cli.js app.css              # .css/.scss/.less → CSS checks
cat page.html | node dist/cli.js --direction rtl --json
node dist/cli.js --css --allow left styles.css
```

Output is `file:line:column  severity  rule-id  message` plus a
suggestion line. Exit codes: `0` no warning/error findings, `1`
findings at warning or above, `2` usage or I/O error. `--help` lists
all flags (`--direction`, `--numerals`, `--allow`, `--json`,
`--css`/`--text`, `--ai-output`, `--fix`,
`--format text|json|sarif`, `--fail-on`).

## GitHub Action

Run the same checks in CI with the composite action in this repository:

```yaml
- uses: 9bzero/rtl-check@main
  with:
    files: "src/*.css content/*.md"
    direction: rtl        # auto (default) | rtl | ltr
    numerals: western     # any (default) | western | arabic
    ai-output: "true"     # also lint Arabic AI/LLM output rules
```

The step fails when the CLI reports a finding at warning severity or
above (exit code 1), so Arabic/BiDi regressions block the pull request
instead of reaching users. Pin a release tag instead of `main` once
you depend on it.

## Playground

Live at https://9bzero.github.io/rtl-check/ or run it locally:

```bash
npm run dev            # or: npm run build:playground
```

Paste text and CSS, see findings with positions and suggestions, and
preview the same content side by side in `dir="rtl"` and `dir="ltr"`
boxes — including a demo chip the CSS declarations are applied to, so
physical vs logical properties are visible. Nothing leaves the device.

## API

| Function | Returns | Notes |
| --- | --- | --- |
| `checkText(input, options?)` | `Finding[]` | Text rules above; HTML snippets tolerated (tags ignored, `<bdi>`/`dir=` content treated as isolated) |
| `checkCss(input, options?)` | `Finding[]` | CSS rules; declaration scanner, handles inline `style="…"` too |
| `checkUtilityClasses(input)` | `Finding[]` | Physical utility classes in `class="…"`/`className="…"` or a bare class list |
| `check(input, options?)` | `Finding[]` | All three checkers, for mixed HTML snippets |
| `checkAiOutput(input, options?)` | `Finding[]` | Arabic AI-output rules above; `includeTextChecks: true` merges `checkText` |
| `detectDirection(text)` | `"ltr" \| "rtl" \| "neutral"` | First strong character, like `dir="auto"` |
| `analyzeText(input)` | `TextAnalysis` | Majority direction, per-paragraph breakdown, scripts, numeral systems |
| `analyzeParagraphs(input)` | `ParagraphInfo[]` | One entry per line: majority vs first-strong direction, counts |
| `isolate(value)` | `string` | Wrap in FSI…PDI for plain-text contexts |
| `summarize(findings)` | `{ error, warning, info, total }` | Severity counts |
| `fixCss(input, options?)` / `fixText(input, options?)` | `{ output, applied, skipped }` | Safe mechanical fixes only |
| `applyFixes(input, findings)` | `{ output, applied, skipped }` | Apply safe fixes from any finding list |
| `toSarif(report, version?)` | SARIF 2.1.0 object | For GitHub code scanning |

### Honest limits

- **Heuristics, not rendering.** A clean result does not guarantee the
  page looks right, and a finding is sometimes intentional (a physical
  `left` for a map, a Western percent sign in a brand string). That is
  why most rules are `info`/`warning`, and CSS properties can be
  allowlisted.
- **Direction detection is simplified.** Letters in RTL script blocks
  are strong RTL, other letters strong LTR, digits weak. Paragraphs
  are lines. Majority counts in `analyzeText` include embedded Latin
  words; `checkText` additionally excludes URLs/emails/code from its
  majority so a long URL cannot outvote the Arabic around it.
- **CSS scanning is not parsing.** Comments, strings and `url(…)`
  contents are blanked, then declarations are matched against known
  property names. Variables are not resolved, nesting/cascade are not
  evaluated, and SCSS/Less is only handled at the declaration level.
  `background-position` and `translateX` have no widely supported
  logical equivalent, so those findings ask for a manual check.
- **Utility classes assume Tailwind-style naming** (`ml-`, `text-left`,
  `border-l`…). Other frameworks with the same names get the same
  suggestions; a stylesheet that *defines* `.ml-4` is not scanned as a
  class list.
- **Plain English words inside Arabic are not flagged** — they render
  fine as an LTR run. Only values whose neighbours can reorder
  (URLs, emails, code, phones, units) are flagged.

## FAQ

**Does a clean result mean the page renders correctly?** No. Findings are
heuristics over strings; real layout depends on markup, `dir` attributes
and fonts. Preview both directions — the playground does exactly that.

**What does `--fix` change?** Only mechanical replacements: physical CSS
properties/values and Tailwind classes become logical ones, and embedded
URLs/emails/code/phones/mentions/hashtags get bidi isolation. Direction,
punctuation and numeral findings are judgement calls and are never
rewritten. Re-run after fixing to see what remains.

**How is this different from RTLCSS or a stylelint plugin?** RTLCSS flips
a stylesheet at build time; stylelint plugins cover CSS only. rtl-check
checks the Arabic text itself (direction, numerals, isolation, AI
output) alongside CSS and utility classes, in one zero-dependency pass.
Broader tools exist — see [`docs/COMPARISON.md`](docs/COMPARISON.md).

**Can I use it in CI?** Yes: the composite action in this repo, SARIF
output for code scanning, `--fail-on error|warning|info|never`, and
exit codes (0 clean, 1 findings at the gate, 2 usage/IO error).

## Development

```bash
npm install
npm test               # vitest suite
npm run typecheck
npm run build          # library + CLI → dist/
npm run build:playground
```

## License

[MIT](LICENSE)

## Related tools

Part of a small local-first toolkit for Arabic AI workflows:

- [arabic-prompt-check](https://github.com/9bzero/arabic-prompt-check) — lint Arabic prompts before they reach a model.
- [ai-output-validator](https://github.com/9bzero/ai-output-validator) — validate structured model output and flag leaks.
- [rag-eval-lite](https://github.com/9bzero/rag-eval-lite) — measure retrieval quality locally.
- [rtl-check](https://github.com/9bzero/rtl-check) — catch Arabic/BiDi and RTL CSS problems.
- [env-check](https://github.com/9bzero/env-check) — validate environment and LLM configuration safely.
