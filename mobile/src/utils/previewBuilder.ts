export interface PreviewFileEntry {
  _id: string;
  name: string;
  path: string;
  content: string;
}

export interface PreviewBuildResult {
  html: string;
  entryPath: string;
  missingAssets: string[];
}

export type PreviewBridgeEvent =
  | { type: "preview:ready"; title?: string }
  | { type: "preview:console-error"; message: string }
  | { type: "preview:runtime-error"; message: string; line?: number; column?: number }
  | { type: "preview:resource-error"; resource: string };

const ALLOWED_BRIDGE_TYPES = new Set([
  "preview:ready",
  "preview:console-error",
  "preview:runtime-error",
  "preview:resource-error",
]);

export function detectEntryFile(
  files: PreviewFileEntry[],
  preferredPath?: string,
): PreviewFileEntry | null {
  const htmlFiles = files.filter((f) => /\.html?$/i.test(f.name));
  if (htmlFiles.length === 0) return null;

  // 1. Exact root index.html, then any index.html
  const rootIndex = htmlFiles.find((f) => f.path.toLowerCase() === "index.html");
  if (rootIndex) return rootIndex;

  const nestedIndex = htmlFiles.find((f) => f.name.toLowerCase() === "index.html");
  if (nestedIndex) return nestedIndex;

  // 2. Configured / user-selected entry file
  if (preferredPath) {
    const preferred = htmlFiles.find((f) => f.path === preferredPath);
    if (preferred) return preferred;
  }

  // 3. Other recognized HTML entry files (shallowest first)
  return [...htmlFiles].sort((a, b) => {
    const depthDiff = a.path.split("/").length - b.path.split("/").length;
    return depthDiff !== 0 ? depthDiff : a.path.localeCompare(b.path);
  })[0];
}

