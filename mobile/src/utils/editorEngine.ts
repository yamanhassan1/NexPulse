export type TokenKind =
  | "plain"
  | "keyword"
  | "string"
  | "number"
  | "comment"
  | "type"
  | "function"
  | "tag"
  | "attr"
  | "operator";

export interface SyntaxToken {
  text: string;
  kind: TokenKind;
}

export interface EditorDiagnostic {
  id: string;
  line: number;
  column: number;
  severity: "error" | "warning";
  message: string;
}

export interface AutocompleteItem {
  label: string;
  insertText: string;
  kind: "keyword" | "snippet" | "builtin" | "tag" | "property" | "symbol";
  detail?: string;
}

const COMMON_KEYWORDS: Record<string, string[]> = {
  javascript: ["const", "let", "var", "function", "return", "if", "else", "for", "while", "switch", "case", "break", "continue", "import", "export", "from", "default", "async", "await", "try", "catch", "finally", "throw", "new", "class", "extends", "true", "false", "null", "undefined"],
  typescript: ["const", "let", "var", "function", "return", "if", "else", "for", "while", "switch", "case", "import", "export", "from", "default", "async", "await", "try", "catch", "type", "interface", "enum", "implements", "extends", "readonly", "public", "private", "as", "true", "false", "null", "undefined"],
  tsx: ["const", "let", "function", "return", "if", "else", "import", "export", "from", "default", "async", "await", "type", "interface", "useState", "useEffect", "useMemo", "useCallback", "true", "false", "null"],
  jsx: ["const", "let", "function", "return", "if", "else", "import", "export", "from", "default", "async", "await", "useState", "useEffect", "true", "false", "null"],
  python: ["def", "class", "return", "if", "elif", "else", "for", "while", "in", "import", "from", "as", "try", "except", "finally", "with", "lambda", "pass", "break", "continue", "async", "await", "True", "False", "None", "and", "or", "not"],
  java: ["public", "private", "protected", "class", "interface", "extends", "implements", "static", "final", "void", "return", "if", "else", "for", "while", "new", "try", "catch", "import", "package", "true", "false", "null"],
  c: ["int", "char", "float", "double", "void", "struct", "typedef", "return", "if", "else", "for", "while", "switch", "case", "break", "include", "define", "sizeof", "NULL"],
  cpp: ["int", "auto", "const", "void", "class", "struct", "namespace", "using", "template", "typename", "return", "if", "else", "for", "while", "public", "private", "nullptr", "std", "true", "false"],
  go: ["package", "import", "func", "var", "const", "type", "struct", "interface", "return", "if", "else", "for", "range", "switch", "case", "go", "defer", "chan", "select", "true", "false", "nil"],
  rust: ["fn", "let", "mut", "const", "pub", "struct", "enum", "impl", "trait", "match", "if", "else", "for", "while", "loop", "return", "use", "mod", "crate", "self", "true", "false", "Some", "None", "Ok", "Err"],
  sql: ["SELECT", "FROM", "WHERE", "INSERT", "INTO", "VALUES", "UPDATE", "SET", "DELETE", "CREATE", "TABLE", "JOIN", "LEFT", "INNER", "ON", "GROUP", "BY", "ORDER", "LIMIT", "AND", "OR", "NOT", "NULL", "AS"],
  bash: ["if", "then", "else", "elif", "fi", "for", "do", "done", "while", "case", "esac", "function", "export", "local", "echo", "exit", "return", "true", "false"],
  yaml: ["true", "false", "null", "yes", "no"],
  json: ["true", "false", "null"],
  markdown: [],
  html: ["<!DOCTYPE html>", "html", "head", "body", "div", "span", "p", "h1", "h2", "a", "img", "button", "input", "form", "script", "style", "link", "section", "main", "header", "footer"],
  css: ["display", "flex", "grid", "position", "color", "background", "background-color", "padding", "margin", "border", "border-radius", "font-size", "font-weight", "width", "height", "align-items", "justify-content", "gap"],
};

const BUILTINS = ["console.log", "console.error", "JSON.stringify", "JSON.parse", "Promise.all", "fetch", "setTimeout", "Array.isArray", "Object.keys", "Math.max", "Math.min", "print", "len", "range"];

const LINE_COMMENT_PREFIX: Record<string, string> = {
  javascript: "//",
  typescript: "//",
  jsx: "//",
  tsx: "//",
  java: "//",
  c: "//",
  cpp: "//",
  go: "//",
  rust: "//",
  css: "/*",
  python: "#",
  yaml: "#",
  bash: "#",
  sql: "--",
  html: "<!--",
};

export function getCommentPrefix(language: string): string {
  return LINE_COMMENT_PREFIX[language] || "//";
}

