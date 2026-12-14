import { describe, expect, it } from "vitest";
import { check, checkCss, checkUtilityClasses, summarize } from "../src/index.js";

const ruleIds = (input: string, options?: Parameters<typeof checkCss>[1]) =>
  checkCss(input, options).map((f) => f.ruleId);

describe("checkCss physical properties", () => {
  it("flags margin/padding sides with the logical replacement", () => {
    const findings = checkCss(".card { margin-left: 16px; padding-right: 8px; }");
    expect(findings).toHaveLength(2);
    expect(findings[0]?.ruleId).toBe("physical-property");
    expect(findings[0]?.severity).toBe("warning");
    expect(findings[0]?.fix).toBe("margin-inline-start");
    expect(findings[1]?.fix).toBe("padding-inline-end");
  });

  it("flags positioning and border sides", () => {
    const css = ".x { left: 0; border-right: 1px solid red; border-top-left-radius: 4px; }";
    const fixes = checkCss(css).map((f) => f.fix);
    expect(fixes).toEqual(["inset-inline-start", "border-inline-end", "border-start-start-radius"]);
  });

  it("accepts logical properties", () => {
    const css =
      ".card { margin-inline-start: 16px; padding-inline: 8px 12px; inset-inline-end: 0; text-align: start; border-start-start-radius: 4px; }";
    expect(checkCss(css)).toEqual([]);
  });

  it("respects the allowlist", () => {
    const css = ".pin { left: 10px; margin-left: 4px; }";
    const findings = checkCss(css, { allowPhysicalProperties: ["left"] });
    expect(findings).toHaveLength(1);
    expect(findings[0]?.fix).toBe("margin-inline-start");
  });

  it("works on inline styles without braces", () => {
    expect(ruleIds("margin-left: 8px; color: red")).toContain("physical-property");
  });

  it("does not read selectors or pseudo-classes as declarations", () => {
    expect(checkCss("a:hover { color: red; }")).toEqual([]);
    expect(checkCss("@media (min-width: 600px) { .x { color: red; } }")).toEqual([]);
  });

  it("ignores comments, strings and url() contents", () => {
    const css =
      '/* margin-left: 1px; */ .x { content: "margin-left: 2px"; background: url(left.png); color: red; }';
    expect(checkCss(css)).toEqual([]);
  });

  it("ignores custom properties", () => {
    expect(checkCss(":root { --left-offset: 4px; } .x { margin-inline-start: var(--left-offset); }")).toEqual([]);
  });
});

describe("checkCss values and shorthands", () => {
  it("flags physical text-align/float/clear values", () => {
    const findings = checkCss(".x { text-align: left; float: right; clear: left; }");
    expect(findings.map((f) => f.fix)).toEqual(["start", "inline-end", "inline-start"]);
    expect(findings.every((f) => f.severity === "info")).toBe(true);
  });

  it("accepts logical alignment values", () => {
    expect(checkCss(".x { text-align: end; float: inline-start; }")).toEqual([]);
  });

  it("flags asymmetric four-value shorthands", () => {
    expect(ruleIds(".x { margin: 0 8px 0 16px; }")).toContain("asymmetric-shorthand");
    expect(ruleIds(".x { padding: 4px 8px 4px 8px; }")).not.toContain("asymmetric-shorthand");
    expect(ruleIds(".x { margin: 0 auto; }")).not.toContain("asymmetric-shorthand");
  });

  it("does not guess at var()/calc() shorthands", () => {
    expect(ruleIds(".x { margin: 0 var(--a) 0 var(--b); }")).not.toContain("asymmetric-shorthand");
  });

  it("flags asymmetric border-radius", () => {
    expect(ruleIds(".x { border-radius: 8px 0 0 8px; }")).toContain("asymmetric-shorthand");
    expect(checkCss(".x { border-radius: 8px; }")).toEqual([]);
  });

  it("notes CSS direction and bidi-override", () => {
    expect(ruleIds(".x { direction: rtl; }")).toContain("css-direction");
    const override = checkCss(".x { unicode-bidi: bidi-override; }");
    expect(override[0]?.ruleId).toBe("bidi-override");
    expect(override[0]?.severity).toBe("warning");
    expect(checkCss(".x { unicode-bidi: isolate; }")).toEqual([]);
  });

  it("notes physical background-position and translateX", () => {
    expect(ruleIds(".x { background-position: left center; }")).toContain("physical-value");
    expect(ruleIds(".x { transform: translateX(-100%); }")).toContain("physical-transform");
    expect(checkCss(".x { transform: translateX(0); }")).toEqual([]);
  });

  it("notes [dir=rtl] overrides that flip physical properties", () => {
    const css = ".x { margin-left: 8px; } [dir='rtl'] .x { margin-left: 0; margin-right: 8px; }";
    expect(ruleIds(css)).toContain("dir-override");
    const logical = ".x { margin-inline-start: 8px; }";
    expect(ruleIds(logical)).not.toContain("dir-override");
  });
});