export function resolveRelativePath(baseFilePath: string, targetRef: string): string | null {
  const cleanRef = targetRef.split("?")[0].split("#")[0].trim();
  if (!cleanRef || /^(https?:|data:|blob:|mailto:|tel:|#)/i.test(cleanRef)) {
    return null;
  }
  const baseParts = baseFilePath.split("/").slice(0, -1);
  const refParts = cleanRef.startsWith("/") ? [] : baseParts;
  const segments = [...refParts, ...cleanRef.replace(/^\/+/, "").split("/")];
  const resolved: string[] = [];
  for (const seg of segments) {
    if (!seg || seg === ".") continue;
    if (seg === "..") resolved.pop();
    else resolved.push(seg);
  }
  return resolved.join("/");
}

const BRIDGE_SCRIPT = `<script>
(function () {
  function send(payload) {
    try {
      if (window.ReactNativeWebView && typeof window.ReactNativeWebView.postMessage === "function") {
        window.ReactNativeWebView.postMessage(JSON.stringify(payload));
      }
    } catch (_) {}
  }
  var origError = console.error;
  console.error = function () {
    var msg = Array.prototype.slice.call(arguments).map(function (a) {
      return typeof a === "string" ? a : (a && a.message) || String(a);
    }).join(" ");
    send({ type: "preview:console-error", message: msg });
    if (origError) origError.apply(console, arguments);
  };
  window.addEventListener("error", function (e) {
    if (e && e.target && (e.target.tagName === "SCRIPT" || e.target.tagName === "LINK" || e.target.tagName === "IMG")) {
      send({ type: "preview:resource-error", resource: e.target.src || e.target.href || "unknown" });
      return;
    }
    send({
      type: "preview:runtime-error",
      message: (e && e.message) || "Runtime error",
      line: e && e.lineno ? Number(e.lineno) : undefined,
      column: e && e.colno ? Number(e.colno) : undefined
    });
  }, true);
  window.addEventListener("unhandledrejection", function (e) {
    var reason = e && e.reason ? (e.reason.message || String(e.reason)) : "Unhandled promise rejection";
    send({ type: "preview:runtime-error", message: reason });
  });
  window.addEventListener("DOMContentLoaded", function () {
    send({ type: "preview:ready", title: document.title || "" });
  });
})();
</script>`;

export function buildPreviewDocument(
  files: PreviewFileEntry[],
  entryPath: string,
): PreviewBuildResult {
  const entry = files.find((f) => f.path === entryPath) || detectEntryFile(files, entryPath);
  if (!entry) {
    return {
      html: "<!DOCTYPE html><html><body><p>No HTML entry file found.</p></body></html>",
      entryPath: "",
      missingAssets: [],
    };
  }

  const fileMap = new Map<string, PreviewFileEntry>();
  for (const f of files) {
    fileMap.set(f.path.toLowerCase(), f);
  }

  const missingAssets: string[] = [];
  let html = entry.content || "";

  // Inline local <link rel="stylesheet" href="...">
  html = html.replace(
    /<link\b[^>]*rel=["']stylesheet["'][^>]*href=["']([^"']+)["'][^>]*\/?>/gi,
    (fullTag, href: string) => {
      const resolved = resolveRelativePath(entry.path, href);
      if (!resolved) return fullTag;
      const asset = fileMap.get(resolved.toLowerCase());
      if (!asset) {
        missingAssets.push(resolved);
        return fullTag;
      }
      return `<style data-nexpulse-src="${resolved}">\n${asset.content}\n</style>`;
    },
  );

  // Inline local <script src="..."></script>
  html = html.replace(
    /<script\b[^>]*src=["']([^"']+)["'][^>]*>\s*<\/script>/gi,
    (fullTag, src: string) => {
      const resolved = resolveRelativePath(entry.path, src);
      if (!resolved) return fullTag;
      const asset = fileMap.get(resolved.toLowerCase());
      if (!asset) {
        missingAssets.push(resolved);
        return fullTag;
      }
      const safeJs = asset.content.replace(/<\/script>/gi, "<\\/script>");
      return `<script data-nexpulse-src="${resolved}">\n${safeJs}\n</script>`;
    },
  );

  // Inject CSP & bridge safely in <head> or top of document
  const cspMeta = `<meta http-equiv="Content-Security-Policy" content="default-src 'self' 'unsafe-inline' 'unsafe-eval' data: blob:; connect-src 'none';">`;
  if (/<head\b[^>]*>/i.test(html)) {
    html = html.replace(/<head\b[^>]*>/i, (m) => `${m}\n${cspMeta}\n${BRIDGE_SCRIPT}`);
  } else if (/<html\b[^>]*>/i.test(html)) {
    html = html.replace(/<html\b[^>]*>/i, (m) => `${m}\n<head>${cspMeta}\n${BRIDGE_SCRIPT}</head>`);
  } else {
    html = `<!DOCTYPE html><html><head>${cspMeta}\n${BRIDGE_SCRIPT}</head><body>${html}</body></html>`;
  }

  return { html, entryPath: entry.path, missingAssets };
}

export function parsePreviewBridgeMessage(raw: string): PreviewBridgeEvent | null {
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed.type !== "string" || !ALLOWED_BRIDGE_TYPES.has(parsed.type)) {
      return null;
    }
    if (parsed.type === "preview:ready") {
      return {
        type: "preview:ready",
        title: typeof parsed.title === "string" ? parsed.title.slice(0, 120) : undefined,
      };
    }
    if (parsed.type === "preview:console-error") {
      return {
        type: "preview:console-error",
        message: String(parsed.message || "Console error").slice(0, 500),
      };
    }
    if (parsed.type === "preview:runtime-error") {
      return {
        type: "preview:runtime-error",
        message: String(parsed.message || "Runtime error").slice(0, 500),
        line: typeof parsed.line === "number" ? parsed.line : undefined,
        column: typeof parsed.column === "number" ? parsed.column : undefined,
      };
    }
    if (parsed.type === "preview:resource-error") {
      return {
        type: "preview:resource-error",
        resource: String(parsed.resource || "unknown").slice(0, 200),
      };
    }
    return null;
  } catch {
    return null;
  }
}
