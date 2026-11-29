# AI Streaming Protocol

## Purpose

Describe the server-sent event protocol used by the AI chat endpoint.

## Architecture

The AI service writes SSE frames from the LangGraph stream; the gateway proxies
the byte stream.

## Component responsibilities

- AI service: emits `start`, `message`, `tool_start`, `tool_result`, `tool_error`,
  `proposal_created`, `usage`, `done`, and `error` events.
- Gateway: streams the upstream body without buffering.
- Browser: consumes the stream in `frontend/src/features/ai.js`.

## Data flow

1. Client posts to `/api/ai/chat`.
2. AI service validates, sets headers, flushes, writes `start`.
3. Graph updates chunks produce `message`, `tool_start`, `tool_result`,
   `tool_error`, and `proposal_created` events.
4. Final assistant message produces `usage` and `done`.
5. Failures produce `error` or an HTTP error response.

## API endpoints

- `POST /api/ai/chat` (SSE).

## Source files

- `backend/services/ai/src/controllers/ai.controller.js`
- `frontend/src/features/ai.js`
- `backend/gateway/src/utils/proxyWithHeaders.js`

## Data models

- Events are named with an `event:` line and a JSON `data:` payload; heartbeat
  comments are sent every 15 seconds.

## Authentication and authorization

User id is forwarded by the gateway; internal secret required.

## Error handling

Stream errors emit `error` events and end the response; client disconnect aborts
the controller.

## Configuration

Heartbeat interval (15000ms), request timeout (180000ms).

## Testing procedures

AI service streaming tests with mocks; frontend stream parser tests.

## Known limitations

- Heartbeat interval is fixed; no dynamic tuning yet.
- Retry behaviour is implemented in the browser client.