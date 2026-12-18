# Project-Wide Search and Replace

Text search across every file of one project, with an optional replace. The
endpoint lives in the file service behind the gateway; details are in the
[API reference](../backend/api-reference.md).

## Endpoints

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/file/search/:projectId` | Matching lines with file path, line, column and preview |
| POST | `/api/file/search/:projectId/replace` | Replace one result or all matches |

Both require the gateway session cookie and are owner-scoped (`404` otherwise).

## Search semantics

- Query: 1–200 characters.
- Options: case-sensitive, whole word, regular expression, extension filter,
  directory filter, limit (1–200) and offset.
- Literal queries are escaped; whole-word wraps the pattern in `\b`.
- Results are grouped by file by the clients.

## Safety and work limits

- Skipped: excluded directories (`node_modules`, `.git`, build outputs, caches,
  virtualenvs, …), sensitive files (`.env*`, keys, service account files), binary
  files and files over 2 MB.
- Caps: 2,000 scanned files, capped matches, 1.5-second wall-clock deadline.
- Regular expressions are length-limited and screened for nested/stacked
  quantifiers before compilation; invalid patterns return `400`.

## Replace semantics

- `mode: "all"` replaces every match in every file that passes the same filters.
- `mode: "one"` replaces exactly the match at a result's file/line/column and
  verifies the matched text.
- Every write is an **optimistic conditional update**: the file's content must
  still equal what was scanned, so a concurrent edit is never overwritten.
- A stale result returns `409` with a re-search instruction.
- Literal replacements never interpret `$`; regex replacements support groups.
- Caps: 1,000 replacements and the same deadline.

## Web UI

Editor activity bar → **Search**:

- Query input with Case / Word / Regex toggles and an extension filter.
- Results grouped per file with line numbers and previews; load-more.
- Clicking a result opens the file and reveals the line in Monaco.
- Replacement input with Replace one (per result) and Replace all (confirmed).

## Mobile UI

Project workspace → **Search**:

- Query input, option chips, extension filter and run action.
- Grouped results with line previews and load-more.
- Tapping a result opens the editor at the matching line.
- Replacement input with per-result replace and confirmed Replace all.

## Testing

- Unit tests: query normalization, exclusions, sensitive paths, extension and
  directory filters, matchers, regex validation/ReDoS heuristic, line/column
  matches, limits, replacement semantics and stale positions.
- Integration on a real project: full search, extension filter, regex + limit,
  invalid/unsafe regex, unauthorized user, missing query, replace-one, stale
  replace `409`, replace-all restoration.

## Limitations

- Full-file scans per request (no index or ripgrep); large projects rely on the
  caps and deadline.
- No replace preview or per-file replace-all.
- Results are line-based previews, not full match ranges.
