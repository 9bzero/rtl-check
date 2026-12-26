import {
  analyzeText,
  checkCss,
  checkText,
  checkUtilityClasses,
  fixCss,
  fixText,
  summarize,
  type CheckOptions,
  type Finding,
} from "../src/index.js";

const PROBLEM_TEXT = [
  "React مكتبة لبناء الواجهات، راجع https://example.com/docs، أو راسلنا على support@example.com",
  "لديك ٥ رسائل و 3 إشعارات, والخصم 50% اليوم؟",
  ".هذا سطر أخير فيه (قوس غير مغلق",
].join("\n");

const PROBLEM_CSS = [
  ".card {",
  "  margin-left: 16px;",
  "  padding: 12px 8px 12px 20px;",
  "  text-align: left;",
  "  border-top-left-radius: 12px;",
  "}",
  '[dir="rtl"] .card { margin-left: 0; margin-right: 16px; }',
].join("\n");

const CLEAN_TEXT = "مرحبا بالعالم، كيف حالك؟ لديك خمس رسائل جديدة اليوم، والخصم ٥٠٪ على كل شيء.";

const CLEAN_CSS = [
  ".card {",
  "  margin-inline-start: 16px;",
  "  padding-inline: 20px 8px;",
  "  text-align: start;",
  "  border-start-start-radius: 12px;",
  "}",
].join("\n");

function el<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`missing #${id}`);
  return node as T;
}

const textInput = el<HTMLTextAreaElement>("text-input");
const cssInput = el<HTMLTextAreaElement>("css-input");
const directionSelect = el<HTMLSelectElement>("direction-select");
const numeralsSelect = el<HTMLSelectElement>("numerals-select");

function currentOptions(): CheckOptions {
  return {
    direction: directionSelect.value as NonNullable<CheckOptions["direction"]>,
    numeralStyle: numeralsSelect.value as NonNullable<CheckOptions["numeralStyle"]>,
  };
}

const SEVERITY_LABEL: Record<Finding["severity"], string> = {
  error: "خطأ",
  warning: "تحذير",
  info: "ملاحظة",
};

/** Render findings with textContent only — user input is never HTML. */
function renderFindings(list: HTMLUListElement, cleanNote: HTMLElement, findings: Finding[]): void {
  const items = findings.map((finding) => {
    const item = document.createElement("li");

    const badge = document.createElement("span");
    badge.className = `badge ${finding.severity}`;
    badge.textContent = SEVERITY_LABEL[finding.severity];

    const rule = document.createElement("span");
    rule.className = "rule";
    rule.dir = "ltr";
    rule.textContent = finding.ruleId;

    const position = document.createElement("span");
    position.className = "pos";
    position.textContent = ` — سطر ${finding.line}، عمود ${finding.column}`;

    const message = document.createElement("div");
    message.dir = "ltr";
    message.style.textAlign = "left";
    message.textContent = finding.message;

    const suggestion = document.createElement("div");
    suggestion.className = "suggestion";
    suggestion.dir = "ltr";
    suggestion.style.textAlign = "left";
    suggestion.textContent = `↳ ${finding.suggestion}`;

    const excerpt = document.createElement("code");
    excerpt.className = "excerpt";
    excerpt.textContent = finding.excerpt;

    item.append(badge, rule, position, message, suggestion, excerpt);
    return item;
  });
  list.replaceChildren(...items);
  cleanNote.hidden = findings.length > 0;
}

function summaryText(findings: Finding[]): string {
  const summary = summarize(findings);
  if (summary.total === 0) return "لا ملاحظات.";
  return `${summary.error} خطأ · ${summary.warning} تحذير · ${summary.info} ملاحظة`;
}

/**
 * Apply the CSS declarations to the demo chips so physical vs logical
 * properties are visible in both preview directions. Only plain
 * property:value pairs are applied, via setProperty.
 */
function applyCssToChips(css: string): void {
  const declarations: Array<[string, string]> = [];
  for (const match of css.matchAll(/(?:^|[;{])\s*([a-z-]+)\s*:\s*([^;{}]+)/gim)) {
    const property = (match[1] ?? "").toLowerCase();
    const value = (match[2] ?? "").trim().replace(/!important\s*$/i, "");
    if (!/^[a-z-]+$/.test(property)) continue;
    if (/url\(|expression|javascript:/i.test(value)) continue;
    declarations.push([property, value]);
  }
  for (const chip of [el("chip-rtl"), el("chip-ltr")]) {
    chip.removeAttribute("style");
    for (const [property, value] of declarations) {
      chip.style.setProperty(property, value);
    }
  }
}

function update(): void {
  const options = currentOptions();
  const text = textInput.value;
  const css = cssInput.value;

  const textFindings = [...checkText(text, options), ...checkUtilityClasses(text)];
  const cssFindings = [...checkCss(css, options), ...checkUtilityClasses(css)];

  const analysis = analyzeText(text);
  const directionLabel =
    analysis.direction === "rtl" ? "RTL" : analysis.direction === "ltr" ? "LTR" : "محايد";
  el("text-summary").textContent =
    `الاتجاه الغالب: ${directionLabel} · ${analysis.paragraphs.length} فقرة · ${summaryText(textFindings)}`;
  el("css-summary").textContent = summaryText(cssFindings);

  renderFindings(el("text-findings"), el("text-clean"), textFindings);
  renderFindings(el("css-findings"), el("css-clean"), cssFindings);

  el("preview-rtl").textContent = text;
  el("preview-ltr").textContent = text;
  applyCssToChips(css);
}

function loadSample(text: string, css: string): void {
  textInput.value = text;
  cssInput.value = css;
  update();
}

textInput.addEventListener("input", update);
cssInput.addEventListener("input", update);
directionSelect.addEventListener("change", update);
numeralsSelect.addEventListener("change", update);
el("sample-problem").addEventListener("click", () => loadSample(PROBLEM_TEXT, PROBLEM_CSS));
el("sample-clean").addEventListener("click", () => loadSample(CLEAN_TEXT, CLEAN_CSS));
el("apply-fixes").addEventListener("click", () => {
  textInput.value = fixText(textInput.value, currentOptions()).output;
  cssInput.value = fixCss(cssInput.value, currentOptions()).output;
  update();
});

loadSample(PROBLEM_TEXT, PROBLEM_CSS);
