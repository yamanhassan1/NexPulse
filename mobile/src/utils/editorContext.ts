import type { EditorContextPayload } from "../services/aiService";

// Mirrors the safety posture of frontend/src/utils/aiContext.js and the AI
// service's sanitizeEditorContext. The backend remains authoritative; this
// client-side pass avoids sending obvious secrets in the first place.

const MAX_FILE_CONTEXT_CHARS = 20000;
const MAX_SELECTION_CHARS = 4000;
const MAX_PATH_CHARS = 512;

const PRIVATE_KEY_RE = /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/i;
const CREDENTIAL_RE =
  /\b(?:A(?:KIA|SIA)[0-9A-Z]{16}|gh[pousr]_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,}|AIza[0-9A-Za-z_-]{30,}|sk-(?:proj-)?[A-Za-z0-9_-]{20,}|(?:sk|rk)_live_[A-Za-z0-9]{16,}|npm_[A-Za-z0-9]{20,}|xox[baprs]-[A-Za-z0-9-]{20,})\b/;
const SECRET_ASSIGNMENT_RE =
  /\b(?:api[_-]?key|client[_-]?secret|secret|password|passwd|access[_-]?token|auth[_-]?token)\b\s*[:=]\s*(?:"[^"\r\n]{8,}"|'[^'\r\n]{8,}'|`[^`\r\n]{8,}`|[A-Za-z0-9_+/=-]{32,})/i;

export const isSensitivePath = (filePath: string): boolean =>
  filePath
    .split("/")
    .some(
      (segment) =>
        /^\.env(?:\..*)?$/i.test(segment) ||
        /^\.(?:npmrc|netrc)$/i.test(segment) ||
        /(?:secret|credential|private[-_]?key)/i.test(segment) ||
        /\.(?:pem|key|p12|pfx|jks|keystore|ppk)$/i.test(segment),
    );

export const redactText = (value: unknown, limit: number): string => {
  if (typeof value !== "string") return "";
  if (PRIVATE_KEY_RE.test(value) || CREDENTIAL_RE.test(value)) return "";
  return value
    .split(/\r?\n/)
    .map((line) =>
      SECRET_ASSIGNMENT_RE.test(line) ? "[redacted possible secret]" : line,
    )
    .join("\n")
    .slice(0, limit);
};

export const offsetToPosition = (
  content: string,
  offset: number,
): { line: number; column: number } => {
  const safeOffset = Math.max(0, Math.min(content.length, Math.floor(offset)));
  const before = content.slice(0, safeOffset);
  const lines = before.split("\n");
  return { line: lines.length, column: (lines[lines.length - 1] || "").length + 1 };
};

const isObjectId = (value: string): boolean => /^[a-f\d]{24}$/i.test(value);

export interface BuildEditorContextInput {
  fileId?: string;
  filePath?: string;
  content?: string;
  /** Character offsets in the current buffer. */
  selection?: { start: number; end: number } | null;
  /** Character offset of the cursor. */
  cursorOffset?: number | null;
  dirty?: boolean;
}

/**
 * Builds the payload the AI service expects. Returns null when there is no
 * usable active file, so callers send no editor context instead of an invalid
 * one (the server rejects a filePath without a valid fileId).
 */
export const buildEditorContext = (
  input: BuildEditorContextInput,
): EditorContextPayload | null => {
  const filePath = String(input.filePath || "")
    .trim()
    .replace(/\\/g, "/")
    .slice(0, MAX_PATH_CHARS);
  if (!filePath) return null;

  const fileId = String(input.fileId || "").trim();
  const validFileId = fileId && isObjectId(fileId) ? fileId : "";
  if (!validFileId) return null;

  const sensitive = isSensitivePath(filePath);
  const content = sensitive ? "" : redactText(input.content, MAX_FILE_CONTEXT_CHARS);

  let selection: EditorContextPayload["selection"] = null;
  if (!sensitive && input.selection && input.selection.end > input.selection.start) {
    const text = redactText(
      String(input.content || "").slice(input.selection.start, input.selection.end),
      MAX_SELECTION_CHARS,
    );
    if (text) {
      selection = {
        text,
        range: {
          start: offsetToPosition(String(input.content || ""), input.selection.start),
          end: offsetToPosition(String(input.content || ""), input.selection.end),
        },
      };
    }
  }

  const cursor =
    typeof input.cursorOffset === "number" && Number.isFinite(input.cursorOffset)
      ? offsetToPosition(String(input.content || ""), input.cursorOffset)
      : null;

  return {
    filePath,
    fileId: validFileId,
    content,
    selection,
    cursor,
    bufferStatus: input.dirty ? "dirty" : "saved",
  };
};
