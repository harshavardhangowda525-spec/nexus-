# NEXUS

An autonomous AI team you direct like a company. You give a mission; **ATLAS** plans it into a task graph, and four specialists carry it out on their own isolated computers:

| Agent | Role | Computer |
|---|---|---|
| **ATLAS** | Coordinator: plans, delegates, tracks dependencies, writes the final report | Orchestrator |
| **FORGE** | Engineer: writes and tests code, uses git | Docker container, no network |
| **SCOUT** | Researcher: searches and reads the web, takes screenshots, cites sources | Chromium (Playwright) in Docker, web access only through an auditing gateway |
| **PULSE** | Marketing: strategy, copy, scripts, calendars | Shared project files |
| **LEDGER** | Operations: milestones, quotes, client communication | Shared project files; anything external needs your approval |

The web app shows the mission as light: ATLAS is a liquid orb, the specialists orbit it, particles stream to whoever is working, messages fly between them as comets, and completions fire shockwaves. Every motion is driven by a real backend event. Nothing animates on a timer, and progress is never estimated.

## Architecture

```
apps/web        Next.js 15 + React 19 + three.js (WebGL stage with bloom), live over WebSocket
apps/server     Fastify API, WebSocket, BullMQ worker, orchestrator, model gateway, sandboxes
packages/shared Event and view types shared by both
sandbox/        Browser worker (runs inside the browser container), optional slim exec image
scripts/        sandbox setup, scripted mock model (dev/test only), test DB reset
```

- **Orchestration.** `POST /api/missions` queues a planning job. ATLAS proposes a plan through a `submit_plan` tool; the plan is validated (schema, unique keys, known dependencies, available agents, no cycles) and stored as tasks plus a final report task. The scheduler queues tasks whose dependencies are complete, one active task per agent, and finishes the mission when all are done.
- **Agent runner.** A tool-use loop per task that checkpoints after every step in Postgres, so a crashed or retried job resumes where it stopped. Between steps it honours pause/cancel, the mission budget and the step limit, and delivers teammates' messages. Tools are allow-listed per agent and validated with zod.
- **Events.** Every change is written to `events` and published on Redis; the API pushes it to browsers over `/api/ws`. Browser frames are streamed but not stored.
- **Model gateway.** One interface over Anthropic (official SDK; default `claude-opus-5-5`, effort control, server-side refusal fallbacks), OpenAI-compatible APIs, Google Gemini and Ollama. Retries with backoff, token usage and cost per call, per-mission budgets. Unknown models are recorded as *unpriced*, not as free. Each agent can use a different model.
- **Approvals.** LEDGER's `request_approval` parks the task. Your decision is recorded; approved actions go to the outbox. No email/CRM transport ships yet, so approved items are stored as `undeliverable` and the agent is told they were not sent.

## Security model

- **Agent computers**: one container per agent per mission, `--network none`, read-only root, `--cap-drop ALL`, `no-new-privileges`, non-root user, memory/CPU/PID limits, command timeouts. Only the project folder and `/tmp` are writable. Model-generated commands never run on the host.
- **Browser**: Chromium in its own container on a dedicated Docker network, reaching the web only through the egress gateway. The gateway requires a per-sandbox token, allows ports 80/443 only, blocks private, loopback, link-local and metadata addresses (also after DNS resolution), applies allow/deny lists, and writes every new host to the audit log. In production, firewall the browser network so the gateway is its only route out.
- **Files**: agents read and write through host-side tools that confine paths to the project, lexically and after resolving symlinks, and never write through a symlink. Site previews are served with a CSP sandbox (opaque origin), so agent-written scripts cannot use your session.
- **Prompt injection**: web pages, files, search results and teammates' messages are wrapped as untrusted data, and the system prompts tell agents not to follow instructions inside them. External actions are enforced server-side through approvals, whatever the model says.
- **Accounts**: scrypt password hashes, hashed session tokens in httpOnly SameSite cookies, roles (owner, admin, operator, viewer), origin and JSON checks on mutations. Provider keys are encrypted with AES-256-GCM (`NEXUS_MASTER_KEY`) and never returned to the browser. The Anthropic adapter never falls back to credentials in the server's own environment.
- **Audit**: sign-ins, configuration changes, missions, approvals and egress are recorded in `audit_log` (Settings → audit via `GET /api/audit`).

## Run it locally

Requirements: Node 22+, and Docker for the agent computers (or E2B, below). Postgres and Redis can be local or hosted.

```bash
npm install
```

```bash
npm run sandbox:setup
```

```bash
cp .env.example .env
```

Fill in `.env`: at minimum `DATABASE_URL` and `NEXUS_MASTER_KEY` (`openssl rand -base64 32`). Then:

```bash
npm run migrate
```

```bash
npm run dev
```

