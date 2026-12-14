import { describe, expect, it } from "vitest";
import { checkAiOutput } from "../src/ai-output.js";

const ids = (text: string, opts = {}) => checkAiOutput(text, opts).map((f) => f.ruleId);

describe("checkAiOutput", () => {
  it("flags unfilled placeholders", () => {
    expect(ids("مرحبا {{name}}، أهلا بك في [اسم الشركة]")).toContain("ai-placeholder");
  });

  it("flags inline code and markdown links inside Arabic prose", () => {
    const found = ids("شغّل الأمر `npm test` ثم افتح [الموقع](https://example.com) الآن");
    expect(found).toContain("ai-inline-code");
    expect(found).toContain("ai-markdown-link");
  });

  it("does not flag inline code inside a fenced block, but notes the fence", () => {
    const text = "هذا شرح بالعربية عن الكود وكيفية تشغيله خطوة بخطوة\n\n```js\nconst x = `hi`;\n```\n";
    const found = ids(text);
    expect(found).toContain("ai-code-fence");
    expect(found).not.toContain("ai-inline-code");
  });

  it("flags English-only headings and numbered Arabic lists", () => {
    const text = "# Introduction\n\nهذا نص عربي طويل يشرح الموضوع بالتفصيل الكافي للقارئ\n\n1. الخطوة الأولى\n2. الخطوة الثانية\n";
    const found = ids(text);
    expect(found).toContain("ai-english-heading");
    expect(found).toContain("ai-numbered-list");
  });

  it("flags mixed table rows and trailing Latin ellipsis", () => {
    const text = "| الاسم | Score |\n|---|---|\n| أحمد | 90 |\n\nوانتهى الشرح هنا...\n";
    const found = ids(text);
    expect(found).toContain("ai-table-row");
    expect(found).toContain("ai-trailing-ellipsis");
  });

  it("clean Arabic prose produces no findings", () => {
    expect(checkAiOutput("هذا نص عربي نظيف تماما. لا توجد فيه أي مشاكل؟")).toEqual([]);
  });

  it("can merge general text checks", () => {
    const found = ids("زر https://example.com للمزيد من المعلومات هنا", { includeTextChecks: true });
    expect(found).toContain("unisolated-url");
  });

  it("findings carry source ai-output", () => {
    const [finding] = checkAiOutput("مرحبا {{name}}");
    expect(finding?.source).toBe("ai-output");
  });
});
