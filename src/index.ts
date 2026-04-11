import type {
  LanguagePlugin,
  PluginContext,
  EditResult,
  CompletionItem,
} from "@jano-editor/plugin-types";

interface Diagnostic {
  line: number;
  col: number;
  endCol?: number;
  severity: "error" | "warning" | "info";
  message: string;
}

const keywords = ["true", "false", "null"];

// common package.json keys
const packageJsonKeys: CompletionItem[] = [
  { label: "name", kind: "property", detail: "pkg" },
  { label: "version", kind: "property", detail: "pkg" },
  { label: "description", kind: "property", detail: "pkg" },
  { label: "main", kind: "property", detail: "pkg" },
  { label: "type", kind: "property", detail: "pkg" },
  { label: "scripts", kind: "property", detail: "pkg" },
  { label: "dependencies", kind: "property", detail: "pkg" },
  { label: "devDependencies", kind: "property", detail: "pkg" },
  { label: "peerDependencies", kind: "property", detail: "pkg" },
  { label: "private", kind: "property", detail: "pkg" },
  { label: "license", kind: "property", detail: "pkg" },
  { label: "author", kind: "property", detail: "pkg" },
  { label: "repository", kind: "property", detail: "pkg" },
  { label: "homepage", kind: "property", detail: "pkg" },
  { label: "keywords", kind: "property", detail: "pkg" },
  { label: "files", kind: "property", detail: "pkg" },
  { label: "bin", kind: "property", detail: "pkg" },
  { label: "exports", kind: "property", detail: "pkg" },
  { label: "engines", kind: "property", detail: "pkg" },
];

// common tsconfig.json keys
const tsconfigKeys: CompletionItem[] = [
  { label: "compilerOptions", kind: "property", detail: "ts" },
  { label: "include", kind: "property", detail: "ts" },
  { label: "exclude", kind: "property", detail: "ts" },
  { label: "extends", kind: "property", detail: "ts" },
  { label: "target", kind: "property", detail: "ts" },
  { label: "module", kind: "property", detail: "ts" },
  { label: "strict", kind: "property", detail: "ts" },
  { label: "outDir", kind: "property", detail: "ts" },
  { label: "rootDir", kind: "property", detail: "ts" },
  { label: "declaration", kind: "property", detail: "ts" },
  { label: "esModuleInterop", kind: "property", detail: "ts" },
  { label: "skipLibCheck", kind: "property", detail: "ts" },
  { label: "moduleResolution", kind: "property", detail: "ts" },
];

