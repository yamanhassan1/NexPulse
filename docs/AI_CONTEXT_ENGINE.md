# AI Context Engine

## Purpose

Build the bounded editor context that is attached to an AI chat turn.

## Architecture

The context builder lives in the AI service (`backend/services/ai/src/utils/editorContext.js`)
and the browser mirror in `frontend/src/utils/aiContext.js`.

## Component responsibilities

- Sanitize file path, content, selection, cursor, and buffer status.
- Exclude sensitive paths and redact credentials.
- Hash a revision from file id, path, and content.

## Data flow

1. Browser sends editor context (file path, file id, content, selection, cursor,
   bufferStatus, sourceRevision).
2. Browser hashes the revision with WebCrypto SHA-256.
3. AI service sanitizes content and computes its own revision hash.
4. Context is attached to the chat request and stored with the user message.

## API endpoints

- None new; context rides on `POST /api/ai/chat`.

## Source files

- `backend/services/ai/src/utils/editorContext.js`
- `frontend/src/utils/aiContext.js`
- `backend/services/ai/src/controllers/ai.controller.js`

## Data models

- Editor context object: filePath, fileId, content, contentExcluded,
  selection, cursor, bufferStatus, revision, sourceRevision.

## Authentication and authorization

Context is scoped to the authenticated user and project; tool access is checked
against the same user id.

## Error handling

Invalid context returns `null`; the controller rejects contexts whose revision is
missing for dirty buffers.

## Configuration

Constants: max file context chars (20000), max selection chars (4000), max path
chars (512).

## Testing procedures

`backend/services/ai/test/editorContext.test.js` and
`frontend/tests/unit/utils/aiContext.test.js`.

## Known limitations

- Redaction is heuristic; it is not a substitute for not sending secrets.
- Revision hashing uses file id plus content; it does not hash a full buffer
  version when only content is available.