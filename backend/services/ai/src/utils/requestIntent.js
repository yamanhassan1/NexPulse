// Classifies what a chat request actually needs so Ask mode does not explore
// the whole project for a general programming question.

const PROJECT_SIGNALS =
  /\b(project|repo|repository|codebase|workspace|folder|directory|tree|module|package|dependency|dependencies|import|route|endpoint|service|database|schema|middleware|controller|component)\b/i;

const ACTIVE_FILE_SIGNALS =
  /\b(this file|active file|current file|open file|selected|selection|this code|this function|above|here)\b/i;

const PROJECT_WIDE_SIGNALS =
  /\b(entire|whole|every|across|project-wide|codebase-wide|architecture|overview)\b/i;

/**
 * Returns one of:
 * - "general"      answer from knowledge, no project exploration
 * - "active-file"  the editor context is enough (or a single file)
 * - "project"      bounded project lookup
 * - "project-wide" broader, still bounded exploration
 */
export const classifyAiRequest = (message = "", { hasEditorContext = false } = {}) => {
  const text = String(message || "").trim();
  if (!text) return "general";
  if (PROJECT_WIDE_SIGNALS.test(text) && PROJECT_SIGNALS.test(text)) return "project-wide";
  if (hasEditorContext || ACTIVE_FILE_SIGNALS.test(text)) return "active-file";
  if (PROJECT_SIGNALS.test(text)) return "project";
  return "general";
};

/** Maximum filesystem tool calls an intent may use in Ask mode. */
export const toolBudgetForIntent = (intent) =>
  ({
    // A single optional lookup: some models are tool-call-only and cannot
    // answer with an empty tools array, but a general question never needs
    // project exploration.
    general: 1,
    "active-file": 2,
    project: 6,
    "project-wide": 12,
  })[intent] ?? 0;

/** Which read-only tools are exposed for an intent (Ask mode). */
export const toolsForIntent = (intent) =>
  ({
    // No get_tree for general questions: there is nothing to explore.
    general: ["get_file", "search_project"],
    "active-file": ["get_file", "search_project"],
    project: ["get_tree", "get_file", "search_project"],
    "project-wide": ["get_tree", "get_file", "search_project"],
  })[intent] ?? [];
