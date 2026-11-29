const MAX_DIFF_CHARS = 24000;

export const buildFileDiff = (before = "", after = "") => {
  const oldLines = before ? before.split(/\r?\n/) : [];
  const newLines = after ? after.split(/\r?\n/) : [];
  let prefix = 0;
  while (
    prefix < oldLines.length &&
    prefix < newLines.length &&
    oldLines[prefix] === newLines[prefix]
  ) {
    prefix += 1;
  }

  let suffix = 0;
  while (
    suffix < oldLines.length - prefix &&
    suffix < newLines.length - prefix &&
    oldLines[oldLines.length - 1 - suffix] === newLines[newLines.length - 1 - suffix]
  ) {
    suffix += 1;
  }

  const oldEnd = oldLines.length - suffix;
  const newEnd = newLines.length - suffix;
  const contextStart = Math.max(0, prefix - 2);
  const contextEnd = Math.min(oldLines.length, oldEnd + 2);
  const contextBefore = oldLines.slice(contextStart, prefix);
  const removed = oldLines.slice(prefix, oldEnd);
  const added = newLines.slice(prefix, newEnd);
  const contextAfter = oldLines.slice(oldEnd, contextEnd);
  const oldStart = oldLines.length ? contextStart + 1 : 0;
  const newStart = newLines.length ? contextStart + 1 : 0;
  const output = [
    `@@ -${oldStart},${contextBefore.length + removed.length + contextAfter.length} +${newStart},${contextBefore.length + added.length + contextAfter.length} @@`,
    ...contextBefore.map((line) => ` ${line}`),
    ...removed.map((line) => `-${line}`),
    ...added.map((line) => `+${line}`),
    ...contextAfter.map((line) => ` ${line}`),
  ].join("\n");

  return output.slice(0, MAX_DIFF_CHARS);
};
