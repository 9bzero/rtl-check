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

import { readFile } from "node:fs/promises";
import { checkCss, checkUtilityClasses } from "./css.js";
import { checkText } from "./text.js";
import { checkAiOutput } from "./ai-output.js";
import { sortFindings, type CheckOptions, type Finding } from "./types.js";

export const VERSION = "0.1.0";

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
  --json                 Print findings as JSON
  --help                 Show this help
  --version              Show version

With no files (or "-"), input is read from stdin.
Exit codes: 0 clean, 1 warning/error findings, 2 usage or I/O error.
`;

export interface CliIo {
  readFile: (path: string) => Promise<string>;
  readStdin: () => Promise<string>;
  write: (text: string) => void;
  writeError: (text: string) => void;
}

const defaultIo: CliIo = {
  readFile: (path) => readFile(path, "utf8"),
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
  options: CheckOptions;
}

function parseArgs(argv: string[]): ParsedArgs | { error: string } {
  const parsed: ParsedArgs = { files: [], mode: "auto", json: false, aiOutput: false, options: {} };
  const allow: string[] = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i] ?? "";
    const next = (): string | undefined => argv[(i += 1)];
    if (arg === "--css") parsed.mode = "css";
    else if (arg === "--text") parsed.mode = "text";
    else if (arg === "--json") parsed.json = true;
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
    const findings = findingsFor(name, content, parsed);
    report.push({ file: name === "-" ? "<stdin>" : name, findings });
    if (findings.some((f) => f.severity === "error" || f.severity === "warning")) worst = 1;
  }

  if (parsed.json) {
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
