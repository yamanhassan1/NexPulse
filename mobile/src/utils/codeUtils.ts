export interface ContentSegment {
  type: "text" | "code";
  language?: string;
  value: string;
}

export function detectLanguage(fileName: string, explicit?: string): string {
  // A stored generic "plaintext" must not hide a recognizable extension
  // (e.g. index.html opened as plaintext and lost HTML highlighting).
  if (explicit && explicit !== "plaintext") return explicit;
  const ext = fileName.split(".").pop()?.toLowerCase() || "";
  const map: Record<string, string> = {
    ts: "typescript",
    tsx: "tsx",
    js: "javascript",
    jsx: "jsx",
    json: "json",
    md: "markdown",
    py: "python",
    css: "css",
    html: "html",
    yml: "yaml",
    yaml: "yaml",
    sh: "bash",
  };
  return map[ext] || "plaintext";
}

const ESC = String.fromCharCode(27);
const BEL = String.fromCharCode(7);
const CSI_RE = new RegExp(`${ESC}\\[[0-9;?]*[ -/]*[@-~]`, "g");
const OSC_RE = new RegExp(`${ESC}\\][^${BEL}]*${BEL}`, "g");

export function stripAnsi(input: string): string {
  return input
    .replace(CSI_RE, "")
    .replace(OSC_RE, "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "");
}

export function parseMessageSegments(content: string): ContentSegment[] {
  const segments: ContentSegment[] = [];
  const regex = /```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(content)) !== null) {
    if (match.index > lastIndex) {
      segments.push({ type: "text", value: content.slice(lastIndex, match.index) });
    }
    segments.push({
      type: "code",
      language: match[1] || "text",
      value: match[2].replace(/\n$/, ""),
    });
    lastIndex = regex.lastIndex;
  }
  if (lastIndex < content.length) {
    const rest = content.slice(lastIndex);
    // Support unclosed fenced code blocks while streaming so code never
    // flashes as raw backticks before the closing fence arrives.
    const unclosed = /^([\s\S]*?)```([a-zA-Z0-9_-]*)\n([\s\S]*)$/.exec(rest);
    if (unclosed) {
      if (unclosed[1].trim()) {
        segments.push({ type: "text", value: unclosed[1] });
      }
      segments.push({
        type: "code",
        language: unclosed[2] || "text",
        value: unclosed[3].replace(/\n$/, ""),
      });
    } else {
      segments.push({ type: "text", value: rest });
    }
  }
  return segments.length ? segments : [{ type: "text", value: content }];
}

export function normalizeGatewayUrl(url: string): string | null {
  const trimmed = url.trim().replace(/\/+$/, "");
  return /^https?:\/\/.+/.test(trimmed) ? trimmed : null;
}

export function extractSessionCookieFromHeader(setCookieHeader: string | null): string | null {
  if (!setCookieHeader) return null;
  const match = /(?:^|,\s*|\s)session=([0-9a-f-]{36})/i.exec(setCookieHeader);
  return match ? match[1] : null;
}