const plugin: LanguagePlugin = {
  name: "JSON",
  extensions: [".json", ".jsonc"],
  highlight: {
    keywords,
    patterns: {
      comment: /\/\/.*$|\/\*[\s\S]*?\*\//gm,
      string: /"(?:[^"\\]|\\.)*"/g,
      number: /-?\b\d+\.?\d*(?:e[+-]?\d+)?\b/gi,
      property: /"(?:[^"\\]|\\.)*"(?=\s*:)/g,
    },
  },

  onCursorAction(ctx: PluginContext): EditResult | null {
    if (!ctx.action) return null;

    const cursor = ctx.action.cursor;
    const curLine = cursor.position.line;
    const tabSize = ctx.settings.tabSize;

    // auto-dedent when typing } or ]
    if (ctx.action.type === "char" && (ctx.action.char === "}" || ctx.action.char === "]")) {
      const line = ctx.lines[curLine];
      // only dedent if line is just whitespace + the bracket
      if (/^\s+[\}\]]$/.test(line)) {
        // find matching indent: scan upward for the opening bracket
        let depth = 1;
        for (let i = curLine - 1; i >= 0; i--) {
          const trimmed = ctx.lines[i].trim();
          for (let j = trimmed.length - 1; j >= 0; j--) {
            if (trimmed[j] === "}" || trimmed[j] === "]") depth++;
            if (trimmed[j] === "{" || trimmed[j] === "[") depth--;
            if (depth === 0) {
              const openMatch = ctx.lines[i].match(/^(\s*)/);
              const openIndent = openMatch ? openMatch[1] : "";
              return {
                edits: [{
                  range: { start: { line: curLine, col: 0 }, end: { line: curLine, col: line.length } },
                  text: openIndent + ctx.action.char,
                }],
                cursors: [{ position: { line: curLine, col: openIndent.length + 1 }, anchor: null }],
              };
            }
          }
        }
      }
      return null;
    }

    // auto-indent on newline
    if (ctx.action.type !== "newline") return null;

    const prevLine = curLine > 0 ? ctx.lines[curLine - 1] : "";
    const currentLine = ctx.lines[curLine] || "";
    const prevTrimmed = prevLine.trimEnd();

    const match = prevLine.match(/^(\s*)/);
    let indent = match ? match[1] : "";

    if (prevTrimmed.endsWith("{") || prevTrimmed.endsWith("[")) {
      indent += " ".repeat(tabSize);

      const currentTrimmed = currentLine.trim();
      if (currentTrimmed === "}" || currentTrimmed === "]") {
        const closingIndent = indent.substring(tabSize);
        return {
          edits: [
            { range: { start: { line: curLine, col: 0 }, end: { line: curLine, col: 0 } }, text: indent },
            {
              range: {
                start: { line: curLine, col: indent.length },
                end: { line: curLine, col: indent.length + currentTrimmed.length },
              },
              text: `\n${closingIndent}${currentTrimmed}`,
            },
          ],
          cursors: [{ position: { line: curLine, col: indent.length }, anchor: null }],
        };
      }
    }

    if (indent.length === 0) return null;

    return {
      edits: [{
        range: { start: { line: curLine, col: 0 }, end: { line: curLine, col: 0 } },
        text: indent,
      }],
      cursors: [{ position: { line: curLine, col: indent.length }, anchor: null }],
    };
  },

  onComplete(ctx: PluginContext): CompletionItem[] | null {
    const items: CompletionItem[] = [];
    const seen = new Set<string>();

    // detect file type from name
    const isPackageJson = ctx.fileName === "package.json";
    const isTsconfig = ctx.fileName.startsWith("tsconfig");

    if (isPackageJson) {
      for (const item of packageJsonKeys) {
        if (!seen.has(item.label)) {
          seen.add(item.label);
          items.push(item);
        }
      }
    }
    if (isTsconfig) {
      for (const item of tsconfigKeys) {
        if (!seen.has(item.label)) {
          seen.add(item.label);
          items.push(item);
        }
      }
    }

    // collect existing keys from the file as completion candidates
    for (const line of ctx.lines) {
      const keyMatch = line.match(/^\s*"([^"]+)"\s*:/);
      if (keyMatch && !seen.has(keyMatch[1])) {
        seen.add(keyMatch[1]);
        items.push({ label: keyMatch[1], kind: "property" });
      }
    }

    // keywords
    for (const kw of keywords) {
      if (!seen.has(kw)) {
        items.push({ label: kw, kind: "keyword" });
      }
    }

    return items.length > 0 ? items : null;
  },

  onFormat(ctx: PluginContext): EditResult | null {
    const raw = ctx.lines.join("\n");
    const tabSize = ctx.settings.tabSize;
    try {
      const parsed = JSON.parse(raw);
      const formatted = JSON.stringify(parsed, null, tabSize);
      return {
        replaceAll: formatted.split("\n"),
        cursors: [{ position: ctx.cursors[0].position, anchor: null }],
      };
    } catch {
      return formatByBrackets(ctx);
    }
  },

  onValidate(lines: readonly string[]): Diagnostic[] {
    const diagnostics: Diagnostic[] = [];
    const raw = lines.join("\n");

    try {
      JSON.parse(raw);
    } catch (err) {
      if (err instanceof SyntaxError) {
        const posMatch = err.message.match(/position\s+(\d+)/i);
        const lineColMatch = err.message.match(/line\s+(\d+)\s+column\s+(\d+)/i);

        if (lineColMatch) {
          diagnostics.push({
            line: parseInt(lineColMatch[1], 10) - 1,
            col: parseInt(lineColMatch[2], 10) - 1,
            severity: "error",
            message: err.message.split(" at ")[0] || err.message,
          });
        } else if (posMatch) {
          const pos = parseInt(posMatch[1], 10);
          let charCount = 0;
          for (let i = 0; i < lines.length; i++) {
            if (charCount + lines[i].length + 1 > pos) {
              diagnostics.push({
                line: i,
                col: pos - charCount,
                severity: "error",
                message: err.message.split(" at ")[0] || err.message,
              });
              break;
            }
            charCount += lines[i].length + 1;
          }
        } else {
          diagnostics.push({ line: 0, col: 0, severity: "error", message: err.message });
        }
      }
    }

    for (let i = 0; i < lines.length; i++) {
      const trimmed = lines[i].trim();

      if (trimmed === "," && i + 1 < lines.length) {
        const nextTrimmed = lines[i + 1].trim();
        if (nextTrimmed.startsWith("}") || nextTrimmed.startsWith("]")) {
          diagnostics.push({
            line: i,
            col: lines[i].indexOf(","),
            severity: "warning",
            message: "Trailing comma",
          });
        }
      }

      if (trimmed.endsWith(",") && i + 1 < lines.length) {
        const nextTrimmed = lines[i + 1].trim();
        if (nextTrimmed === "}" || nextTrimmed === "]" || nextTrimmed === "}," || nextTrimmed === "],") {
          diagnostics.push({
            line: i,
            col: lines[i].lastIndexOf(","),
            severity: "warning",
            message: "Trailing comma before closing bracket",
          });
        }
      }
    }

    return diagnostics;
  },
};

