# AI Workspace Architecture

## Purpose

Explain how the NexPulse AI service reads and inspects the project workspace
through the file service, and how that fits the Ask/Build/Agent chat modes.

## Architecture

```mermaid
flowchart LR
    B["Browser"] --> G["Gateway :8000"]
    G -->|"/api/ai/chat"| AI["AI service :8004"]
    AI -->|"/tree/:projectId"| F["File service :8003"]
    AI -->|"/:id"| F
    F --> M[("MongoDB")]
```

The AI service never talks to MongoDB for project files. It calls the file
service over the internal HTTP API and receives a JSON payload per tool call.

## Component responsibilities

- AI service: owns the LangGraph state machine, the LLM streaming loop, usage
  limits, and the tool registry.
- File service: owns project file trees, folder structure, and file content.
- Gateway: authenticates the user, forwards the internal credential, proxies the
  AI routes.

## Data flow

1. The browser sends `POST /api/ai/chat` with project id, mode, message, and
   optional editor context.
2. The gateway adds `x-user-id` and the internal secret, then proxies to the AI
   service.
3. The AI service validates ownership, checks usage limits, and streams SSE
   events.
4. The graph calls tools such as `get_tree` and `get_file`; file tools call the
   file service with the same internal credential and user id.

## API endpoints

- Gateway: `POST /api/ai/chat` (streamed), `GET /api/ai/models`,
  `GET|POST /api/ai/conversations`, `PATCH|DELETE /api/ai/conversations/:id`,
  proposal routes under `/api/ai/proposals/:proposalId/...`.

## Source files

- `backend/services/ai/src/index.js`
- `backend/services/ai/src/routes/ai.route.js`
- `backend/services/ai/src/controllers/ai.controller.js`
- `backend/services/ai/src/graph/graph.js`
- `backend/services/ai/src/graph/tools.js`
- `backend/services/ai/src/utils/fetchFileAPIs.js`
- `backend/services/ai/src/utils/editorContext.js`
- `backend/services/ai/src/utils/fileDiff.js`

## Data models

- `AiConversation` stores owner, project, mode, model, and a bounded message
  history.
- `AiProposal` stores owner, project, conversation, turn, summary, changes,
  status, and expiry.

## Authentication and authorization

Internal services share a secret; the gateway forwards the user id. The AI
service verifies project ownership before tool execution.

## Error handling

Tool failures are returned as structured tool errors and surfaced through SSE
`tool_error` events; the stream ends with `error` or `done`.

## Configuration

`AI_SERVICE_URL`/`FILE_SERVICE_URL`, `OPENROUTER_API_KEY`, `AI_MODEL`,
`AI_REQUESTS_PER_HOUR`, `AI_DAILY_TOKEN_LIMIT`, `AI_DAILY_COST_LIMIT_USD`.

## Testing procedures

AI service unit tests with `node --test`; file tool tests mock the file service
clients.

## Known limitations

- The file service URL and internal timeouts are configuration values.
- The AI service does not cache file content between turns.