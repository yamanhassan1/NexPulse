// Compact relative timestamps for conversation lists ("just now", "3m ago").
export const relativeTime = (
  timestamp: number | string | Date | null | undefined,
  now: number = Date.now(),
): string => {
  if (timestamp === null || timestamp === undefined || timestamp === "") return "";
  const value =
    timestamp instanceof Date
      ? timestamp.getTime()
      : typeof timestamp === "number"
        ? timestamp
        : Date.parse(String(timestamp));
  if (!Number.isFinite(value)) return "";

  const diff = Math.max(0, now - value);
  const minute = 60_000;
  const hour = 60 * minute;
  const day = 24 * hour;

  if (diff < minute) return "just now";
  if (diff < hour) return `${Math.floor(diff / minute)}m ago`;
  if (diff < day) return `${Math.floor(diff / hour)}h ago`;
  if (diff < 7 * day) return `${Math.floor(diff / day)}d ago`;
  return new Date(value).toLocaleDateString();
};