describe("checkUtilityClasses", () => {
  it("flags physical utilities in class attributes", () => {
    const findings = checkUtilityClasses('<div class="ml-4 pr-2 text-left">x</div>');
    expect(findings.map((f) => f.fix)).toEqual(["ms-4", "pe-2", "text-start"]);
    expect(findings[0]?.source).toBe("classes");
  });

  it("handles variants and negative utilities", () => {
    const findings = checkUtilityClasses('<div class="md:-mr-2 hover:float-right left-0">x</div>');
    expect(findings.map((f) => f.fix)).toEqual(["-me-2", "float-end", "start-0"]);
  });

  it("accepts logical utilities", () => {
    expect(checkUtilityClasses('<div class="ms-4 pe-2 text-start start-0 scroll-ms-4 clear-start">x</div>')).toEqual([]); }); it("flags scroll margins and clear utilities with logical fixes", () => { const findings = checkUtilityClasses('<div class="scroll-ml-4 scroll-mr-2 clear-left clear-right">x</div>'); expect(findings.map((f) => f.fix)).toEqual(["scroll-ms-4", "scroll-me-2", "clear-start", "clear-end"]); }); it("warns without a fix where no logical utility exists", () => { const findings = checkUtilityClasses('<div class="space-x-4 divide-x-2 origin-left bg-right">x</div>'); expect(findings).toHaveLength(4); expect(findings.every((f) => f.fix === undefined)).toBe(true); expect(findings[0]?.suggestion).toContain("gap-*");   });    it("flags scroll margins and clear utilities with logical fixes", () => {     const findings = checkUtilityClasses('<div class="scroll-ml-4 scroll-mr-2 clear-left clear-right">x</div>');     expect(findings.map((f) => f.fix)).toEqual(["scroll-ms-4", "scroll-me-2", "clear-start", "clear-end"]);   });    it("warns without a fix where no logical utility exists", () => {     const findings = checkUtilityClasses('<div class="space-x-4 divide-x-2 origin-left bg-right">x</div>');     expect(findings).toHaveLength(4);     expect(findings.every((f) => f.fix === undefined)).toBe(true);     expect(findings[0]?.suggestion).toContain("gap-*");
  });

  it("scans a bare class list but not a stylesheet", () => {
    expect(checkUtilityClasses("ml-4 text-right").map((f) => f.fix)).toEqual(["ms-4", "text-end"]);
    expect(checkUtilityClasses(".ml-4 { margin-left: 1rem; }")).toEqual([]);
  });
});

describe("check() and summarize()", () => {
  it("combines text, CSS and class checks for HTML snippets", () => {
    const html =
      '<div class="ml-4" style="margin-left: 8px">راجع https://example.com للمزيد من التفاصيل</div>';
    const findings = check(html);
    const ids = findings.map((f) => f.ruleId);
    expect(ids).toContain("physical-utility-class");
    expect(ids).toContain("physical-property");
    expect(ids).toContain("unisolated-url");
  });

  it("summarises by severity", () => {
    const findings = checkCss(".x { margin-left: 1px; text-align: left; }");
    expect(summarize(findings)).toEqual({ error: 0, warning: 1, info: 1, total: 2 });
    expect(summarize([])).toEqual({ error: 0, warning: 0, info: 0, total: 0 });
  });
});
