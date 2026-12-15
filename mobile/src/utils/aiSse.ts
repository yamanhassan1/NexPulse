export interface ParsedSseFrame {
  event: string;
  data: Record<string, unknown>;
}

/**
 * Parses one SSE frame. Mirrors frontend/src/features/ai.js: the event name
 * defaults to "message", every `data:` line is joined, and non-JSON payloads
 * are surfaced as `{ text }` instead of being dropped.
 */
export const parseSseFrame = (frame: string): ParsedSseFrame | null => {
  let event = "message";
  const dataLines: string[] = [];

  for (const line of frame.split(/\r?\n/)) {
    if (line.startsWith("event:")) {
      event = line.slice(6).trim();
    } else if (line.startsWith("data:")) {
      dataLines.push(line.slice(5).trimStart());
    }
  }

  if (!dataLines.length) return null;
  const raw = dataLines.join("\n");
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return { event, data: parsed as Record<string, unknown> };
    }
    return { event, data: { value: parsed } };
  } catch {
    return { event, data: { text: raw } };
  }
};

/**
 * Splits a growing buffer into complete SSE frames plus the trailing partial
 * frame that must wait for the next chunk.
 */
export const splitSseBuffer = (
  buffer: string,
): { frames: ParsedSseFrame[]; rest: string } => {
  const frames: ParsedSseFrame[] = [];
  let rest = buffer;
  let boundary = rest.search(/\r?\n\r?\n/);

  while (boundary !== -1) {
    const frame = rest.slice(0, boundary);
    const separator = rest.slice(boundary).match(/^\r?\n\r?\n/);
    const separatorLength = separator ? separator[0].length : 2;
    rest = rest.slice(boundary + separatorLength);
    const parsed = parseSseFrame(frame);
    if (parsed) frames.push(parsed);
    boundary = rest.search(/\r?\n\r?\n/);
  }

  return { frames, rest };
};

const UUID_V4_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const isValidTurnId = (value: string): boolean => UUID_V4_RE.test(value);

/**
 * Creates a UUID v4 for `turnId`. The AI service rejects any other string, so
 * mobile must not use ad-hoc ids like `turn-<timestamp>`.
 */
export const createTurnId = (): string => {
  const bytes = new Uint8Array(16);
  for (let index = 0; index < 16; index += 1) {
    bytes[index] = Math.floor(Math.random() * 256);
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0"));
  return `${hex.slice(0, 4).join("")}-${hex.slice(4, 6).join("")}-${hex
    .slice(6, 8)
    .join("")}-${hex.slice(8, 10).join("")}-${hex.slice(10, 16).join("")}`;
};