export function tokenizeLine(line: string, language: string): SyntaxToken[] {
  if (!line) return [{ text: "", kind: "plain" }];
  const lang = language.toLowerCase();
  const keywords = new Set(COMMON_KEYWORDS[lang] || COMMON_KEYWORDS.typescript);

  // Full-line comments
  const trimmed = line.trimStart();
  if (
    ((lang === "python" || lang === "yaml" || lang === "bash") && trimmed.startsWith("#")) ||
    (lang === "sql" && trimmed.startsWith("--")) ||
    trimmed.startsWith("//")
  ) {
    return [{ text: line, kind: "comment" }];
  }

  if (lang === "markdown") {
    if (/^\s*#{1,6}\s/.test(line)) return [{ text: line, kind: "keyword" }];
    if (/^\s*[-*]\s/.test(line)) return [{ text: line, kind: "operator" }];
  }

  const tokens: SyntaxToken[] = [];
  const regex =
    lang === "html"
      ? /(<\/?[a-zA-Z0-9-]+|\s+[a-zA-Z-]+(?==)|"[^"]*"|'[^']*'|<!--[\s\S]*?-->|>|\/>)/g
      : /("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\/\/.*$|#.*$|\b\d+(?:\.\d+)?\b|\b[A-Za-z_][A-Za-z0-9_-]*\b|[=<>!+\-*/%&|^~?:;.,()[\]{}]+)/g;

  let lastIdx = 0;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(line)) !== null) {
    if (match.index > lastIdx) {
      tokens.push({ text: line.slice(lastIdx, match.index), kind: "plain" });
    }
    const word = match[0];
    let kind: TokenKind = "plain";
    if (word.startsWith("//") || word.startsWith("<!--") || ((lang === "python" || lang === "yaml" || lang === "bash") && word.startsWith("#"))) {
      kind = "comment";
    } else if (word.startsWith('"') || word.startsWith("'") || word.startsWith("`")) {
      kind = "string";
    } else if (/^\d/.test(word)) {
      kind = "number";
    } else if (lang === "html" && (word.startsWith("<") || word === ">" || word === "/>")) {
      kind = "tag";
    } else if (lang === "html" && word.trimStart().startsWith(" ") === false && /^[a-zA-Z-]+$/.test(word)) {
      kind = "attr";
    } else if (keywords.has(word) || (lang === "sql" && keywords.has(word.toUpperCase()))) {
      kind = "keyword";
    } else if (/^[A-Z][A-Za-z0-9_]*$/.test(word)) {
      kind = "type";
    } else if (/^[=<>!+\-*/%&|^~?:;.,()[\]{}]+$/.test(word)) {
      kind = "operator";
    } else if (line[regex.lastIndex] === "(") {
      kind = "function";
    }
    tokens.push({ text: word, kind });
    lastIdx = regex.lastIndex;
  }

  if (lastIdx < line.length) {
    tokens.push({ text: line.slice(lastIdx), kind: "plain" });
  }
  return tokens;
}

export function tokenizeCode(code: string, language: string, maxLines = 1500): SyntaxToken[][] {
  const lines = code.split("\n");
  const limit = Math.min(lines.length, maxLines);
  const out: SyntaxToken[][] = [];
  for (let i = 0; i < limit; i++) {
    out.push(tokenizeLine(lines[i], language));
  }
  return out;
}

export function getCursorLineCol(text: string, offset: number): { line: number; column: number } {
  const clamped = Math.max(0, Math.min(offset, text.length));
  const before = text.slice(0, clamped);
  const lines = before.split("\n");
  return {
    line: lines.length,
    column: (lines[lines.length - 1]?.length ?? 0) + 1,
  };
}

export function getOffsetForLine(text: string, lineNumber: number): number {
  const lines = text.split("\n");
  const target = Math.max(1, Math.min(lineNumber, lines.length));
  let offset = 0;
  for (let i = 0; i < target - 1; i++) {
    offset += lines[i].length + 1;
  }
  return offset;
}

export function selectCurrentLine(text: string, offset: number): { start: number; end: number } {
  const start = text.lastIndexOf("\n", Math.max(0, offset - 1)) + 1;
  const nextNl = text.indexOf("\n", offset);
  const end = nextNl === -1 ? text.length : nextNl;
  return { start, end };
}

export function duplicateCurrentLine(
  text: string,
  offset: number,
): { text: string; selection: { start: number; end: number } } {
  const { start, end } = selectCurrentLine(text, offset);
  const lineText = text.slice(start, end);
  const nextText = `${text.slice(0, end)}\n${lineText}${text.slice(end)}`;
  const cursor = end + 1 + lineText.length;
  return { text: nextText, selection: { start: cursor, end: cursor } };
}

