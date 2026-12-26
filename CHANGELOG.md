# Changelog

## [0.2.0] - 2026-12-26

### Added
- Safe autofixes: `fixCss`/`fixText`/`applyFixes` and CLI `--fix`
  (physical CSS/Tailwind to logical, bidi isolation; judgement calls
  are never rewritten). Playground gains an apply-fixes button.
- SARIF 2.1.0 output (`toSarif`, CLI `--format sarif`) and
  `--fail-on error|warning|info|never`.
- Published labeled benchmark corpus (`benchmark/`, 26 cases) with
  recorded precision/recall; README rewrite, FAQ, `docs/COMPARISON.md`.


### Added

- `unisolated-mention` (warning) and `unisolated-hashtag` (info) text rules: Latin `@handle` / `#hashtag` values embedded in Arabic text without bidi isolation. Arabic hashtags, hex colours, Markdown anchors and email addresses are not flagged as mentions/hashtags.
- Composite GitHub Action (`action.yml`) to run the text/CSS checks in CI, with `files`, `direction`, `numerals`, and `ai-output` inputs.
- Community and package metadata: contribution and security guides, issue and pull-request templates, README badges, related-tool links, and npm-ready repository metadata.

### Added
- `checkAiOutput()` (`src/ai-output.ts`) + CLI `--ai-output`: heuristic
  lint rules for Arabic LLM/AI output before it is pasted into a UI —
  unfilled placeholders (`{{name}}`, `[اسم]`, TODO), inline code and
  Markdown links embedded in Arabic prose, fenced code blocks in
  Arabic documents, English-only headings, numbered lists before
  Arabic text, mixed-direction Markdown table rows, and trailing
  Latin `...`. Deterministic local heuristics; no model is called.
  `includeTextChecks: true` merges the general `checkText()` rules.
  Findings carry `source: "ai-output"`.
