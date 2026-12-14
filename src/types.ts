/**
 * Shared types for rtl-check findings.
 *
 * A finding is a heuristic signal, not a proof that rendering is wrong:
 * bidirectional layout depends on the surrounding markup, the element's
 * `dir`, and the font. Treat findings as a review checklist.
 */

export type Severity = "error" | "warning" | "info";

export type Direction = "ltr" | "rtl";

/** "neutral" means the text has no strong directional character. */
export type DetectedDirection = Direction | "neutral";

export type NumeralSystem = "western" | "eastern-arabic" | "extended-arabic-indic";

export interface Finding {
  /** Stable machine-readable rule id, e.g. "unisolated-url". */
  ruleId: string;
  severity: Severity;
  /** What looks wrong, in one sentence. */
  message: string;
  /** What to do about it. */
  suggestion: string;
  /** UTF-16 code-unit offset into the checked input (JS string index). */
  index: number;
  /** Length of the flagged span, in UTF-16 code units. */
  length: number;
  /** 1-based line number. */
  line: number;
  /** 1-based column, in UTF-16 code units from the line start. */
  column: number;
  /** Short surrounding context, newlines flattened. */
  excerpt: string;
  /** Suggested replacement for the flagged span, when one is obvious. */
  fix?: string;
  /** Which checker produced the finding. */
  source: "text" | "css" | "classes" | "ai-output";
}

export interface CheckOptions {
  /**
   * The direction the text will be rendered with.
   * - "auto" (default): compare each paragraph's first strong character
   *   (what `dir="auto"` uses) against its majority content.
   * - "rtl" / "ltr": flag paragraphs whose first strong character
   *   disagrees, and judge embedded runs against this direction.
   */
  direction?: Direction | "auto";
  /**
   * Preferred numeral system. "any" (default) only flags mixing systems
   * inside one paragraph; "western" / "arabic" also flag digit runs that
   * use the other system (URLs, emails and code-like tokens excluded).
   */
  numeralStyle?: "any" | "western" | "arabic";
  /** CSS physical properties to allow without a finding, e.g. ["left"]. */
  allowPhysicalProperties?: string[];
}

export interface ParagraphInfo {
  /** UTF-16 offset of the paragraph start in the input. */
  index: number;
  text: string;
  /** Majority strong-character direction, or "neutral". */
  direction: DetectedDirection;
  /** Direction of the first strong character — what `dir="auto"` picks. */
  firstStrongDirection: DetectedDirection;
  /** UTF-16 offset of the first strong character, or -1. */
  firstStrongIndex: number;
  ltrCount: number;
  rtlCount: number;
}

export interface TextAnalysis {
  /** Majority direction across the whole input. */
  direction: DetectedDirection;
  paragraphs: ParagraphInfo[];
  ltrCount: number;
  rtlCount: number;
  hasArabic: boolean;
  hasLatin: boolean;
  numeralSystems: NumeralSystem[];
}

/** Build a finding, deriving line/column/excerpt from the input. */
export function makeFinding(
  input: string,
  partial: Omit<Finding, "line" | "column" | "excerpt">,
): Finding {
  const before = input.slice(0, partial.index);
  const line = before.split("\n").length;
  const lastNewline = before.lastIndexOf("\n");
  const column = partial.index - lastNewline;
  const start = Math.max(0, partial.index - 24);
  const end = Math.min(input.length, partial.index + partial.length + 24);
  const excerpt =
    (start > 0 ? "…" : "") +
    input.slice(start, end).replace(/\s*\n\s*/g, " ⏎ ") +
    (end < input.length ? "…" : "");
  return { ...partial, line, column, excerpt };
}

const SEVERITY_RANK: Record<Severity, number> = { error: 0, warning: 1, info: 2 };

/** Sort by position, then by severity. Returns a new array. */
export function sortFindings(findings: Finding[]): Finding[] {
  return [...findings].sort(
    (a, b) => a.index - b.index || SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity],
  );
}

export interface FindingSummary {
  error: number;
  warning: number;
  info: number;
  total: number;
}

export function summarize(findings: Finding[]): FindingSummary {
  const summary: FindingSummary = { error: 0, warning: 0, info: 0, total: findings.length };
  for (const finding of findings) summary[finding.severity] += 1;
  return summary;
}