export function toggleLineComment(
  text: string,
  start: number,
  end: number,
  language: string,
): { text: string; selection: { start: number; end: number } } {
  const prefix = getCommentPrefix(language);
  const lineStart = text.lastIndexOf("\n", Math.max(0, start - 1)) + 1;
  const lineEndRaw = text.indexOf("\n", end);
  const lineEnd = lineEndRaw === -1 ? text.length : lineEndRaw;
  const block = text.slice(lineStart, lineEnd);
  const lines = block.split("\n");

  const allCommented = lines.every((l) => !l.trim() || l.trimStart().startsWith(prefix));
  const updatedLines = lines.map((l) => {
    if (!l.trim()) return l;
    if (allCommented) {
      return l.replace(new RegExp(`^(\\s*)${prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s?`), "$1");
    }
    const indent = l.match(/^\s*/)?.[0] || "";
    if (prefix === "<!--") return `${indent}<!-- ${l.slice(indent.length)} -->`;
    if (prefix === "/*") return `${indent}/* ${l.slice(indent.length)} */`;
    return `${indent}${prefix} ${l.slice(indent.length)}`;
  });

  const replacement = updatedLines.join("\n");
  const nextText = text.slice(0, lineStart) + replacement + text.slice(lineEnd);
  return {
    text: nextText,
    selection: { start: lineStart, end: lineStart + replacement.length },
  };
}

const PAIRS: Record<string, string> = {
  "(": ")",
  "{": "}",
  "[": "]",
  '"': '"',
  "'": "'",
  "`": "`",
};

export function applySmartEdit(
  prevText: string,
  nextText: string,
  prevSelection: { start: number; end: number },
): { text: string; cursorOffset?: number } {
  // Smart backspace on empty pair () {} [] "" '' ``
  if (
    prevText.length - nextText.length === 1 &&
    prevSelection.start === prevSelection.end &&
    prevSelection.start > 0 &&
    prevSelection.start < prevText.length
  ) {
    const deletedChar = prevText[prevSelection.start - 1];
    const nextChar = prevText[prevSelection.start];
    if (PAIRS[deletedChar] === nextChar) {
      const idx = prevSelection.start - 1;
      return {
        text: prevText.slice(0, idx) + prevText.slice(idx + 2),
        cursorOffset: idx,
      };
    }
  }

  // Single character insertion
  if (nextText.length - prevText.length === 1 && prevSelection.start === prevSelection.end) {
    const pos = prevSelection.start;
    const inserted = nextText[pos];

    // Auto-indent on Enter
    if (inserted === "\n") {
      const lineStart = prevText.lastIndexOf("\n", Math.max(0, pos - 1)) + 1;
      const currentLine = prevText.slice(lineStart, pos);
      const baseIndent = currentLine.match(/^\s*/)?.[0] || "";
      const trimmedRight = currentLine.trimEnd();
      const extra =
        trimmedRight.endsWith("{") ||
        trimmedRight.endsWith("(") ||
        trimmedRight.endsWith("[") ||
        trimmedRight.endsWith(":")
          ? "  "
          : "";
      const indentStr = baseIndent + extra;
      if (indentStr) {
        const updated = nextText.slice(0, pos + 1) + indentStr + nextText.slice(pos + 1);
        return { text: updated, cursorOffset: pos + 1 + indentStr.length };
      }
      return { text: nextText };
    }

    // Auto-pair brackets/quotes
    const closing = PAIRS[inserted];
    if (closing) {
      const charAfter = nextText[pos + 1];
      if (!charAfter || /[\s)\]}.,;:]/.test(charAfter)) {
        const updated = nextText.slice(0, pos + 1) + closing + nextText.slice(pos + 1);
        return { text: updated, cursorOffset: pos + 1 };
      }
    }
  }

  return { text: nextText };
}

export function findMatchingBracket(
  text: string,
  cursorOffset: number,
): { open: number; close: number } | null {
  const opens: Record<string, string> = { "(": ")", "{": "}", "[": "]" };
  const closes: Record<string, string> = { ")": "(", "}": "{", "]": "[" };
  const candidates = [cursorOffset, cursorOffset - 1];
  for (const pos of candidates) {
    if (pos < 0 || pos >= text.length) continue;
    const ch = text[pos];
    if (opens[ch]) {
      const target = opens[ch];
      let depth = 0;
      for (let i = pos; i < text.length; i++) {
        if (text[i] === ch) depth++;
        else if (text[i] === target) {
          depth--;
          if (depth === 0) return { open: pos, close: i };
        }
      }
    } else if (closes[ch]) {
      const target = closes[ch];
      let depth = 0;
      for (let i = pos; i >= 0; i--) {
        if (text[i] === ch) depth++;
        else if (text[i] === target) {
          depth--;
          if (depth === 0) return { open: i, close: pos };
        }
      }
    }
  }
  return null;
}

