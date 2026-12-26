# How rtl-check compares

Based on each project's own documentation as of December 2026. Scope
comparison, not a benchmark of the other tools.

| | rtl-check | rtlint | rtl-text-tools | stylelint logical plugins | RTLCSS |
| --- | --- | --- | --- | --- | --- |
| Arabic text checks (direction, numerals, isolation) | Yes | Partial (typography, bidi attacks) | Fix/normalize functions | No | No |
| CSS physical → logical | Check + safe `--fix` | Check + `--fix` | Stylelint plugin | Check | Flips whole stylesheet at build time |
| Tailwind utility classes | Check + fix | Yes | No | No | No |
| Arabic AI-output lint | Yes | No | No | No | No |
| SARIF / GitHub Action | Yes / yes | Action yes | No | Via stylelint | No |
| ESLint/Stylelint/Vite plugins, MCP | No | Yes | Stylelint + MCP + React | Stylelint only | Build plugins |
| Text transformation toolkit (digits, sorting, ZWNJ…) | No (checks, plus isolate/fix) | Partial | Yes, broad | No | No |
| Runtime dependencies | 0 | 0 | MCP deps declared | stylelint peer | 1 package |

**Where the others are stronger:** rtlint covers more surfaces
(ESLint/Stylelint/Vite/MCP, React Native, HTML direction, icons) and
fixes more categories; rtl-text-tools is a full transformation toolkit
for many RTL scripts; RTLCSS is the mature choice if you want build-time
flipping instead of logical properties.

**Where this is the right tool:** you want Arabic text itself checked —
paragraph direction, numeral mixing, unisolated URLs/mentions, Arabic
punctuation, AI-output slop — together with CSS and utility classes, in
one zero-dependency TypeScript pass with SARIF and a playground.
