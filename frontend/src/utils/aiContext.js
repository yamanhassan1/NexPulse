const MAX_FILE_CONTEXT_CHARS = 20000
const MAX_SELECTION_CHARS = 4000
const MAX_PATH_CHARS = 512

const PRIVATE_KEY_RE = /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/i
const CREDENTIAL_RE =
  /\b(?:A(?:KIA|SIA)[0-9A-Z]{16}|gh[pousr]_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,}|AIza[0-9A-Za-z_-]{30,}|sk-(?:proj-)?[A-Za-z0-9_-]{20,}|(?:sk|rk)_live_[A-Za-z0-9]{16,}|npm_[A-Za-z0-9]{20,}|xox[baprs]-[A-Za-z0-9-]{20,})\b/
const SECRET_ASSIGNMENT_RE =
  /\b(?:api[_-]?key|client[_-]?secret|secret|password|passwd|access[_-]?token|auth[_-]?token)\b\s*[:=]\s*(?:"[^"\r\n]{8,}"|'[^'\r\n]{8,}'|`[^`\r\n]{8,}`|[A-Za-z0-9_+/=-]{32,})/i

const redactText = (value, limit) => {
  if (typeof value !== "string") return ""
  if (PRIVATE_KEY_RE.test(value) || CREDENTIAL_RE.test(value)) return ""
  return value
    .split(/\r?\n/)
    .map((line) => (SECRET_ASSIGNMENT_RE.test(line) ? "[redacted possible secret]" : line))
    .join("\n")
    .slice(0, limit)
}

const safePosition = (value) => {
  if (!value || typeof value !== "object") return null
  const line = Number(value.line)
  const column = Number(value.column)
  if (!Number.isInteger(line) || !Number.isInteger(column)) return null
  return { line: Math.max(1, line), column: Math.max(1, column) }
}

const isSensitivePath = (filePath) =>
  filePath.split("/").some(
    (segment) =>
      /^\.env(?:\..*)?$/i.test(segment) ||
      /^\.(?:npmrc|netrc)$/i.test(segment) ||
      /(?:secret|credential|private[-_]?key)/i.test(segment) ||
      /\.(?:pem|key|p12|pfx|jks|keystore|ppk)$/i.test(segment),
  )

const safeRange = (value) => {
  if (!value || typeof value !== "object") return null
  const start = safePosition(value.start)
  const end = safePosition(value.end)
  return start && end ? { start, end } : null
}

const canonicalRevision = async ({ fileId = "", filePath = "", content = "" }) => {
  const normalizedFileId = typeof fileId === "string" ? fileId.trim().toLowerCase() : ""
  const normalizedFilePath =
    typeof filePath === "string" ? filePath.trim().replace(/\\/g, "/") : ""
  const data = new TextEncoder().encode(
    `nexpulse-source-v1\0${normalizedFileId}\0${normalizedFilePath}\0${content || ""}`,
  )
  const digest = await globalThis.crypto.subtle.digest("SHA-256", data)
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("")
}

export const buildEditorContext = async (context) => {
  if (!context || typeof context !== "object") return null

  const filePath =
    typeof context.filePath === "string"
      ? context.filePath.trim().replace(/\\/g, "/").slice(0, MAX_PATH_CHARS)
      : ""
  if (!filePath) return null

  const sensitivePath = isSensitivePath(filePath)
  const content = sensitivePath ? "" : redactText(context.content, MAX_FILE_CONTEXT_CHARS)
  const fileId = typeof context.fileId === "string" && /^[a-f\d]{24}$/i.test(context.fileId) ? context.fileId : ""
  const sourceRevision = await canonicalRevision({ fileId, filePath, content })
  const selectionInput = context.selection && typeof context.selection === "object" ? context.selection : null
  const selectionText = sensitivePath ? "" : redactText(selectionInput?.text, MAX_SELECTION_CHARS)
  const selection = selectionText ? { text: selectionText, range: safeRange(selectionInput?.range) } : null

  return {
    filePath,
    fileId,
    sourceRevision,
    content,
    contentExcluded: sensitivePath || (typeof context.content === "string" && !content && Boolean(context.content)),
    selection,
    cursor: safePosition(context.cursor),
    bufferStatus: context.bufferStatus === "dirty" ? "dirty" : "saved",
  }
}