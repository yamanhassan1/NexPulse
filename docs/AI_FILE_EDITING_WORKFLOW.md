# AI File Editing Workflow

## Purpose

Describe how the AI proposes file changes and how they are applied.

## Architecture

The graph exposes tools: `get_tree`, `get_file`, and `propose_changes`. Only
`propose_changes` can produce mutations, and it never writes files directly.

## Component responsibilities

- AI: plans and builds structured change sets.
- File service: applies approved changes inside a transaction-like flow with
  revision checks and conflict handling.
- Gateway: proxies proposal approve/reject/rollback routes.

## Data flow

1. User sends a message in Build or Agent mode.
2. The graph calls `propose_changes`; it creates an `AiProposal` with status
   `pending` and a 30 minute expiry.
3. The stream emits `proposal_created`.
4. The user approves or rejects; approval applies changes, rollback restores the
   last applied state.

## API endpoints

- `POST /api/ai/chat`
- `POST /api/ai/proposals/:proposalId/approve`
- `POST /api/ai/proposals/:proposalId/reject`
- `POST /api/ai/proposals/:proposalId/rollback`

## Source files

- `backend/services/ai/src/graph/tools.js`
- `backend/services/ai/src/controllers/proposal.controller.js`
- `backend/services/ai/src/models/aiProposal.model.js`
- `backend/services/ai/src/utils/fetchFileAPIs.js`
- file service proposal endpoints.

## Data models

- Proposal changes: operation, fileId, parentId, parentPath, path, previousPath,
  name, before/after content, baseRevision, diff.

## Authentication and authorization

Only Build and Agent modes may propose; Ask mode cannot. Ownership and project
scoping are enforced.

## Error handling

Invalid proposals, duplicate paths, sensitive content, oversize content, and
rollback failures map to proposal statuses (`failed`, `conflict`,
`rollback_failed`).

## Configuration

Proposal expiry (30 minutes), max changes (20), max content size (20k chars per
file, 100k total).

## Testing procedures

`backend/services/ai/test/proposalController.test.js`, `fileTools.test.js`.

## Known limitations

- Approval applies changes; no automatic merge policies beyond revision checks.
- Rollback depends on stored before-content snapshots.