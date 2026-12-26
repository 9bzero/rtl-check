#!/usr/bin/env node
/**
 * rtl-check CLI.
 *
 *   rtl-check [options] [file …]
 *
 * Reads files (or stdin when no file / "-") and prints findings as
 * `file:line:column  severity  rule-id  message`.
 * Exit codes: 0 = no warning/error findings, 1 = findings at warning
 * or above, 2 = usage or I/O error.
 *
 * .css/.scss/.less files get the CSS + utility-class checks; everything
 * else gets the text + utility-class checks. --css / --text force a mode.
 */

import { readFile, writeFile } from "node:fs/promises";
import { checkCss, checkUtilityClasses } from "./css.js";
import { checkText } from "./text.js";
import { checkAiOutput } from "./ai-output.js";
import { sortFindings, type CheckOptions, type Finding, type Severity } from "./types.js";
import { applyFixes } from "./fix.js";
import { toSarif } from "./sarif.js";

export const VERSION = "0.2.0";

const HELP = `rtl-check ${VERSION} — Arabic/BiDi checks for text and CSS

Usage:
  rtl-check [options] [file …]

Options:
  --css                  Treat input as CSS (default for .css/.scss/.less)
  --text                 Treat input as text (default otherwise)
  --ai-output            Also lint Arabic AI/LLM output (Markdown, placeholders, headings)
  --direction <dir>      auto (default), rtl, or ltr
  --numerals <style>     any (default), western, or arabic
  --allow <property>     Allow a physical CSS property (repeatable)
  --json                 Print findings as JSON (same as --format json)
  --format <fmt>         text (default), json, or sarif (code scanning)
  --fix                  Apply safe fixes in place (files only): physical
                         CSS/utility classes, bidi isolation of LTR values
  --fail-on <severity>   error, warning (default), info, or never
  --help                 Show this help
  --version              Show version

With no files (or "-"), input is read from stdin.
Exit codes: 0 clean, 1 warning/error findings, 2 usage or I/O error.
`;

export interface CliIo {
  readFile: (path: string) => Promise<string>;
  writeFile?: (path: string, content: string) => Promise<void>;
  readStdin: () => Promise<string>;
  write: (text: string) => void;
  writeError: (text: string) => void;
}

const defaultIo: CliIo = {
  readFile: (path) => readFile(path, "utf8"),
  writeFile: (path, content) => writeFile(path, content, "utf8"),
  readStdin: async () => {
    const chunks: Buffer[] = [];
    for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
    return Buffer.concat(chunks).toString("utf8");
  },
  write: (text) => process.stdout.write(text),
  writeError: (text) => process.stderr.write(text),
};

interface ParsedArgs {
  files: string[];
  mode: "auto" | "css" | "text";
  aiOutput: boolean;
  json: boolean;
  format: "text" | "json" | "sarif";
  fix: boolean;
  failOn: Severity | "never";
  options: CheckOptions;
}

function parseArgs(argv: string[]): ParsedArgs | { error: string } {
  const parsed: ParsedArgs = { files: [], mode: "auto", json: false, aiOutput: false, format: "text", fix: false, failOn: "warning", options: {} };
  const allow: string[] = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i] ?? "";
    const next = (): string | undefined => argv[(i += 1)];
    if (arg === "--css") parsed.mode = "css";
    else if (arg === "--text") parsed.mode = "text";
    else if (arg === "--json") { parsed.json = true; parsed.format = "json"; }
    else if (arg === "--fix") parsed.fix = true;
    else if (arg === "--format") {
      const value = next();
      if (value !== "text" && value !== "json" && value !== "sarif") {
        return { error: `--format expects text, json, or sarif (got "${value ?? ""}")` };
      }
      parsed.format = value;
    } else if (arg === "--fail-on") {
      const value = next();
      if (value !== "error" && value !== "warning" && value !== "info" && value !== "never") {
        return { error: `--fail-on expects error, warning, info, or never (got "${value ?? ""}")` };
      }
      parsed.failOn = value;
    }
    else if (arg === "--ai-output") parsed.aiOutput = true;
    else if (arg === "--direction") {
      const value = next();
      if (value !== "auto" && value !== "rtl" && value !== "ltr") {
        return { error: `--direction expects auto, rtl, or ltr (got "${value ?? ""}")` };
      }
      parsed.options.direction = value;
    } else if (arg === "--numerals") {
      const value = next();
      if (value !== "any" && value !== "western" && value !== "arabic") {
        return { error: `--numerals expects any, western, or arabic (got "${value ?? ""}")` };
      }
      parsed.options.numeralStyle = value;
    } else if (arg === "--allow") {
      const value = next();
      if (!value) return { error: "--allow expects a CSS property name" };
      allow.push(value);
    } else if (arg.startsWith("--")) {
      return { error: `unknown option "${arg}"` };
    } else {
      parsed.files.push(arg);
    }
  }
  if (allow.length > 0) parsed.options.allowPhysicalProperties = allow;
  return parsed;
}

