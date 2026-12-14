/**
 * Lint rules for Arabic text produced by LLMs / AI chatbots, before it
 * is pasted into a UI, document or message.
 *
 * These are deterministic heuristics over the Markdown-ish text models
 * typically emit — no model is called and nothing leaves the machine.
 * They complement checkText(): run both, or pass
 * { includeTextChecks: true } to get one merged, sorted list.
 *
 * Rules:
 * - ai-placeholder          {{name}} / [اسمك] / TODO leftovers
 * - ai-inline-code          `code` embedded in Arabic without isolation
 * - ai-markdown-link        [label](url) inside Arabic prose
 * - ai-code-fence           fenced code block in an Arabic document
 * - ai-english-heading      Latin-only heading in a mostly-Arabic document
 * - ai-numbered-list        "1." list items whose text is Arabic
 * - ai-table-row            Markdown table row mixing Arabic with Latin/numbers
 * - ai-trailing-ellipsis    Arabic sentence ending in Latin "..." (info)
 */

import { checkText } from "./text.js";
import {
  makeFinding,
  sortFindings,
  type CheckOptions,
  type Finding,
  type Severity,
} from "./types.js";

export interface AiOutputOptions extends CheckOptions {
  /** Also run the general checkText() rules and merge. Default false. */
  includeTextChecks?: boolean;
}

const ARABIC = /[؀-ۿ]/;
const LATIN = /[A-Za-z]/;

function count(re: RegExp, s: string): number {
  return (s.match(new RegExp(re.source, "g")) ?? []).length;
}

export function checkAiOutput(input: string, options: AiOutputOptions = {}): Finding[] {
  const findings: Finding[] = [];
  const add = (
    ruleId: string,
    severity: Severity,
    index: number,
    length: number,
    message: string,
    suggestion: string,
  ) => {
    findings.push(
      makeFinding(input, { ruleId, severity, index, length, message, suggestion, source: "ai-output" }),
    );
  };

  const arabicTotal = count(ARABIC, input);
  const latinTotal = count(LATIN, input);
  const mostlyArabic = arabicTotal > 0 && arabicTotal >= latinTotal;

  // Fenced code blocks: remember ranges so inline rules skip their insides.
  const fenceRanges: Array<[number, number]> = [];
  for (const match of input.matchAll(/^```[^\n]*\n[\s\S]*?^```/gm)) {
    fenceRanges.push([match.index, match.index + match[0].length]);
    if (mostlyArabic) {
      add(
        "ai-code-fence",
        "info",
        match.index,
        3,
        "Fenced code block inside a mostly-Arabic document. Rendered inside an RTL container, code lines and their indentation can flip.",
        'Wrap the rendered block in dir="ltr" (or CSS direction: ltr; text-align: left) and keep the surrounding prose RTL.',
      );
    }
  }
  const inFence = (index: number) => fenceRanges.some(([a, b]) => index >= a && index < b);

  // Placeholders models leave behind when a template was not filled.
  for (const match of input.matchAll(/\{\{[^{}\n]{1,60}\}\}|\[(?:اسم|الاسم|name|your[^\]\n]{0,40}|TODO[^\]\n]*)\]|\bTODO\b|\bTBD\b/gi)) {
    if (inFence(match.index)) continue;
    add(
      "ai-placeholder",
      "warning",
      match.index,
      match[0].length,
      `Unfilled placeholder "${match[0]}" in AI output.`,
      "Replace it with the real value, or remove the sentence — placeholders read as unfinished template text.",
    );
  }

  // Inline code and Markdown links embedded in Arabic lines.
  const lines = input.split("\n");
  let offset = 0;
  for (const line of lines) {
    const lineStart = offset;
    offset += line.length + 1;
    if (inFence(lineStart) || !ARABIC.test(line)) continue;

    for (const match of line.matchAll(/`[^`\n]+`/g)) {
      add(
        "ai-inline-code",
        "info",
        lineStart + match.index,
        match[0].length,
        `Inline code ${match[0]} inside Arabic text without bidi isolation; adjacent punctuation/numbers can render on the wrong side.`,
        'Render inline code with unicode-bidi: isolate (or <bdi><code>…</code></bdi>) inside RTL prose.',
      );
    }
    for (const match of line.matchAll(/\[[^\]\n]+\]\((?:https?:\/\/|www\.)[^)\s]+\)/g)) {
      add(
        "ai-markdown-link",
        "info",
        lineStart + match.index,
        match[0].length,
        "Markdown link inside Arabic prose. The URL is LTR; in an RTL paragraph the label, parentheses and trailing punctuation can reorder.",
        "Isolate the rendered link (unicode-bidi: isolate) and check trailing punctuation in the rendered page, not the source.",
      );
    }
    const numbered = line.match(/^\s*\d{1,3}[.)]\s+(?=\S)/);
    if (numbered && ARABIC.test(line.slice(numbered[0].length))) {
      add(
        "ai-numbered-list",
        "info",
        lineStart + (numbered.index ?? 0),
        numbered[0].trimEnd().length,
        "Numbered-list marker before Arabic text. In RTL rendering the number is a weak character and can jump to the wrong end if the list is not dir=\"rtl\".",
        'Render the list with dir="rtl" (or use Arabic-Indic numerals ١. ٢. if your style guide prefers them) and verify visually.',
      );
    }
    if (/^\s*\|.*\|\s*$/.test(line) && LATIN.test(line) && !/^\s*\|[\s:|-]+\|\s*$/.test(line)) {
      add(
        "ai-table-row",
        "info",
        lineStart,
        Math.min(line.length, 1),
        "Markdown table row mixing Arabic with Latin/number cells. Cell order flips in RTL rendering, which is correct for Arabic readers but surprises anyone comparing with the source.",
        'Decide the table direction explicitly (dir="rtl" for Arabic-first tables) and isolate Latin/number cells that must stay LTR.',
      );
    }
    if (/\.\.\.\s*$/.test(line) && ARABIC.test(line)) {
      add(
        "ai-trailing-ellipsis",
        "info",
        lineStart + line.lastIndexOf("..."),
        3,
        'Arabic line ends with Latin "..." instead of the single ellipsis character "…".',
        'Use "…" (U+2026) so spacing and mirroring stay consistent in RTL text.',
      );
    }
  }

  // Latin-only headings in a mostly-Arabic document (models often keep
  // English section titles). Code fences excluded above by line scan.
  if (mostlyArabic) {
    offset = 0;
    for (const line of lines) {
      const lineStart = offset;
      offset += line.length + 1;
      const heading = line.match(/^#{1,6}\s+(.+)$/);
      if (!heading || inFence(lineStart)) continue;
      const title = heading[1] ?? "";
      if (LATIN.test(title) && !ARABIC.test(title)) {
        add(
          "ai-english-heading",
          "info",
          lineStart,
          line.length,
          `English-only heading "${title.trim()}" in a mostly-Arabic document.`,
          "Translate the heading, or keep it deliberately as a proper name — mixed-language headings are the most visible sign of unedited AI output.",
        );
      }
    }
  }

  const merged = options.includeTextChecks
    ? [...findings, ...checkText(input, options)]
    : findings;
  return sortFindings(merged);
}
