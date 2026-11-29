# AI Approval And Rollback

## Purpose

Explain how AI-proposed changes move from pending proposal to applied change and
back.

## Architecture

Proposals live in the AI service database with a unique partial index per
owner/project/conversation/turn. Approval and rollback are internal routes called
by the AI service, which forwards to the file service.

## Component responsibilities

- AI service: creates proposals, computes diffs, stores snapshots.
- File service: applies or rolls back changes with conflict detection.
- Gateway: proxies approve/reject/rollback with internal auth.

## Data flow

1. Proposal created with status `pending`, expiresAt +30m.
2. User approves: status becomes `applying`; file changes are applied.
3. Rollback: status `rolling_back`, then `rolled_back` with before-content
   snapshots.

## API endpoints

- `POST /api/ai/proposals/:proposalId/approve`
- `POST /api/ai/proposals/:proposalId/reject`
- `POST /api/ai/proposals/:proposalId/rollback`

## Source files

- `backend/services/ai/src/controllers/proposal.controller.js`
- `backend/services/ai/src/models/aiProposal.model.js`
- file service apply/rollback code.

## Data models

- Proposal statuses: pending, applying, applied, rejected, failed, conflict,
  rolling_back, rollback_failed, rolled_back.

## Authentication and authorization

Internal secret plus user/project ownership checks; users can only act on their
own proposals.

## Error handling

Conflicts (`409`), failures (`failed`), rollback failures (`rollback_failed`).

## Configuration

Expiry window, retention via TTL index.

## Testing procedures

`backend/services/ai/test/proposalController.test.js`.

## Known limitations

- Rollback requires before-content snapshots; environments without snapshots
  cannot roll back.
- Pending proposals expire; expired proposals are not auto-applied.