Open http://localhost:3000, create the owner account, then go to **Workforce**: add a model connection, press **Test**, and assign a model to each agent. Agents without a model stay offline and say so.

### Database: Supabase, Neon or local

- **Supabase**: set `DATABASE_URL` to the Supabase Postgres URL with `sslmode=require` (SSL is handled automatically). Run `npm run migrate` with the direct URL (port 5432); the pooled URL (port 6543) is fine for the app.
- **Neon**: the same, with the Neon connection string; migrate with the direct (non-pooled) URL.
- **Local**: `docker compose --profile local-db up -d postgres`, then `DATABASE_URL=postgres://nexus:nexus@127.0.0.1:5432/nexus`.

**Supabase Auth (optional)**: set `SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` to sign people in through Supabase. NEXUS still keeps its own workspace memberships, roles and httpOnly session cookies. Leave them empty to use the built-in accounts.

### Redis (optional for one machine)

BullMQ and live fan-out use Redis (`REDIS_URL`, local or Upstash). If Redis is not reachable, or `REDIS_URL=memory`, NEXUS runs the queue and events in memory inside the API process. That suits a single machine; use Redis for separate workers or durable queues.

### Agent computers: Docker or E2B

By default FORGE's computer is a local Docker container (`npm run sandbox:setup` pulls the image). To run it in E2B cloud sandboxes instead, set `SANDBOX_PROVIDER=e2b` and `E2B_API_KEY`; NEXUS also falls back to E2B automatically when Docker is unavailable and a key is set. SCOUT's browser always runs in Docker behind the egress gateway.

### Model providers

| Connection | Base URL | Example model |
|---|---|---|
| Anthropic | default | `claude-opus-5-5` |
| OpenAI-compatible: OpenAI | `https://api.openai.com/v1` | your model id |
| OpenAI-compatible: Groq | `https://api.groq.com/openai/v1` | `llama-3.3-70b-versatile` |
| Google Gemini | default | `gemini-2.5-pro` |
| Ollama | `http://127.0.0.1:11434/v1` | any installed model |

For Ollama and OpenAI-compatible connections, Workforce lists the models the provider reports. Groq requests honour its rate-limit `Retry-After` and keep older tool output compact to stay inside token-per-minute limits.

### Open it on your phone

`HOST=0.0.0.0` and the web dev server listen on your network. Add your computer's LAN (or Tailscale) address to `WEB_ORIGIN`, for example `http://192.168.1.20:3000`, restart, and open that address on your phone. The live socket connects to the same host on port 4000 automatically (`NEXT_PUBLIC_WS_ORIGIN` or `NEXT_PUBLIC_WS_URL` override it).

### Docker Compose

`docker-compose.yml` runs Redis, the API, a separate worker and the web app from this folder (add `--profile local-db` for Postgres). Build the web app first with `npm run build`. The API and worker mount the Docker socket, which is root-equivalent access to the host: run the stack only on a machine you control.

### Trying it without an API key

`npm run mock-llm` starts a **scripted, OpenAI-compatible stand-in** on `http://127.0.0.1:4010/v1`. It is not an AI model: it replays a fixed physiotherapy-website mission so you can see the whole pipeline (real Docker computers, real browser, approvals, events, UI) without spending money. Add it in Workforce as an OpenAI-compatible connection with any key, and model `nexus-mock`.

## Tests

| Command | What it covers |
|---|---|
| `npm run test:unit` | Crypto, passwords, path confinement (traversal, symlinks), plan validation, egress policy, every provider adapter against a fake of its real HTTP API, retries, pricing |
| `npm test` | The above plus the end-to-end mission: real Postgres, Redis, BullMQ, Docker computers, Playwright browser and egress gateway with the scripted model. Checks the deliverables, a failing-then-passing test run in FORGE's sandbox, browser frames over the WebSocket, agent messages, the approval gate and outbox, audit entries, sandbox cleanup and sandbox isolation (no network, read-only system) |
| `npm run test:e2e` | Drives the web app in Chromium: sign-up, setup state, connecting a model, launching the mission, approving from the card, the report, deliverables with version history, Library and Insights |

The integration and UI tests need Docker, the sandbox images and a `nexus_test` database. Set `PW_CHROMIUM_PATH` to use an existing Chromium for the UI test.

## Known limits

- No email, CRM or invoicing transports yet: approved actions are stored in the outbox, not delivered.
- The API needs the Docker socket to create agent computers (or E2B for FORGE). Run it on a machine you control, or move sandbox control to a separate service.
- The live socket connects to the API port directly (port 4000 on the same host). In production, serve both from one origin and set `NEXT_PUBLIC_WS_URL`.
- In-memory mode (no Redis) is single-process: queued work is lost if the process stops.
- Real-model behaviour has been verified against each provider's API format, not against live paid models. Connect a key and use **Test** in Workforce to confirm yours.
