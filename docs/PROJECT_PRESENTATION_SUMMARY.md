# NexPulse — Complete Project Summary

**Web + Backend Presentation Edition**  
**Last updated:** 15 December 2026  
**Scope:** The React web client, the Express gateway, all backend services, the AI workspace, the Docker terminal, and the billing foundation.

### Contents

| Section | Section |
| --- | --- |
| [1. One-Slide Overview](#1-one-slide-overview) | [11. AI Platform Deep Dive](#11-ai-platform-deep-dive) |
| [2. What the Product Does](#2-what-the-product-does) | [12. Billing Foundation](#12-billing-foundation) |
| [3. Technology Stack](#3-technology-stack) | [13. Security and Reliability](#13-security-and-reliability) |
| [4. System Architecture](#4-system-architecture) | [14. Testing and Verification](#14-testing-and-verification) |
| [5. Service Catalog](#5-service-catalog) | [15. Running the Project Locally](#15-running-the-project-locally) |
| [6. End-to-End Flows](#6-end-to-end-flows) | [16. Repository Map](#16-repository-map) |
| [7. Web Application](#7-web-application) | [17. Current Limitations and Next Milestones](#17-current-limitations-and-next-milestones) |
| [8. Backend Services](#8-backend-services) | [18. Presentation Screenshot Plan](#18-presentation-screenshot-plan) |
| [9. API Surface](#9-api-surface) | [19. Short Glossary](#19-short-glossary) |
| [10. Data Model](#10-data-model) | [20. Final Summary](#20-final-summary) |

---

## 1. One-Slide Overview

NexPulse is a **browser-based AI coding workspace**. A user signs in, creates or imports a project, edits its files in a Monaco-powered IDE, previews the result, asks an AI assistant for help, reviews AI-generated file changes before they are applied, and runs commands in a sandboxed Docker terminal.

The product is built as a **microservice backend behind a single API gateway**, with:

- **React 19 + Vite** frontend
- **Express 5** services on Node.js
- **MongoDB + Mongoose** for durable data
- **Redis** for sessions, caches, limits, and distributed coordination
- **Firebase Authentication** for identity
- **OpenRouter + LangGraph** for the AI agent
- **Docker + node-pty + Socket.IO** for isolated terminals
- **Integer-only micro-USD/NAC billing foundation** for future monetisation

> **Key product idea:** the AI can inspect and propose changes, but it cannot silently write to a project. Every file change is reviewed and approved by the user.

### Project at a Glance

| Metric | Value |
| --- | ---: |
| Backend services behind one gateway | **5** |
| AI modes | **3** (Ask, Build, Agent) |
| Billing models | **8** |
| Wallet credit buckets | **4** + reserved |
| Default trial | **7 days / 500 NAC** |
| Default plans | **4** |
| Default credit packs | **5** |
| AI test suite | **75 passing** |
| Billing tests | **40 passing** |
| Frontend unit tests | **160 passing, 1 known theme failure** |

### Implementation Status

| Area | Status |
| --- | --- |
| Web dashboard, editor, preview, themes | **Implemented** |
| Authentication, sessions, gateway | **Implemented** |
| Project and file services | **Implemented** |
| AI chat, tools, proposals, rollback | **Implemented** |
| Docker terminal and governance | **Implemented** |
| Billing models, indexes, seeding | **Implemented** |
| Wallet debit/credit and reservation engine | **Next milestone** |
| Payments, billing APIs, admin UI | **Not yet implemented** |

---

## 2. What the Product Does

| Area | Capability |
| --- | --- |
| **Identity** | Google and email/password sign-in through Firebase; server-side token verification; local user records |
| **Sessions** | Redis-backed 7-day sessions in an `httpOnly` cookie; session restore after reload |
| **Dashboard** | All projects, starred projects, search, create project, import a local folder |
| **Project management** | Create, open, rename, star/unstar, delete |
| **File workspace** | File/folder tree, create, rename, delete, copy, cut, paste, drag-and-drop, deep copy |
| **Import / export** | Import a folder from disk; export the project as a ZIP with binaries included |
| **Editor** | Monaco editor, tabs, autosave, save shortcut, undo/redo, format document, find/replace, minimap, quick open, command palette |
| **Preview** | Sandboxed in-editor iframe preview of `index.html` with CSS/JS asset inlining and debounced reloads |
| **AI assistant** | Ask, Build, and Agent modes; streaming responses; conversation history; model selector; editor context |
| **AI safety** | File changes are proposals with diffs; approve, reject, or roll back; revision checks prevent overwriting newer files |
| **Terminal** | Real browser terminal backed by a Docker sandbox, PTY, resource limits, idle timeouts, and session recovery |
| **Themes / UX** | Light and dark themes, responsive layout, toasts, loading/empty/error states, keyboard navigation |
| **Billing foundation** | Plans, credit packs, subscriptions, wallet, append-only ledger, usage reservations/records, trial policy, idempotent seeding |

---

## 3. Technology Stack

| Layer | Technology |
| --- | --- |
| **Frontend** | React 19, Vite 8, React Router 7, Redux Toolkit, Tailwind CSS 4, Motion, Monaco Editor, xterm.js, Socket.IO client |
| **Gateway** | Node.js, Express 5, `express-http-proxy`, cookie-parser, CORS, morgan |
| **Services** | Node.js, Express 5, Mongoose |
| **Identity** | Firebase Authentication client SDK and `firebase-admin` |
| **AI** | LangChain, LangGraph, `@langchain/openrouter`, Zod |
| **Data** | MongoDB, Redis (`ioredis`) |
| **Terminal** | Socket.IO, `node-pty`, Docker |
| **Testing** | Node.js built-in test runner, MongoDB integration tests, Playwright available for E2E |
| **Tooling** | ESLint, Vite build, nodemon, Docker Compose for Redis |

---

## 4. System Architecture

```mermaid
flowchart LR
    subgraph Client
        B["Browser<br/>React + Vite<br/>:5173"]
    end

    subgraph Public
        G["API Gateway<br/>Express<br/>:8000"]
    end

    subgraph Internal
        A["Auth Service<br/>:8001"]
        P["Project Service<br/>:8002"]
        F["File Service<br/>:8003"]
        I["AI Service<br/>:8004"]
        T["Terminal Service<br/>:8005"]
    end

    subgraph Data
        M[("MongoDB")]
        R[("Redis")]
        FB[("Firebase Auth")]
    end

    subgraph Runtime
        OR["OpenRouter"]
        DK["Docker Sandboxes"]
    end

    B -->|"all /api/* calls<br/>session cookie"| G
    G -->|"/api/auth/*"| A
    G -->|"/api/project/*"| P
    G -->|"/api/file/*"| F
    G -->|"/api/ai/*<br/>SSE streaming"| I
    G -->|"/socket.io<br/>WebSocket proxy"| T

    A -->|"verify ID token"| FB
    A --> M
    P --> M
    F --> M
    I --> M
    T --> M

    A --> R
    G --> R
    P --> R
    F --> R
    I --> R
    T --> R

    P -->|"project root operations"| F
    I -->|"read files, validate revisions"| F
    I -->|"LLM calls"| OR
    T -->|"PTY inside container"| DK
```

### Architectural Rules

1. **The browser only knows the gateway.** Internal services are not public.
2. **The gateway authenticates once.** Protected requests receive `x-user-id` plus internal service credentials.
3. **Each service owns its data.** Auth owns users, Project owns project records, File owns the file tree, AI owns conversations/proposals/billing, Terminal owns runtime sessions.
4. **MongoDB is the source of truth.** Redis is for sessions, cache, rate limits, reservations, and coordination.
5. **Heavy or risky work is isolated.** AI changes are proposals; terminal commands run in a restricted Docker container.

---

## 5. Service Catalog

| Component | Port | Responsibility | Durable Data |
| --- | --- | --- | --- |
| **Frontend** | `5173` | UI, routes, Redux state, editor, AI sidebar, terminal, preview | Browser storage for theme/editor preferences |
| **Gateway** | `8000` | Public entry point, CORS, cookies, CSRF guard, rate limits, request IDs, proxying, WebSocket upgrade auth | None |
| **Auth service** | `8001` | Firebase token verification, user upsert, Redis session create/delete | `users` |
| **Project service** | `8002` | Project CRUD, starred list, recent ordering, 5-minute Redis cache | `projects` |
| **File service** | `8003` | File tree, content, import/export, soft delete/restore, revisions, quotas, workspace sync | `files` |
| **AI service** | `8004` | Chat SSE, conversations, model catalog, AI tools, proposals, usage metering, billing foundation | `aiconversations`, `aiproposals`, billing collections |
| **Terminal service** | `8005` | Socket.IO PTY sessions, Docker sandbox, resource governance, workspace synchronization | Redis reservations; files via File service |
| **Redis** | `6379` | Sessions, caches, rate limits, AI usage counters, terminal reservations, distributed locks | Ephemeral |
| **MongoDB** | external | Users, projects, files, conversations, proposals, billing records | Durable |
| **Firebase** | external | Identity provider | External |
| **OpenRouter** | external | LLM provider gateway | External |
| **Docker** | local/daemon | Terminal sandbox runtime | Ephemeral containers |

> The repository also contains a separate Expo mobile client that shares the same `/api/*` gateway. This summary focuses on the web and backend implementation.

---

## 6. End-to-End Flows

### 6.1 Login

```mermaid
sequenceDiagram
    participant B as Browser
    participant FB as Firebase
    participant G as Gateway
    participant A as Auth Service
    participant M as MongoDB
    participant R as Redis

    B->>FB: Sign in with Google or email/password
    FB-->>B: Short-lived Firebase ID token
    B->>G: POST /api/auth/login { token }
    G->>G: Login rate limit
    G->>A: Proxy POST /login
    A->>FB: verifyIdToken(token)
    FB-->>A: Verified uid, email, profile
    A->>M: Find user by firebaseUid or create one
    M-->>A: User document
    A->>R: SET session-<uuid> with 7-day TTL
    A-->>G: 200 public user + Set-Cookie
    G-->>B: Session cookie stored by browser
```

**Important details**

- The frontend never sends a password to NexPulse.
- The session cookie is `httpOnly`, so JavaScript cannot read it.
- A login is not successful unless the Redis session is written.
- `GET /api/me` restores the user after a page reload.

### 6.2 Protected API Request

```mermaid
sequenceDiagram
    participant B as Browser
    participant G as Gateway
    participant R as Redis
    participant S as Internal Service
    participant M as MongoDB

    B->>G: GET /api/project (cookie attached)
    G->>R: GET session-<uuid>
    alt session missing or invalid
        G-->>B: 401 unauthorized
    else Redis unavailable
        G-->>B: 503 session store unavailable
    else valid session
        R-->>G: Public user payload
        G->>S: Forward request with x-user-id + internal secret
        S->>M: Query scoped to owner/user
        M-->>S: Data
        S-->>G: JSON response
        G-->>B: JSON response
    end
```

### 6.3 AI Chat and Safe File Changes

```mermaid
sequenceDiagram
    participant U as User
    participant FE as React AI Sidebar
    participant G as Gateway
    participant AI as AI Service
    participant LG as LangGraph Agent
    participant FS as File Service
    participant M as MongoDB

    U->>FE: Ask, Build, or Agent prompt
    FE->>G: POST /api/ai/chat (SSE request)
    G->>AI: Proxy with x-user-id
    AI->>M: Load/create conversation and validate turn
    AI-->>FE: SSE start
    AI->>LG: Run agent with project tools

    LG->>FS: get_tree / get_file / search_project
    FS-->>LG: Project context
    LG-->>AI: Answer or propose_changes
    AI->>M: Save AiProposal and assistant message
    AI-->>FE: SSE message / tool events / proposal_created
    AI-->>FE: SSE usage + done

    U->>FE: Review diff and click Approve
    FE->>G: POST /api/ai/proposals/:id/approve
    G->>AI: Proxy approval
    AI->>FS: Apply validated changes with revision checks
    FS-->>AI: Applied changes
    AI->>M: Update proposal status and applied changes
    AI-->>FE: Result
```

**Why this matters:** the AI is powerful enough to inspect the project and prepare changes, but the user remains the final authority. Approval is not automatic.

### 6.4 Terminal Session

```mermaid
sequenceDiagram
    participant B as Browser
    participant G as Gateway
    participant T as Terminal Service
    participant R as Redis
    participant D as Docker
    participant F as File Service

    B->>G: Socket.IO connection with session cookie
    G->>R: Validate session
    G->>T: Proxy WebSocket upgrade with x-user-id
    B->>T: terminal:init { projectId, cols, rows }
    T->>R: Reserve session and resource budget
    T->>F: Acquire synchronized project workspace
    T->>D: Start restricted PTY container
    T-->>B: terminal:ready
    B->>T: terminal:write / terminal:resize
    T-->>B: terminal:data
    T->>F: Sync file changes back to project
    B->>T: terminal:close or disconnect/idle timeout
    T->>D: Stop and remove container
    T->>R: Release reservation
```

### 6.5 Billing Initialization on AI Startup

```mermaid
flowchart TD
    A["AI process starts"] --> B["Connect to MongoDB"]
    B --> C{"Database ready?"}
    C -->|"No"| D["Keep existing startup behavior<br/>no seeding"]
    C -->|"Yes"| E["Create declared indexes<br/>on every billing model"]
    E --> F["Seed missing plans, packs, trial policy"]
    F --> G["$setOnInsert only<br/>never overwrite admin edits"]
    G --> H["Billing ready"]
    E -->|"Index failure"| I["Log clear error<br/>exit process 1"]
    F -->|"Seed failure"| I
```

---

## 7. Web Application

### 7.1 Routes

| Route | Page | Access |
| --- | --- | --- |
| `/signin` | Sign-in page | Public |
| `/` | Dashboard with all/starred projects | Protected |
| `/project/:id` | Full IDE workspace for one project | Protected |
| `/terms` | Terms page | Public |
| `/privacy` | Privacy page | Public |
| `*` | 404 page | Public |

### 7.2 Frontend Architecture

```mermaid
flowchart TD
    App["App.jsx<br/>session bootstrap + routes"] --> SignIn["SignIn"]
    App --> Dashboard["Dashboard"]
    App --> ProjectPage["ProjectPage"]
    App --> Legal["Legal"]
    App --> NotFound["NotFound"]

    Dashboard --> UserNavbar["UserNavbar"]
    Dashboard --> Sidebar["Sidebar"]
    Dashboard --> ProjectsSection["ProjectsSection"]
    ProjectsSection --> ProjectCard["ProjectCard"]
    Dashboard --> CreateModal["CreateProjectModel"]
    Dashboard --> Import["Local folder import"]

    ProjectPage --> ProjectView["ProjectView"]
    ProjectView --> TopBar["TopBar"]
    ProjectView --> ActivityBar["ActivityBar"]
    ProjectView --> Explorer["Explorer + tree"]
    ProjectView --> Tabs["EditorTabs"]
    ProjectView --> FileViewer["FileViewer / MonacoEditor"]
    ProjectView --> Header["EditorHeader"]
    ProjectView --> AI["AiChatSidebar"]
    ProjectView --> Preview["Preview iframe"]
    ProjectView --> Terminal["ProjectTerminal / xterm.js"]
```

### 7.3 Dashboard

- Two views: **All projects** and **Starred projects**.
- Search filters by project name and description.
- Create project modal.
- Import a folder directly from the local filesystem.
- Project cards show name, description, last-opened/updated context, star state, and actions.
- Optimistic UI updates with rollback and toast messages.
- Empty, loading, and error states are explicit.
- Responsive layout with a collapsible sidebar.

### 7.4 Editor Workspace

| Feature | Implementation |
| --- | --- |
| File tree | Recursive tree with Material folder icons and keyboard navigation |
| File operations | Create file/folder, rename, delete, copy, cut, paste, drag-and-drop |
| Undo delete | Soft-deleted subtree can be restored from the toast |
| Tabs | Multiple open files with dirty-state tracking |
| Editor | Monaco with syntax highlighting and language detection |
| Autosave | Debounced save while typing; explicit save shortcut |
| Formatting | JSON and brace-language formatting; indentation-sensitive files preserved |
| Navigation | Quick Open, command palette, reveal-in-explorer |
| Import | Local folder/file import with binary detection |
| Export | ZIP export including folders and binary files |
| Preview | Sandboxed iframe rendering of `index.html`, linked CSS, and JS |
| Editor context | Active file, selection, unsaved buffer, and revision passed to AI |

### 7.5 AI Workspace

- Sidebar with **Ask**, **Build**, and **Agent** modes.
- Mode auto-detection from the prompt plus manual override.
- Model selector populated from the AI service model catalog.
- Conversation history with rename/delete and pagination.
- Streaming response activity, tool status, and errors.
- Active editor context panel.
- Proposal cards with file-level diffs.
- Approve, reject, and rollback actions.
- Dirty-buffer and stale-revision protections before applying changes.

### 7.6 Preview, Themes, and Accessibility

- **Preview** is client-side: it reads project HTML/CSS/JS, inlines local assets, and renders inside a sandboxed iframe.
- **Themes** include 14 built-in editor themes: One Dark Pro, Dracula, GitHub Dark Dimmed, Tokyo Night Storm, Night Owl, Nord, Catppuccin Mocha, Ayu Mirage, Material Palenight, Deep Ocean, Cursor Dark, GitHub Light, One Light, and Solarized Light. The preference is saved between visits.
- **Accessibility** includes ARIA tree roles, focus handling, keyboard shortcuts, reduced-motion support, and semantic labels.
- **Resilience** includes an error boundary, session-error retry screen, and toasts.

### 7.7 Frontend State and API Layer

- **Redux Toolkit** stores the current user and project collections.
- **React Context** stores theme and toast state.
- **Axios** is configured with `withCredentials` for the session cookie.
- **Fetch + SSE parser** handles streamed AI responses and retries.
- Local storage stores theme and editor settings.

---

## 8. Backend Services

### 8.1 Gateway

**Responsibilities**

- Single public API entry point.
- CORS with configured origins and credentials.
- `cookie-parser` for the session cookie.
- Request IDs and security headers.
- CSRF/origin guard for unsafe browser requests.
- Login, write, import, and export rate limiting.
- Session validation with Redis.
- Adds trusted `x-user-id` and internal service headers.
- Streams AI responses without buffering.
- Authenticates WebSocket upgrades before proxying to Terminal.
- Health and readiness endpoints.

**Middleware order**

```text
Observability
→ Request ID + security headers
→ CORS
→ Cookie parser
→ HTTP logging
→ CSRF guard
→ Route-specific rate limits / JSON limits
→ protect (session)
→ Proxy to service
```

### 8.2 Auth Service

- Verifies Firebase ID tokens with `firebase-admin`.
- Upserts a local user by `firebaseUid`.
- Handles concurrent first-login races through the unique index.
- Creates a random session UUID and stores the public user in Redis for 7 days.
- Sets an `httpOnly` session cookie.
- Deletes the Redis session and clears the cookie on logout.
- Exposes `/health` and `/ready`.

**User model:** `firebaseUid`, `name`, `email`, `avatar`, timestamps. `firebaseUid` is stripped from JSON responses.

### 8.3 Project Service

- Create, list, read, rename, star/unstar, and delete projects.
- Every query is scoped to the authenticated owner.
- Updating `lastOpenedAt` keeps “recent” ordering meaningful.
- Redis caches `projects-<userId>` and `starred-projects-<userId>` for 5 minutes.
- Cache is invalidated on create, open, star, rename, and delete.
- Project creation also creates the root folder through the File service; failure rolls back the project record.

### 8.4 File Service

- Stores folders and files in one tree using `parentId`.
- Text files use `utf8`; binaries use `base64`.
- Unique active-name constraint per `(projectId, parentId, name)`.
- Soft delete with a batch ID enables one-step restore.
- Copy/move operations validate ownership and tree structure.
- Import supports local folder payloads; export builds a ZIP.
- Content revisions are SHA-256 based and used by AI approval checks.
- Workspace sync endpoint keeps terminal-side changes and the web editor consistent.
- Quotas:
  - Max file size: **6 MB** by default.
  - Max project size: **32 MB** by default.
  - Max project files: **2,000** by default.
  - Distributed Redis lock around quota-changing operations.

### 8.5 AI Service

- Streams chat responses over Server-Sent Events.
- Persists conversations and messages.
- Validates model IDs against the OpenRouter catalog.
- Runs a LangGraph agent with read-only project tools and a proposal tool.
- Supports `ask`, `build`, and `agent` modes.
- Enforces per-mode tool-call limits.
- Handles turn idempotency and replays cached responses.
- Validates active editor context against the authoritative file revision.
- Records AI usage in Redis (tokens/cost) and enforces daily/hourly limits.
- Stores AI proposals with TTL and revision metadata.
- Seeds plans, credit packs, and trial policy on startup.
- Owns the billing models and initialization lifecycle.

### 8.6 Terminal Service

- Socket.IO server behind the gateway.
- Each session runs in a Docker container with:
  - read-only root filesystem
  - `--cap-drop=ALL`
  - `no-new-privileges`
  - non-root user
  - CPU, memory, and PID limits
- Uses `node-pty` to run a real shell inside the container.
- Per-user, per-project, and host-wide capacity reservations in Redis.
- Creation rate limits, idle timeout, reconnect grace period, and maximum session duration.
- Workspace synchronization with the File service.
- Orphan cleanup and instance heartbeat for crash recovery.
- Session events: `terminal:init`, `terminal:write`, `terminal:resize`, `terminal:close`, `terminal:resume`; server events include `terminal:ready`, `terminal:data`, `terminal:exit`, and `terminal:error`.

### 8.7 Shared Infrastructure

`backend/shared/` contains:

- Redis client
- Internal service authentication
- HTTP error handling
- Request observability
- Distributed locks
- Graceful shutdown and server timeouts
- Controller helpers and validation

---

## 9. API Surface

All public endpoints are under the gateway at `http://localhost:8000`.

| Group | Representative Endpoints | Purpose |
| --- | --- | --- |
| **Auth** | `POST /api/auth/login`, `POST /api/auth/logout` | Sign in/out and create/destroy sessions |
| **Current user** | `GET /api/me` | Restore the signed-in user |
| **Projects** | `GET/POST /api/project`, `GET/PATCH/DELETE /api/project/:id`, `PATCH /api/project/:id/star` | Project CRUD and starred state |
| **Files** | `GET /api/file/tree/:projectId`, `POST /api/file/create-file`, `PATCH /api/file/update/:id`, `PATCH /api/file/move`, `PATCH /api/file/restore/:batchId` | File tree and content operations |
| **Import/export** | `POST /api/file/import`, `GET /api/file/export/:projectId` | Local import and ZIP export |
| **Workspace sync** | `GET /api/file/workspace/:projectId`, `POST /api/file/workspace/:projectId/sync` | Synchronize terminal and editor state |
| **AI models** | `GET /api/ai/models` | Available model catalog |
| **AI conversations** | `GET/POST /api/ai/conversations`, `GET/PATCH/DELETE /api/ai/conversations/:id` | Chat history management |
| **AI chat** | `POST /api/ai/chat` | Streamed assistant response |
| **AI proposals** | `POST /api/ai/proposals/:id/approve`, `.../reject`, `.../rollback` | Review and apply changes |
| **Terminal** | `/socket.io` | Socket.IO terminal transport |
| **Health** | `GET /`, `GET /health`, `GET /ready` | Gateway health and readiness |

**Authentication rule:** after login, all protected calls use the browser’s `session` cookie. The frontend does not resend the Firebase token.

---

## 10. Data Model

### 10.1 Core Collections

```mermaid
erDiagram
    USER ||--o{ PROJECT : owns
    USER ||--o{ FILE : owns
    PROJECT ||--o{ FILE : contains
    FILE ||--o{ FILE : parent_of
    USER ||--o{ AI_CONVERSATION : owns
    PROJECT ||--o{ AI_CONVERSATION : has
    AI_CONVERSATION ||--o{ AI_PROPOSAL : produces
    USER ||--o{ AI_PROPOSAL : owns

    USER {
        ObjectId _id PK
        string firebaseUid UK
        string name
        string email UK
        string avatar
        date createdAt
        date updatedAt
    }

    PROJECT {
        ObjectId _id PK
        ObjectId owner FK
        string name
        string description
        boolean starred
        date lastOpenedAt
        date createdAt
        date updatedAt
    }

    FILE {
        ObjectId _id PK
        ObjectId owner FK
        ObjectId projectId FK
        ObjectId parentId FK
        string name
        string type
        string encoding
        string content
        boolean isDeleted
        string deletedBatch
    }

    AI_CONVERSATION {
        ObjectId _id PK
        ObjectId owner FK
        ObjectId projectId FK
        string title
        string mode
        string model
        array messages
    }

    AI_PROPOSAL {
        ObjectId _id PK
        ObjectId owner FK
        ObjectId projectId FK
        ObjectId conversationId FK
        string status
        array changes
        date expiresAt
    }
```

### 10.2 Billing Collections

```mermaid
erDiagram
    USER ||--o| BILLING_WALLET : owns
    USER ||--o{ BILLING_SUBSCRIPTION : subscribes
    USER ||--o{ BILLING_LEDGER_ENTRY : owns
    BILLING_WALLET ||--o{ BILLING_LEDGER_ENTRY : records
    BILLING_WALLET ||--o{ BILLING_USAGE_RESERVATION : reserves
    BILLING_USAGE_RESERVATION ||--o| BILLING_USAGE_RECORD : settles
    BILLING_PLAN ||--o{ BILLING_SUBSCRIPTION : defines
    BILLING_TRIAL_POLICY ||--o{ BILLING_SUBSCRIPTION : trial_policy
```

> `BILLING_PLAN` is linked to a subscription by `planSlug` rather than a Mongo `_id`, so plan copy can be edited without rewriting subscriptions.

### 10.3 Collection Reference

| Collection | Model | Key Fields / Constraints |
| --- | --- | --- |
| `users` | `User` | Unique `firebaseUid`, unique `email` |
| `projects` | `Project` | `owner`, `name`, `description`, `starred`, `lastOpenedAt`; owner + updatedAt indexes |
| `files` | `File` | `owner`, `projectId`, `parentId`, `name`, `type`, `encoding`, `content`, `isDeleted`; unique active name per folder |
| `aiconversations` | `AiConversation` | `owner`, `projectId`, `title`, `mode`, `model`, messages (max 100) |
| `aiproposals` | `AiProposal` | `owner`, `projectId`, `conversationId`, `changes`, `status`, `expiresAt` (TTL), unique per turn |
| `billingplans` | `BillingPlan` | Unique `slug`, prices, currency, included credits, tier, modes, limits, features, config version |
| `creditpacks` | `CreditPack` | Unique `slug`, `priceMicro`, `nac`, currency, purchase limits, config version |
| `billingsubscriptions` | `BillingSubscription` | Auth `User._id` reference, `planSlug`, interval, status, period/trial dates |
| `billingwallets` | `BillingWallet` | **Unique `userId`**, four integer NAC buckets, reserved balance, version |
| `billingledgerentries` | `BillingLedgerEntry` | Immutable append-only entry, unique `idempotencyKey`, bucket-level before/after balances |
| `billingusagereservations` | `BillingUsageReservation` | Unique `idempotencyKey`, status, reserved/settled NAC, bucket allocations, expiry |
| `billingusagerecords` | `BillingUsageRecord` | Token counts, provider cost, retail NAC, pricing version, settlement status |
| `billingtrialpolicies` | `BillingTrialPolicy` | Unique `slug`, trial days, credits, max model tier, modes, config version |

### 10.4 Key Relationships

- One **User** owns many **Projects**.
- One **Project** owns a recursive **File** tree.
- One **User** owns many **AI conversations** and **proposals**.
- One **User** has exactly **one wallet**.
- A wallet has many ledger entries, reservations, and usage records.
- A subscription points to the existing Auth **User `_id`**; billing does not create a second user collection.
- A subscription’s existence alone does **not** grant access; entitlement resolution is a separate future step.

---

## 11. AI Platform Deep Dive

### 11.1 Modes

| Mode | What it can do | Write access |
| --- | --- | --- |
| **Ask** | Answer questions, explain code, review files, search the project | None; read-only |
| **Build** | Generate or update code as a reviewable proposal | Proposal only |
| **Agent** | Perform multi-step project analysis, then propose a consolidated change set | Proposal only |

### 11.2 Agent Loop

```mermaid
flowchart TD
    START["User prompt"] --> AGENT["LangGraph Agent"]
    AGENT -->|"Tool calls"| TOOLS["Read-only tools<br/>get_tree / get_file / search_project"]
    TOOLS --> AGENT
    AGENT -->|"Change request"| PROPOSE["propose_changes"]
    PROPOSE --> SAVE["Save AiProposal<br/>with diffs + revisions"]
    SAVE --> AGENT
    AGENT -->|"Final answer"| DONE["Stream message + done"]
    SAVE --> REVIEW["User reviews proposal"]
    REVIEW -->|"Approve"| APPLY["Apply changes with revision checks"]
    REVIEW -->|"Reject"| REJECT["Mark rejected"]
    REVIEW -->|"Rollback"| ROLLBACK["Restore previous state"]
```

### 11.3 Tools

- `get_tree` — inspect the project structure, with a node cap.
- `get_file` — read a file by ID or path; folder IDs are rejected.
- `search_project` — search project content.
- `propose_changes` — create a reviewable proposal with up to 20 changes.

### 11.4 Streaming Events

| Event | Meaning |
| --- | --- |
| `start` | Request accepted; includes conversation and turn IDs |
| `message` | Assistant text delta or final message |
| `tool_start` | The agent started a tool call |
| `tool_result` | A tool returned successfully |
| `tool_error` | A tool failed |
| `proposal_created` | A reviewable change set is ready |
| `usage` | Token/cost summary |
| `done` | Stream completed |
| `error` | Request failed |

### 11.5 Proposal Safety

- The AI cannot call direct file-write tools.
- Build and Agent modes must use `propose_changes`.
- Proposals include per-file diffs and base revisions.
- Approval rechecks the current file revision.
- Stale revisions and changed active editor buffers are rejected.
- Deletions require explicit confirmation.
- Proposals expire automatically through a TTL index.
- Approval, rejection, and rollback are auditable through proposal status.

### 11.6 Current Usage Controls

- Redis hourly request limit per user.
- Daily token and estimated cost budget.
- Usage summary emitted to the frontend.
- Daily counters reset by UTC day.

> **Important:** these Redis limits are the current live controls. They are not yet connected to the new wallet/ledger billing system.

---

## 12. Billing Foundation

### 12.1 Design Rules

- Money is stored as **integer micro-USD**.
- Credits are stored as **integer NAC**; `1 NAC = $0.001 = 1,000 micro-USD`.
- No floating-point money, negative balances, `NaN`, or infinity.
- Currency is explicit (`USD`).
- Wallet buckets are separate, so free, subscription, promotional, and purchased credits remain distinguishable.
- Ledger entries are append-only and immutable.
- Every financial mutation is designed around an idempotency key.
- Seeding is idempotent and never overwrites administrator edits.
- Billing initialization fails loudly if indexes or seeds fail.

### 12.2 Models

| Model | Purpose |
| --- | --- |
| `BillingPlan` | Plan catalog: price, included credits, tier, modes, limits, features |
| `CreditPack` | One-time credit products |
| `BillingSubscription` | User subscription state and period/trial dates |
| `BillingWallet` | One wallet per user with four credit buckets + reserved balance |
| `BillingLedgerEntry` | Append-only record of every credit/debit |
| `BillingUsageReservation` | Amount held before an AI request |
| `BillingUsageRecord` | Actual tokens, provider cost, retail NAC, pricing version |
| `BillingTrialPolicy` | Default trial: 7 days, 500 NAC, Pro-tier model access |

### 12.3 Wallet Buckets

| Bucket | Wallet Field | Meaning |
| --- | --- | --- |
| Free | `freeMonthlyBalance` | Free monthly allowance |
| Included | `subscriptionMonthlyBalance` | Credits included with a plan |
| Promotional | `promotionalBalance` | Campaign or bonus credits |
| Purchased | `purchasedBalance` | Credits bought through packs |
| Reserved | `reservedBalance` | Held against in-flight requests |

Spending order is already defined by `entitlements.js`: **free → included → promotional → purchased**.  
Wallet virtuals expose `totalBalance` and `availableBalance` (total minus reserved).

### 12.4 Ledger Rules

- `amountNac` must be a positive integer.
- `balanceBefore` and `balanceAfter` are bucket-level values.
- A debit cannot take a bucket below zero.
- `balanceAfter` must equal `balanceBefore ± amountNac`.
- `idempotencyKey` is unique.
- Existing documents cannot be saved, updated, replaced, or deleted.
- Bulk writes are rejected.
- Ledger entries only have `createdAt`; there is no `updatedAt`.

### 12.5 Reservation and Usage States

**Reservation statuses:** `reserved`, `settled`, `released`, `refunded`, `expired`.

**Usage record statuses:** `pending`, `settled`, `failed`, `released`.

The reservation lifecycle is modelled, but the engine that actually reserves, settles, refunds, or expires credits is intentionally not implemented in this milestone.

### 12.6 Seed Defaults

#### Plans

| Plan | Monthly | Annual | Included NAC | Model Tier |
| --- | ---: | ---: | ---: | ---: |
| Free | $0.00 | $0.00 | 100 | 0 |
| Starter | $9.99 | $99.90 | 4,000 | 1 |
| Pro | $19.99 | $199.90 | 10,000 | 2 |
| Ultra | $39.99 | $399.90 | 20,000 | 3 |

#### Credit Packs

| Pack | Price | NAC |
| --- | ---: | ---: |
| Mini | $4.99 | 4,990 |
| Developer | $9.99 | 9,990 |
| Pro | $19.99 | 19,990 |
| Power | $49.99 | 49,990 |
| Studio | $99.99 | 99,990 |

#### Trial Policy

- Slug: `default`
- Duration: **7 days**
- Credits: **500 NAC**
- Max model tier: **2**
- Modes: Ask, Build, Agent
- Active: yes

### 12.7 Seeding and Initialization

- `seedBillingDefaults()` upserts by stable `slug` using `$setOnInsert`.
- Existing documents are preserved; administrator edits are never overwritten.
- `updatedAt` is not bumped on existing documents.
- Duplicate-key races are treated as “already seeded”.
- `initializeBillingDatabase()`:
  1. Refuses to run unless MongoDB is ready.
  2. Calls `createIndexes()` on all billing models.
  3. Seeds missing plans, packs, and trial policy.
  4. Returns insertion/preservation counts.
- The AI service runs this after a successful database connection and exits with code 1 if it fails.

### 12.8 Billing Indexes

| Model | Index |
| --- | --- |
| Plan | unique `slug`; `{ active, sortOrder }` |
| CreditPack | unique `slug`; `{ active, sortOrder }` |
| TrialPolicy | unique `slug` |
| Subscription | `{ userId, status, currentPeriodEnd }`; `{ status, currentPeriodEnd }`; partial provider/external-id index |
| Wallet | unique `userId` |
| LedgerEntry | unique `idempotencyKey`; `{ userId, createdAt, _id }`; `{ walletId, createdAt, _id }` |
| UsageReservation | unique `idempotencyKey`; `{ userId, createdAt }`; `{ walletId, status }`; `{ status, expiresAt }`; `{ requestId, turnId }` |
| UsageRecord | `{ userId, createdAt }`; `{ projectId, createdAt }`; `{ conversationId, turnId }`; `{ reservationId }` |

---

## 13. Security and Reliability

### 13.1 Trust Boundaries

| Boundary | Protection |
| --- | --- |
| Browser → Gateway | CORS with credentials, CSRF/origin guard, `httpOnly` cookie, rate limits |
| Gateway → internal services | `INTERNAL_SECRET`, trusted `x-user-id`, services bound to loopback/internal network |
| Auth → Firebase | `firebase-admin` token verification |
| User → project/file data | Every query is scoped by owner or `x-user-id` |
| AI → files | Read-only tools plus proposal approval; no direct writes |
| AI approval → file service | Revision checks prevent stale overwrites |
| Terminal → host | Docker isolation, dropped capabilities, non-root user, resource limits |
| Financial records | Integer arithmetic, non-negative validators, unique idempotency, append-only ledger |

### 13.2 Operational Safeguards

- Graceful shutdown and request timeouts across services.
- Health and readiness endpoints.
- Request IDs propagated through gateway and services.
- Redis failure handling:
  - Sessions fail closed.
  - Project cache reads fall back to MongoDB.
  - AI/terminal features return clear 503-style errors when required coordination is unavailable.
- Distributed locks around quota and workspace operations.
- Orphan terminal container recovery.
- AI proposal TTL cleanup.
- Billing startup fail-fast on index/seed errors.

### 13.3 Current Limitations

- No roles, admin dashboard, or sharing model.
- No payment provider or checkout flow.
- Billing wallet/ledger operations are not wired into AI chat yet.
- Subscription/trial workflows are not implemented.
- No billing routes or frontend pricing page.
- Model catalog is OpenRouter-only.
- AI usage metering uses Redis floating-point legacy counters, separate from the wallet.
- Preview executes project HTML/CSS/JS in a sandboxed iframe, but broader preview isolation is still a future hardening item.
- Frontend has one known failing theme-contrast test.

---

## 14. Testing and Verification

### 14.1 Verified Results

| Check | Result |
| --- | --- |
| AI full test suite | **75 passed, 0 failed** |
| Billing core tests | **18 passed** |
| Billing model validation tests | **10 passed** |
| Billing MongoDB integration tests | **12 passed** |
| Billing total (core + models + persistence) | **40 passed, 0 failed** |
| Frontend unit tests | **160 passed, 1 failed** |
| Frontend lint | **Passed** |
| Frontend production build | **Passed** (chunk-size warning only) |
| AI syntax checks | Passed for billing modules and tests |
| Billing initialization probe | First run inserted 4 plans, 5 packs, 1 trial policy; second run inserted 0 and preserved all |

### 14.2 Known Pre-Existing Failure

The frontend theme test still reports:

```text
deep-ocean: secondary text 2.80:1 on surface
```

This is a contrast-ratio failure in the `deep-ocean` theme and is unrelated to the billing work. It is intentionally left visible rather than weakening the accessibility threshold.

### 14.3 Test Coverage Areas

- Money conversion and integer invariants.
- Provider cost calculation, cached/reasoning tokens, margin rules.
- Bucket spending order and shortfall behavior.
- Plan/model/mode entitlement rules.
- Billing model validation.
- Wallet uniqueness and non-negative integer balances.
- Ledger append-only behavior and unique idempotency.
- Reservation status and allocation validation.
- Usage record validation.
- Repeated seeding and admin-edit preservation.
- MongoDB index presence.
- AI conversations, proposals, tools, editor context, models, and controller behavior.
- Frontend utilities, themes, and AI mode detection.

---

## 15. Running the Project Locally

### 15.1 Prerequisites

- Node.js **20.19+** or **22.12+**
- MongoDB (local or Atlas)
- Redis
- Firebase project with Google and email/password enabled
- Firebase service account key at `backend/services/auth/serviceAccountKey.json`
- `OPENROUTER_API_KEY` for AI features
- Docker for the terminal service

### 15.2 Start Redis

```bash
docker compose -f backend/docker-compose.yml up -d
```

### 15.3 Install and Start Each Service

```bash
# Shared Redis client
cd backend/shared
npm install
```

```bash
# Auth service — :8001
cd backend/services/auth
npm install
npm run dev
```

```bash
# Project service — :8002
cd backend/services/project
npm install
npm run dev
```

```bash
# File service — :8003
cd backend/services/file
npm install
npm run dev
```

```bash
# AI service — :8004
cd backend/services/ai
npm install
npm run dev
```

```bash
# Terminal service — :8005
cd backend/services/terminal
npm install
npm run dev
```

```bash
# Gateway — :8000
cd backend/gateway
npm install
npm run dev
```

```bash
# Frontend — :5173
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173`.

### 15.4 What Happens on AI Startup

1. AI service listens on `:8004`.
2. It connects to MongoDB.
3. It creates billing indexes.
4. It seeds missing plans, packs, and the trial policy.
5. Repeated restarts preserve existing documents and administrator edits.

---

## 16. Repository Map

```text
NexPulse/
├── backend/
│   ├── gateway/                 # Public API gateway (:8000)
│   ├── services/
│   │   ├── auth/                # Firebase identity + sessions (:8001)
│   │   ├── project/             # Project CRUD + cache (:8002)
│   │   ├── file/                # File tree, content, import/export (:8003)
│   │   ├── ai/                  # AI chat, proposals, billing foundation (:8004)
│   │   └── terminal/            # Docker PTY terminal (:8005)
│   ├── shared/                  # Redis, HTTP, auth, observability, locks
│   └── docker-compose.yml       # Local Redis
├── frontend/
│   ├── src/
│   │   ├── app/                 # Bootstrap and routes
│   │   ├── components/          # UI by feature
│   │   ├── features/            # API clients
│   │   ├── hooks/               # Theme, toast, layout, tabs
│   │   ├── pages/               # Dashboard, SignIn, Project, Legal, 404
│   │   ├── redux/               # User and project slices
│   │   ├── themes/              # Theme definitions
│   │   └── utils/               # Editor, AI, files, ZIP, formatting
│   ├── tests/                   # Unit tests
│   └── e2e/                     # Playwright specs
├── mobile/                      # Expo client (separate from this summary)
├── docs/                        # Architecture and operations documentation
├── postman/                     # API collection
└── README.md
```

---

## 17. Current Limitations and Next Milestones

### Limitations

- No payment provider, checkout, invoice, or webhook integration.
- No wallet debit/credit engine, reservation processing, or monthly reset.
- No billing routes, admin dashboard, or user-facing pricing page.
- No subscription lifecycle workflows or trial enrollment.
- AI chat does not yet reserve or settle credits.
- Only OpenRouter is supported for LLM calls.
- No team collaboration, roles, or project sharing.
- No account deletion or data export flow.
- Preview isolation can be hardened further.

### Next Milestone

**Wallet and ledger transaction engine**

Implement atomic wallet operations on top of the existing billing models:

- Credit and debit with bucket allocation.
- Reserve → settle → refund/release.
- Optimistic concurrency and/or MongoDB transactions.
- Idempotency-key handling.
- Ledger append entries for every mutation.
- Reservation expiration.
- Unit and MongoDB concurrency tests.

After that:

1. Entitlement enforcement in the AI chat path.
2. Subscription and trial workflows.
3. Billing APIs through the gateway.
4. Payment provider integration and webhooks.
5. Admin billing dashboard and pricing page.
6. Plan-aware terminal and file quotas.

---

## 18. Presentation Screenshot Plan

Use this sequence for a clean product story.

| # | Screenshot | What it proves |
| --- | --- | --- |
| 1 | Sign-in page | Firebase-based identity and polished first impression |
| 2 | Dashboard with projects | Project cards, navigation, search, starred view |
| 3 | Create project modal | Simple project creation flow |
| 4 | Editor with file tree and Monaco | Real IDE experience |
| 5 | Preview pane | In-browser rendering of the project |
| 6 | AI Ask mode conversation | Streaming assistant and editor context |
| 7 | AI Build proposal diff | Safe, reviewable AI file changes |
| 8 | Terminal session | Real shell in an isolated Docker sandbox |
| 9 | Architecture diagram from this document | Microservice design and data flow |
| 10 | Billing seed/test output | Plans, credit packs, trial policy, and constraints |
| 11 | Test summary | 75 AI tests, 40 billing tests, frontend build/lint |
| 12 | Repository map | Clear separation of concerns |

### Suggested Captions

- **Dashboard:** “One workspace for projects, files, AI, and terminal.”
- **Editor:** “A browser IDE with tabs, autosave, formatting, and preview.”
- **AI Build:** “The AI proposes; the user approves.”
- **Terminal:** “A real shell, isolated inside a Docker sandbox.”
- **Architecture:** “One gateway, focused services, shared Redis and MongoDB.”
- **Billing:** “Integer-only ledger, idempotent seeds, admin-safe defaults.”

---

## 19. Short Glossary

| Term | Meaning |
| --- | --- |
| **Gateway** | The single public backend entry point |
| **Internal service** | A backend service reachable only through the gateway |
| **Session** | Redis record referenced by an `httpOnly` browser cookie |
| **NAC** | NexPulse AI Credit; 1 NAC = $0.001 |
| **Micro-USD** | One millionth of a US dollar |
| **Bucket** | A separate wallet balance category (free, included, promotional, purchased) |
| **Reservation** | Credits held before an AI request is settled |
| **Ledger** | Append-only financial history |
| **Proposal** | A reviewable set of AI-generated file changes |
| **SSE** | Server-Sent Events used for streaming AI responses |
| **PTY** | Pseudo-terminal used by the terminal service |
| **Idempotency key** | A unique key that prevents duplicate financial operations |
| **Config version** | A version marker on seeded configuration documents |

---

## 20. Final Summary

NexPulse is not a demo-only chat interface. It combines:

- authenticated project management,
- a real file tree and editor,
- local import/export,
- in-browser preview,
- a multi-mode AI coding agent,
- user-approved file modifications,
- a Docker-isolated terminal,
- a multi-service backend with clear ownership,
- and a carefully constrained billing foundation.

The strongest architecture decision is the **separation between AI suggestion and user approval**. The strongest backend decision is the **single gateway with narrow, owner-scoped services**. The strongest foundation for the next phase is the **integer-only, append-only billing model** that is already seeded and indexed without being prematurely wired into payments or access control.
