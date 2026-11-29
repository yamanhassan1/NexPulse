import { createHash } from "node:crypto";

const MAX_FILE_CONTEXT_CHARS = 20000;
const MAX_SELECTION_CHARS = 4000;
const MAX_PATH_CHARS = 512;

const PRIVATE_KEY_RE = /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/i;
const CREDENTIAL_RE =
  /\b(?:A(?:KIA|SIA)[0-9A-Z]{16}|gh[pousr]_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,}|AIza[0-9A-Za-z_-]{30,}|sk-(?:proj-)?[A-Za-z0-9_-]{20,}|(?:sk|rk)_live_[A-Za-z0-9]{16,}|npm_[A-Za-z0-9]{20,}|xox[baprs]-[A-Za-z0-9-]{20,})\b/;
const SECRET_ASSIGNMENT_RE =
  /\b(?:api[_-]?key|client[_-]?secret|secret|password|passwd|access[_-]?token|auth[_-]?token)\b\s*[:=]\s*(?:"[^"\r\n]{8,}"|'[^'\r\n]{8,}'|`[^`\r\n]{8,}`|[A-Za-z0-9_+/=-]{32,})/i;

export const canonicalRevision = ({ fileId = "", filePath = "", content = "" } = {}) =>
  createHash("sha256")
    .update(
      `nexpulse-source-v1\0${String(fileId || "").trim().toLowerCase()}\0${String(filePath || "").trim().replace(/\\/g, "/")}\0${content || ""}`,
    )
    .digest("hex");

export const contentRevision = (content) =>
  canonicalRevision({ content });

const redactText = (value, limit) => {
  if (typeof value !== "string") return "";
  if (PRIVATE_KEY_RE.test(value) || CREDENTIAL_RE.test(value)) return "";
  return value
    .split(/\r?\n/)
    .map((line) => (SECRET_ASSIGNMENT_RE.test(line) ? "[redacted possible secret]" : line))
    .join("\n")
    .slice(0, limit);
};

const safePosition = (value) => {
  if (!value || typeof value !== "object") return null;
  const line = Number(value.line);
  const column = Number(value.column);
  if (!Number.isInteger(line) || !Number.isInteger(column)) return null;
  return { line: Math.max(1, line), column: Math.max(1, column) };
};

const safeRange = (value) => {
  if (!value || typeof value !== "object") return null;
  const start = safePosition(value.start);
  const end = safePosition(value.end);
  return start && end ? { start, end } : null;
};

const isSensitivePath = (filePath) =>
  filePath.split("/").some(
    (segment) =>
      /^\.env(?:\..*)?$/i.test(segment) ||
      /^\.(?:npmrc|netrc)$/i.test(segment) ||
      /(?:secret|credential|private[-_]?key)/i.test(segment) ||
      /\.(?:pem|key|p12|pfx|jks|keystore|ppk)$/i.test(segment),
  );

export const sanitizeEditorContext = (input) => {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;

  const filePath =
    typeof input.filePath === "string"
      ? input.filePath.trim().replace(/\\/g, "/").slice(0, MAX_PATH_CHARS)
      : "";
  if (!filePath) return null;

  const fileId =
    typeof input.fileId === "string" && /^[a-f\d]{24}$/i.test(input.fileId)
      ? input.fileId
      : "";
  const sensitivePath = isSensitivePath(filePath);
  const content = sensitivePath ? "" : redactText(input.content, MAX_FILE_CONTEXT_CHARS);
  const computedSourceRevision = canonicalRevision({ fileId, filePath, content });
  const selectionInput =
    input.selection && typeof input.selection === "object" ? input.selection : null;
  const selectionText = sensitivePath ? "" : redactText(selectionInput?.text, MAX_SELECTION_CHARS);
  const contentExcluded =
    sensitivePath ||
    (typeof input.content === "string" && Boolean(input.content) && !content);

  return {
    filePath,
    fileId,
    content,
    contentExcluded,
    selection: selectionText
      ? { text: selectionText, range: safeRange(selectionInput?.range) }
      : null,
    cursor: safePosition(input.cursor),
    bufferStatus: input.bufferStatus === "dirty" ? "dirty" : "saved",
    sourceRevision: computedSourceRevision,
  };
};
