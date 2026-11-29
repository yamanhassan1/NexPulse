# Monaco AI Synchronization

## Purpose

Describe how the browser Monaco editor, the AI context, and the AI service stay
synchronized.

## Architecture

- `frontend/src/components/editor/CodeEditor.jsx` lazy-loads `MonacoEditor`.
- `frontend/src/components/editor/MonacoEditor.jsx` mounts Monaco with the
  configured language worker.
- `frontend/src/utils/aiContext.js` builds editor context and hashes revisions.
- `backend/services/ai/src/utils/editorContext.js` sanitizes and hashes context.

## Component responsibilities

- Monaco editor lifecycle, theme, language, workers, keybindings.
- Browser builds editor context; AI service validates it.

## Data flow

1. User types in Monaco; dirty buffers tracked via `bufferStatus`.
2. Editor context built with file path, file id, content, selection, cursor.
3. Revision hash computed with WebCrypto SHA-256.
4. AI uses context for reads; proposals snapshot `sourceRevision`.

## API endpoints

- None new; editor context is part of AI chat requests.

## Source files

- `frontend/src/components/editor/MonacoEditor.jsx`
- `frontend/src/components/editor/CodeEditor.jsx`
- `frontend/src/components/editor/editorConfig.js`
- `frontend/src/components/editor/editorKeybindings.js`
- `frontend/src/utils/aiContext.js`
- `backend/services/ai/src/utils/editorContext.js`

## Data models

- Revision: SHA-256 hex over file id + path + content.

## Authentication and authorization

Editor context is scoped to the authenticated user and project.

## Error handling

Missing revision for dirty buffers is rejected; sanitized contexts drop content
for sensitive paths.

## Configuration

Worker registration, theme, language mapping.

## Testing procedures

Frontend unit tests for editor context; editor-related component tests where
present.

## Known limitations

- Synchronization is per-turn; live collaboration is not implemented.
- Dirty-buffer tracking depends on the editor reporting status.