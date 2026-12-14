/**
 * CSS checks: physical properties that break (or need manual overrides)
 * when the same stylesheet serves an RTL locale, and the logical
 * properties that replace them.
 *
 * This is a declaration scanner, not a full CSS parser: comments and
 * string contents are blanked out, then `property: value` pairs are
 * matched. It handles plain CSS, inline styles and most SCSS/Less
 * declaration blocks, but it does not resolve variables, nesting
 * semantics, or the cascade.
 */

import { makeFinding, sortFindings, type CheckOptions, type Finding, type Severity } from "./types.js";

/** Physical property -> logical replacement. */
const PHYSICAL_PROPERTIES: Record<string, string> = {
  "margin-left": "margin-inline-start",
  "margin-right": "margin-inline-end",
  "padding-left": "padding-inline-start",
  "padding-right": "padding-inline-end",
  left: "inset-inline-start",
  right: "inset-inline-end",
  "border-left": "border-inline-start",
  "border-right": "border-inline-end",
  "border-left-width": "border-inline-start-width",
  "border-right-width": "border-inline-end-width",
  "border-left-style": "border-inline-start-style",
  "border-right-style": "border-inline-end-style",
  "border-left-color": "border-inline-start-color",
  "border-right-color": "border-inline-end-color",
  "border-top-left-radius": "border-start-start-radius",
  "border-top-right-radius": "border-start-end-radius",
  "border-bottom-left-radius": "border-end-start-radius",
  "border-bottom-right-radius": "border-end-end-radius",
  "scroll-margin-left": "scroll-margin-inline-start",
  "scroll-margin-right": "scroll-margin-inline-end",
  "scroll-padding-left": "scroll-padding-inline-start",
  "scroll-padding-right": "scroll-padding-inline-end",
};

/**
 * Properties the scanner recognises. Matching against a known list is
 * what stops selectors like `a:hover { … }` being read as declarations.
 */
const KNOWN_PROPERTIES = new Set([
  ...Object.keys(PHYSICAL_PROPERTIES),
  "margin", "margin-top", "margin-bottom", "margin-inline", "margin-block",
  "margin-inline-start", "margin-inline-end", "margin-block-start", "margin-block-end",
  "padding", "padding-top", "padding-bottom", "padding-inline", "padding-block",
  "padding-inline-start", "padding-inline-end", "padding-block-start", "padding-block-end",
  "inset", "inset-inline", "inset-block", "inset-inline-start", "inset-inline-end",
  "top", "bottom", "width", "height", "min-width", "max-width", "min-height", "max-height",
  "inline-size", "block-size", "min-inline-size", "max-inline-size",
  "border", "border-width", "border-style", "border-color", "border-radius",
  "border-top", "border-bottom", "border-inline", "border-block",
  "border-inline-start", "border-inline-end", "border-block-start", "border-block-end",
  "border-start-start-radius", "border-start-end-radius",
  "border-end-start-radius", "border-end-end-radius",
  "text-align", "float", "clear", "direction", "unicode-bidi", "writing-mode",
  "background", "background-position", "background-position-x", "background-position-y",
  "transform", "translate", "color", "background-color", "display", "position",
  "font-size", "font-weight", "line-height", "letter-spacing", "text-indent",
  "overflow", "overflow-x", "overflow-y", "flex-direction", "justify-content",
  "align-items", "align-content", "gap", "order", "z-index", "opacity",
  "scroll-margin", "scroll-padding", "scroll-margin-inline", "scroll-padding-inline",
]);

const VALUE_RULES: Array<{
  property: string;
  values: Record<string, string>;
  message: (value: string) => string;
}> = [
  {
    property: "text-align",
    values: { left: "start", right: "end" },
    message: (v) => `text-align: ${v} pins alignment to a physical side.`,
  },
  {
    property: "float",
    values: { left: "inline-start", right: "inline-end" },
    message: (v) => `float: ${v} pins the float to a physical side.`,
  },
  {
    property: "clear",
    values: { left: "inline-start", right: "inline-end" },
    message: (v) => `clear: ${v} clears a physical side.`,
  },
];

