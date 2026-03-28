import type { LanguagePlugin, PluginContext, EditResult } from "@jano-editor/plugin-types";

interface Diagnostic {
  line: number;
  col: number;
  endCol?: number;
  severity: "error" | "warning" | "info";
  message: string;
}

const TAB_SIZE = 2;

const keywords = ["true", "false", "null"];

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
    if (!ctx.action || ctx.action.type !== "newline") return null;

    const cursor = ctx.action.cursor;
    const curLine = cursor.position.line;
    const prevLine = curLine > 0 ? ctx.lines[curLine - 1] : "";
    const currentLine = ctx.lines[curLine] || "";
    const prevTrimmed = prevLine.trimEnd();

    // get base indent from previous line
    const match = prevLine.match(/^(\s*)/);
    let indent = match ? match[1] : "";

    // after { or [ → increase indent
    if (prevTrimmed.endsWith("{") || prevTrimmed.endsWith("[")) {
      indent += " ".repeat(TAB_SIZE);

      // if closing bracket is on current line (cursor was between {} or [])
      const currentTrimmed = currentLine.trim();
      if (currentTrimmed === "}" || currentTrimmed === "]") {
        const closingIndent = indent.substring(TAB_SIZE);
        return {
          edits: [
            // indent for new content line
            { range: { start: { line: curLine, col: 0 }, end: { line: curLine, col: 0 } }, text: indent },
            // fix closing bracket indent + add newline before it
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

    // after line ending with comma → same indent
    // after : → same indent (value on same line)

    if (indent.length === 0) return null;

    return {
      edits: [{
        range: { start: { line: curLine, col: 0 }, end: { line: curLine, col: 0 } },
        text: indent,
      }],
      cursors: [{ position: { line: curLine, col: indent.length }, anchor: null }],
    };
  },

  onFormat(ctx: PluginContext): EditResult | null {
    // try JSON.parse first for perfect formatting
    const raw = ctx.lines.join("\n");
    try {
      const parsed = JSON.parse(raw);
      const formatted = JSON.stringify(parsed, null, TAB_SIZE);
      return {
        replaceAll: formatted.split("\n"),
        cursors: [{ position: ctx.cursors[0].position, anchor: null }],
      };
    } catch {
      // fallback: bracket-based indent formatter (works with invalid JSON too)
      return formatByBrackets(ctx);
    }
  },
  onValidate(lines: readonly string[]): Diagnostic[] {
    const diagnostics: Diagnostic[] = [];
    const raw = lines.join("\n");

    // try JSON.parse for exact error location
    try {
      JSON.parse(raw);
    } catch (err) {
      if (err instanceof SyntaxError) {
        // extract position from error message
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
          diagnostics.push({
            line: 0,
            col: 0,
            severity: "error",
            message: err.message,
          });
        }
      }
    }

    // additional checks: trailing commas, common issues
    for (let i = 0; i < lines.length; i++) {
      const trimmed = lines[i].trim();

      // trailing comma before closing bracket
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

      // line ends with comma and next line closes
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
  let depth = 0;

  for (const rawLine of ctx.lines) {
    const trimmed = rawLine.trim();
    if (trimmed === "") continue;

    // split line if multiple statements on one line (e.g. "}, {")
    // but keep strings intact
    const tokens = tokenizeLine(trimmed);

    for (const token of tokens) {
      const t = token.trim();
      if (t === "") continue;

      // dedent for closing brackets
      const startsWithClose = /^[\]\}]/.test(t);
      if (startsWithClose) depth = Math.max(0, depth - 1);

      formatted.push(" ".repeat(depth * TAB_SIZE) + t);

      // indent after opening brackets (at end of token)
      const stripped = t.replace(/"(?:[^"\\]|\\.)*"/g, ""); // remove strings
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
  // split on brackets but keep them attached to content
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

    // split after opening bracket or before closing bracket
    if (ch === "{" || ch === "[") {
      current += ch;
      result.push(current);
      current = "";
    } else if (ch === "}" || ch === "]") {
      if (current.trim()) result.push(current);
      current = ch;
      // look ahead: if comma or more closing follows, attach it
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
