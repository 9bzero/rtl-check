# Benchmark

Published labeled corpus (`cases.json`): 26 synthetic cases — Arabic
text defects, CSS defects, utility classes, Arabic AI-output defects,
and clean controls that must stay silent. Each case lists the rule ids
that must fire.

Run it (uses the built library):

```bash
npm run build && node benchmark/run.mjs
node benchmark/run.mjs --json
```

Current snapshot: precision 1.00, recall 1.00 (tp 20, fp 0, fn 0).

That is regression evidence on a small synthetic corpus, not field
accuracy — the cases were written alongside the rules. The most useful
contributions are real-world snippets it gets wrong: add the smallest
case to `cases.json` with the rules that should (or should not) fire.