function formatByBrackets(ctx: PluginContext): EditResult | null {
  const formatted: string[] = [];
  const tabSize = ctx.settings.tabSize;
  let depth = 0;

  for (const rawLine of ctx.lines) {
    const trimmed = rawLine.trim();
    if (trimmed === "") continue;

    const tokens = tokenizeLine(trimmed);

    for (const token of tokens) {
      const t = token.trim();
      if (t === "") continue;

      const startsWithClose = /^[\]\}]/.test(t);
      if (startsWithClose) depth = Math.max(0, depth - 1);

      formatted.push(" ".repeat(depth * tabSize) + t);

      const stripped = t.replace(/"(?:[^"\\]|\\.)*"/g, "");
      const opens = (stripped.match(/[\{\[]/g) || []).length;
      const closes = (stripped.match(/[\}\]]/g) || []).length;
      depth = Math.max(0, depth + opens - closes + (startsWithClose ? 1 : 0));
    }
  }

  return {
    replaceAll: formatted,
    cursors: [{ position: ctx.cursors[0].position, anchor: null }],
  };
}

function tokenizeLine(line: string): string[] {
  const result: string[] = [];
  let current = "";
  let inString = false;
  let escape = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];

    if (escape) {
      current += ch;
      escape = false;
      continue;
    }

    if (ch === "\\") {
      current += ch;
      escape = true;
      continue;
    }

    if (ch === '"') {
      inString = !inString;
      current += ch;
      continue;
    }

    if (inString) {
      current += ch;
      continue;
    }

    if (ch === "{" || ch === "[") {
      current += ch;
      result.push(current);
      current = "";
    } else if (ch === "}" || ch === "]") {
      if (current.trim()) result.push(current);
      current = ch;
      while (i + 1 < line.length && (line[i + 1] === "," || line[i + 1] === " ")) {
        current += line[++i];
      }
      result.push(current);
      current = "";
    } else {
      current += ch;
    }
  }

  if (current.trim()) result.push(current);
  return result.length > 0 ? result : [line];
}

export default plugin;