/** Blank out comments, strings and url(...) while preserving offsets. */
function blankNonCode(input: string): string {
  const blank = (text: string) => text.replace(/[^\n]/g, " ");
  return input
    .replace(/\/\*[\s\S]*?\*\//g, blank)
    .replace(/url\([^)]*\)/gi, blank)
    .replace(/"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'/g, (match) =>
      match.length <= 2 ? match : match[0] + blank(match.slice(1, -1)) + match[match.length - 1],
    );
}

function splitValues(value: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = "";
  for (const ch of value) {
    if (ch === "(") depth += 1;
    if (ch === ")") depth -= 1;
    if (/\s/.test(ch) && depth === 0) {
      if (current) parts.push(current);
      current = "";
    } else {
      current += ch;
    }
  }
  if (current) parts.push(current);
  return parts;
}

export function checkCss(input: string, options: CheckOptions = {}): Finding[] {
  const findings: Finding[] = [];
  const allowed = new Set((options.allowPhysicalProperties ?? []).map((p) => p.toLowerCase()));
  const code = blankNonCode(input);
  const codeWithStrings = input.replace(/\/\*[\s\S]*?\*\//g, (text) =>
    text.replace(/[^\n]/g, " "),
  );

  const add = (
    ruleId: string,
    severity: Severity,
    index: number,
    length: number,
    message: string,
    suggestion: string,
    fix?: string,
  ) => {
    findings.push(
      makeFinding(input, {
        ruleId,
        severity,
        index,
        length,
        message,
        suggestion,
        source: "css",
        ...(fix !== undefined ? { fix } : {}),
      }),
    );
  };

  // [dir="rtl"] overrides that only flip physical properties are the
  // maintenance cost logical properties remove.
  for (const match of codeWithStrings.matchAll(/\[dir\s*=\s*["']?(rtl|ltr)["']?\][^{]*\{([^}]*)\}/gi)) {
    const body = match[2] ?? "";
    const physical = Object.keys(PHYSICAL_PROPERTIES).filter((prop) =>
      new RegExp(`(?:^|[;{])\\s*${prop}\\s*:`, "i").test(body),
    );
    if (physical.length === 0) continue;
    add(
      "dir-override",
      "info",
      match.index,
      match[0].indexOf("{"),
      `[dir="${(match[1] ?? "").toLowerCase()}"] override flips physical ${physical.length === 1 ? "property" : "properties"} (${physical.join(", ")}).`,
      "Replacing the base declarations with logical properties (margin-inline-start, inset-inline-end, …) usually deletes this override entirely.",
    );
  }

  // Main stylesheet text (strings blanked) plus style="…" attribute
  // values, whose contents the blanking above would otherwise hide.
  const segments: Array<{ text: string; offset: number }> = [{ text: code, offset: 0 }];
  for (const match of codeWithStrings.matchAll(/\bstyle\s*=\s*"([^"]*)"|\bstyle\s*=\s*'([^']*)'/g)) {
    const value = match[1] ?? match[2] ?? "";
    segments.push({ text: value, offset: match.index + match[0].indexOf(value) });
  }

  for (const segment of segments) {
   const declaration = /(?:^|[;{"'])\s*(--[a-z0-9-]+|[a-z-]+)\s*:\s*([^;{}]+)/gim;
   for (const match of segment.text.matchAll(declaration)) {
    const property = (match[1] ?? "").toLowerCase();
    if (property.startsWith("--") || !KNOWN_PROPERTIES.has(property)) continue;
    const rawValue = (match[2] ?? "").trim();
    const value = rawValue.replace(/!important\s*$/i, "").trim();
    const propertyIndex = segment.offset + match.index + match[0].indexOf(match[1] ?? property);
    const valueIndex = segment.offset + match.index + match[0].lastIndexOf(match[2] ?? value);

    const logical = PHYSICAL_PROPERTIES[property];
    if (logical && !allowed.has(property)) {
      add(
        "physical-property",
        "warning",
        propertyIndex,
        property.length,
        `"${property}" is a physical property: it stays on the same side in RTL, which is rarely what a mirrored layout wants.`,
        `Use "${logical}" so the spacing follows the writing direction. Keep "${property}" only if the side is physical by design (e.g. a map pin), and allowlist it.`,
        logical,
      );
      continue;
    }

    for (const rule of VALUE_RULES) {
      if (property !== rule.property) continue;
      const replacement = rule.values[value.toLowerCase()];
      if (replacement) {
        add(
          "physical-value",
          "info",
          valueIndex,
          value.length,
          rule.message(value.toLowerCase()),
          `Use "${property}: ${replacement}" so it follows the writing direction.`,
          replacement,
        );
      }
    }

    if (property === "direction" && /^(rtl|ltr)$/i.test(value)) {
      add(
        "css-direction",
        "info",
        propertyIndex,
        property.length,
        `direction: ${value.toLowerCase()} in CSS sets layout order but not the document semantics assistive technology and bidi text resolution read.`,
        `Prefer the dir="${value.toLowerCase()}" attribute in HTML; keep CSS direction only for isolated components that cannot set attributes.`,
      );
    }
    if (property === "unicode-bidi" && /^bidi-override$/i.test(value)) {
      add(
        "bidi-override",
        "warning",
        valueIndex,
        value.length,
        "unicode-bidi: bidi-override forces character order and breaks normal Arabic shaping/order expectations.",
        "Use unicode-bidi: isolate (or <bdi>) for embedded values instead of overriding the algorithm.",
        "isolate",
      );
    }
    if (
      (property === "background-position" || property === "background-position-x") &&
      /\b(left|right)\b/i.test(value)
    ) {
      add(
        "physical-value",
        "info",
        valueIndex,
        value.length,
        `${property}: ${value} anchors the background to a physical side; there is no widely supported logical equivalent yet.`,
        "Check the RTL rendering manually: either accept the physical anchor, use a percentage you flip under [dir=\"rtl\"], or position an element with inset-inline-start instead.",
      );
    }
    if (property === "transform" && /translateX\(\s*-?[\d.]+(px|rem|em|%)/i.test(value)) {
      const amount = /translateX\(\s*(-?[\d.]+(?:px|rem|em|%))/i.exec(value)?.[1] ?? "";
      if (parseFloat(amount) !== 0) {
        add(
          "physical-transform",
          "info",
          valueIndex,
          value.length,
          `transform: translateX(${amount}) moves along the physical X axis; slide-in/out animations usually need the opposite sign in RTL.`,
          'Drive the sign from direction, e.g. [dir="rtl"] { --slide: -1 } with translateX(calc(var(--slide) * …)), and test both directions.',
        );
      }
    }

    // Asymmetric shorthands encode left/right spacing positionally.
    if (
      ["margin", "padding", "inset", "border-width", "border-style", "border-color"].includes(property) &&
      !/var\(|calc\(/i.test(value)
    ) {
      const parts = splitValues(value);
      if (parts.length === 4 && parts[1] !== parts[3]) {
        const logicalName =
          property === "margin" || property === "padding" || property === "inset"
            ? `${property}-inline`
            : null;
        add(
          "asymmetric-shorthand",
          "info",
          propertyIndex,
          property.length,
          `${property}: ${value} gives different left (${parts[3]}) and right (${parts[1]}) values positionally; in RTL they do not swap.`,
          logicalName
            ? `Express the inline sides as ${logicalName}: ${parts[3]} ${parts[1]} (start, end) and the block sides separately.`
            : "Split into logical longhands (border-inline-start-width, …) so the inline sides follow direction.",
        );
      }
    }
    if (property === "border-radius" && !value.includes("/") && !/var\(|calc\(/i.test(value)) {
      const parts = splitValues(value);
      const corners =
        parts.length === 2
          ? [parts[0], parts[1], parts[0], parts[1]]
          : parts.length === 3
            ? [parts[0], parts[1], parts[2], parts[1]]
            : parts.length === 4
              ? parts
              : null;
      if (corners && (corners[0] !== corners[1] || corners[3] !== corners[2])) {
        add(
          "asymmetric-shorthand",
          "info",
          propertyIndex,
          property.length,
          `border-radius: ${value} rounds physical corners asymmetrically; the rounded side will not mirror in RTL.`,
          "Use logical corner longhands (border-start-start-radius, border-start-end-radius, …) if the rounding is meant to follow direction.",
        );
      }
    }
   }
  }

  return sortFindings(findings);
}

/**
 * Tailwind-style physical utility classes (ml-*, text-left, left-0, …)
 * in `class="…"` attributes, or in a bare class list with no braces.
 * Logical equivalents: ms-/me-, ps-/pe-, text-start/end,
 * float-start/end, start-/end-.
 */
const UTILITY_RULES: Array<{  pattern: RegExp;  replacement?: (token: string) => string;  suggestion?: string;}> = [
  { pattern: /^-?ml-/, replacement: (t) => t.replace("ml-", "ms-") },
  { pattern: /^-?mr-/, replacement: (t) => t.replace("mr-", "me-") },
  { pattern: /^-?pl-/, replacement: (t) => t.replace("pl-", "ps-") },
  { pattern: /^-?pr-/, replacement: (t) => t.replace("pr-", "pe-") },
  { pattern: /^text-left$/, replacement: () => "text-start" },
  { pattern: /^text-right$/, replacement: () => "text-end" },
  { pattern: /^float-left$/, replacement: () => "float-start" },
  { pattern: /^float-right$/, replacement: () => "float-end" },
  { pattern: /^-?left-/, replacement: (t) => t.replace("left-", "start-") },
  { pattern: /^-?right-/, replacement: (t) => t.replace("right-", "end-") },
  { pattern: /^border-l(?:-|$)/, replacement: (t) => t.replace("border-l", "border-s") },
  { pattern: /^border-r(?:-|$)/, replacement: (t) => t.replace("border-r", "border-e") },
  { pattern: /^rounded-l(?:-|$)/, replacement: (t) => t.replace("rounded-l", "rounded-s") },
  { pattern: /^rounded-r(?:-|$)/, replacement: (t) => t.replace("rounded-r", "rounded-e") }, { pattern: /^-?scroll-ml-/, replacement: (t) => t.replace("scroll-ml-", "scroll-ms-") }, { pattern: /^-?scroll-mr-/, replacement: (t) => t.replace("scroll-mr-", "scroll-me-") }, { pattern: /^clear-left$/, replacement: () => "clear-start" }, { pattern: /^clear-right$/, replacement: () => "clear-end" }, { pattern: /^-?space-x-/, suggestion: "space-x-* has no logical equivalent; use gap-* on a flex or grid parent so spacing follows the writing direction." }, { pattern: /^-?divide-x-/, suggestion: "divide-x-* draws physical dividers; check the divider side manually in RTL, or use gap-* with borders on items." }, { pattern: /^origin-(?:left|right)$/, suggestion: "transform-origin has no logical utility equivalent; verify the origin side manually in RTL." }, { pattern: /^bg-(?:left|right)$/, suggestion: "background-position has no logical utility equivalent; verify the position manually in RTL." },
];

export function checkUtilityClasses(input: string): Finding[] {
  const findings: Finding[] = [];
  const scopes: Array<{ text: string; offset: number }> = [];
  for (const match of input.matchAll(/\bclass(?:Name)?\s*=\s*"([^"]*)"|\bclass(?:Name)?\s*=\s*'([^']*)'/g)) {
    const value = match[1] ?? match[2] ?? "";
    scopes.push({ text: value, offset: match.index + match[0].indexOf(value) });
  }
  if (scopes.length === 0 && !input.includes("{")) {
    scopes.push({ text: input, offset: 0 });
  }

  for (const scope of scopes) {
    for (const match of scope.text.matchAll(/[^\s]+/g)) {
      const token = match[0];
      // Strip responsive/state variants (md:, hover:, rtl:) for matching.
      const base = token.split(":").pop() ?? token;
      const rule = UTILITY_RULES.find((r) => r.pattern.test(base));
      if (!rule) continue;
      const replacement = rule.replacement?.(base);
      const index = scope.offset + match.index + (token.length - base.length);
      findings.push(
        makeFinding(input, {
          ruleId: "physical-utility-class",
          severity: "info",
          index,
          length: base.length,
          message: `Utility class "${base}" is physical: it targets the same side in RTL.`,
          suggestion: rule.suggestion ?? `Use the logical equivalent "${replacement}" so it follows the writing direction.`,
          ...(replacement ? { fix: replacement } : {}),
          source: "classes",
        }),
      );
    }
  }
  return sortFindings(findings);
}
