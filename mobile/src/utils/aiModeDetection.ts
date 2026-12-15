import type { AiMode } from "../types/api";

// Port of frontend/src/utils/aiModeDetection.js. The rules are kept identical
// so web and mobile infer the same mode for the same prompt. Do not diverge:
// if the web heuristic changes, mirror it here.

const AGENT_PATTERNS = [
  /\b(multi[- ]?step|step[- ]by[- ]?step|end[- ]to[- ]?end)\b/,
  /\b(investigate|audit|trace|diagnose)\b/,
  /\b(plan|prepare)\b.*\b(implementation|proposal|task|changes?)\b/,
  /\b(inspect|analy[sz]e|review)\b.*\b(project|codebase|repository|repo)\b/,
  /\b(across|through(?:out)?) the (project|codebase|repository|repo|app)\b/,
  /\b(find|locate)\b.*\b(and|then)\b.*\b(fix|update|change)\b/,
  /\b(migrate|refactor)\b.*\b(project|codebase|all files|everywhere)\b/,
];

const BUILD_VERBS = [
  "create", "add", "implement", "write", "generate", "build", "scaffold",
  "update", "edit", "modify", "rename", "move", "delete", "remove", "refactor",
  "fix", "patch", "convert", "extract", "split", "merge", "install", "set up",
  "setup", "replace", "insert", "append", "prepend", "clean up", "rewrite",
];

const ASK_VERBS = [
  "explain", "describe", "summarize", "summarise", "review", "suggest",
  "help", "understand", "what", "how", "why", "when", "where", "which",
  "who", "difference", "compare", "document",
];

const hasVerb = (text: string, verbs: string[]): boolean =>
  verbs.some((verb) =>
    new RegExp(`\\b${verb.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(text),
  );

/**
 * Returns "agent", "build" or "ask" for a prompt.
 *
 * - agent: multi-step / project-wide investigation and planning
 * - build: prompts that ask for files or code to be created or changed
 * - ask: everything else, and read-only questions about code
 */
export const detectAiMode = (prompt: string): AiMode => {
  const text = String(prompt || "").toLowerCase().trim();
  if (!text) return "ask";

  if (AGENT_PATTERNS.some((pattern) => pattern.test(text))) return "agent";

  const asks = hasVerb(text, ASK_VERBS);
  const builds = hasVerb(text, BUILD_VERBS);

  // A mutation verb wins over a question word ("how do I fix X?" still edits),
  // but a pure question or review request stays read-only.
  if (builds && !asks) return "build";
  if (builds && asks) {
    const startsAsQuestion =
      /^(what|how|why|when|where|which|who|is|are|can|could|should|does|do|did)\b/.test(
        text,
      );
    return startsAsQuestion ? "ask" : "build";
  }
  return "ask";
};

export default detectAiMode;
