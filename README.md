# rtl-check

[![CI](https://github.com/9bzero/rtl-check/actions/workflows/ci.yml/badge.svg)](https://github.com/9bzero/rtl-check/actions/workflows/ci.yml) [![Release](https://img.shields.io/github/v/release/9bzero/rtl-check)](https://github.com/9bzero/rtl-check/releases) [![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Zero-dependency TypeScript checks for the Arabic/BiDi problems that
usually surface only after an RTL locale ships: paragraphs laid out in
the wrong direction, punctuation on the wrong side, mixed numeral
systems, URLs/emails/code jumping around inside Arabic sentences,
unbalanced brackets, and physical CSS properties that should be
logical ones.

أداة TypeScript بدون أي اعتماديات لفحص مشاكل العربية والاتجاه الثنائي
(BiDi) في النصوص وCSS قبل الإطلاق.

> **Local and heuristic.** Everything runs on the string you pass in —
> no network calls, no data collection. Findings are signals for human
> review, not proof that rendering is wrong: real layout depends on
> markup, `dir` attributes and fonts. This is not a full
> implementation of the Unicode Bidirectional Algorithm, and it does
> not replace previewing the UI in both directions.

## Install

From a clone:

```bash
npm install
npm run build        # library + CLI → dist/ (ESM + .d.ts)
npm run dev          # playground
```

Requires Node.js ≥ 18 or a modern browser. Ships ESM with TypeScript
declarations; the library itself has no runtime dependencies.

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
`--css`/`--text`, `--ai-output`).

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