export function getAutocompleteSuggestions(
  text: string,
  cursorOffset: number,
  language: string,
  projectSymbols: string[] = [],
): AutocompleteItem[] {
  const before = text.slice(0, Math.max(0, cursorOffset));
  const match = /[A-Za-z_<$][A-Za-z0-9_.-]*$/.exec(before);
  if (!match) return [];
  const prefix = match[0].toLowerCase();
  if (prefix.length < 1) return [];

  const lang = language.toLowerCase();
  const items: AutocompleteItem[] = [];
  const seen = new Set<string>();

  const add = (item: AutocompleteItem) => {
    if (seen.has(item.label)) return;
    seen.add(item.label);
    items.push(item);
  };

  for (const kw of COMMON_KEYWORDS[lang] || COMMON_KEYWORDS.typescript) {
    if (kw.toLowerCase().startsWith(prefix) && kw.toLowerCase() !== prefix) {
      add({
        label: kw,
        insertText: lang === "html" && !kw.startsWith("<") ? `<${kw}></${kw}>` : kw,
        kind: lang === "html" ? "tag" : lang === "css" ? "property" : "keyword",
      });
    }
  }

  for (const fn of BUILTINS) {
    if (fn.toLowerCase().startsWith(prefix)) {
      add({ label: fn, insertText: `${fn}()`, kind: "builtin" });
    }
  }

  // Extract local identifiers from current file
  const localIds = text.match(/\b[A-Za-z_][A-Za-z0-9_]{2,}\b/g) || [];
  for (const sym of [...projectSymbols, ...localIds]) {
    if (sym.toLowerCase().startsWith(prefix) && sym.toLowerCase() !== prefix) {
      add({ label: sym, insertText: sym, kind: "symbol" });
    }
  }

  return items.slice(0, 8);
}

export function analyzeDiagnostics(text: string, language: string): EditorDiagnostic[] {
  const lang = language.toLowerCase();
  const diagnostics: EditorDiagnostic[] = [];

  if (lang === "json") {
    try {
      JSON.parse(text || "{}");
    } catch (err) {
      const msg = (err as Error).message || "Invalid JSON";
      const posMatch = /position\s+(\d+)/i.exec(msg);
      const pos = posMatch ? Number(posMatch[1]) : 0;
      const loc = getCursorLineCol(text, pos);
      diagnostics.push({
        id: `json-${loc.line}`,
        line: loc.line,
        column: loc.column,
        severity: "error",
        message: msg,
      });
    }
    return diagnostics;
  }

  // Bracket / brace / paren balance check across code languages
  if (["javascript", "typescript", "jsx", "tsx", "css", "java", "c", "cpp", "go", "rust"].includes(lang)) {
    const stack: Array<{ ch: string; line: number; col: number }> = [];
    const pairs: Record<string, string> = { "(": ")", "{": "}", "[": "]" };
    const closeToOpen: Record<string, string> = { ")": "(", "}": "{", "]": "[" };
    let inQuote: string | null = null;
    let line = 1;
    let col = 0;

    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (ch === "\n") {
        line++;
        col = 0;
        if (inQuote === "'" || inQuote === '"') inQuote = null;
        continue;
      }
      col++;
      if (inQuote) {
        if (ch === inQuote && text[i - 1] !== "\\") inQuote = null;
        continue;
      }
      if (ch === '"' || ch === "'" || ch === "`") {
        inQuote = ch;
        continue;
      }
      if (ch === "/" && text[i + 1] === "/") {
        const nl = text.indexOf("\n", i);
        if (nl === -1) break;
        i = nl - 1;
        continue;
      }
      if (pairs[ch]) {
        stack.push({ ch, line, col });
      } else if (closeToOpen[ch]) {
        const top = stack[stack.length - 1];
        if (!top || top.ch !== closeToOpen[ch]) {
          diagnostics.push({
            id: `unmatched-${line}-${col}`,
            line,
            column: col,
            severity: "error",
            message: `Unexpected '${ch}' without matching '${closeToOpen[ch]}'`,
          });
        } else {
          stack.pop();
        }
      }
    }

    for (const unclosed of stack.slice(0, 5)) {
      diagnostics.push({
        id: `unclosed-${unclosed.line}-${unclosed.col}`,
        line: unclosed.line,
        column: unclosed.col,
        severity: "error",
        message: `Unclosed '${unclosed.ch}'`,
      });
    }
  }

  return diagnostics;
}