function findingsFor(name: string, content: string, parsed: ParsedArgs): Finding[] {
  const mode =
    parsed.mode !== "auto" ? parsed.mode : /\.(css|scss|less)$/i.test(name) ? "css" : "text";
  const findings =
    mode === "css"
      ? [...checkCss(content, parsed.options), ...checkUtilityClasses(content)]
      : [...checkText(content, parsed.options), ...(parsed.aiOutput ? checkAiOutput(content, parsed.options) : []), ...checkUtilityClasses(content)];
  return sortFindings(findings);
}

export async function runCli(argv: string[], io: CliIo = defaultIo): Promise<number> {
  if (argv.includes("--help") || argv.includes("-h")) {
    io.write(HELP);
    return 0;
  }
  if (argv.includes("--version") || argv.includes("-v")) {
    io.write(`${VERSION}\n`);
    return 0;
  }
  const parsed = parseArgs(argv);
  if ("error" in parsed) {
    io.writeError(`rtl-check: ${parsed.error}\n\n${HELP}`);
    return 2;
  }

  if (parsed.fix && parsed.files.length === 0) {
    io.writeError("rtl-check: --fix needs file arguments (it rewrites files in place)\n");
    return 2;
  }
  const inputs = parsed.files.length > 0 ? parsed.files : ["-"];
  const report: Array<{ file: string; findings: Finding[] }> = [];
  let worst = 0;

  for (const name of inputs) {
    let content: string;
    try {
      content = name === "-" ? await io.readStdin() : await io.readFile(name);
    } catch (error) {
      io.writeError(`rtl-check: cannot read ${name}: ${(error as Error).message}\n`);
      return 2;
    }
    let findings = findingsFor(name, content, parsed);
    if (parsed.fix) {
      const fixed = applyFixes(content, findings);
      if (fixed.applied.length > 0) {
        if (!io.writeFile) { io.writeError("rtl-check: --fix is not available in this environment\n"); return 2; }
        await io.writeFile(name, fixed.output);
        io.write(`${name}: applied ${fixed.applied.length} safe fix(es)\n`);
        findings = findingsFor(name, fixed.output, parsed);
      }
    }
    report.push({ file: name === "-" ? "<stdin>" : name, findings });
    const rank: Record<Severity, number> = { error: 0, warning: 1, info: 2 };
    if (parsed.failOn !== "never" && findings.some((f) => rank[f.severity] <= rank[parsed.failOn as Severity])) worst = 1;
  }

  if (parsed.format === "sarif") {
    io.write(`${JSON.stringify(toSarif(report, VERSION), null, 2)}\n`);
  } else if (parsed.format === "json") {
    io.write(`${JSON.stringify(report, null, 2)}\n`);
  } else {
    for (const { file, findings } of report) {
      for (const finding of findings) {
        io.write(
          `${file}:${finding.line}:${finding.column}  ${finding.severity.padEnd(7)} ${finding.ruleId}  ${finding.message}\n` +
            `    ↳ ${finding.suggestion}\n`,
        );
      }
      if (findings.length === 0) io.write(`${file}: no findings\n`);
    }
  }
  return worst;
}

const invokedAsScript = /(?:^|[/\\])cli\.(?:js|ts)$/.test(process.argv[1] ?? "");
if (invokedAsScript) {
  runCli(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (error: unknown) => {
      process.stderr.write(`rtl-check: ${(error as Error).message}\n`);
      process.exitCode = 2;
    },
  );
}
