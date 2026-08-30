# Nodal

Nodal is a research instrument for the UTC2704 programme. It combines Team 2's collaborative modelling environment with the wider programme's AI tutoring direction:

- `/` is the public landing page for the programme, research question, and two project tracks.
- `/studio` is the project entry screen for the collaborative modelling product.
- `/studio/[sessionId]` is the interactive Studio: a shared causal loop and stock-and-flow diagram editor, local simulation runner, model inspector, issue list, and grounded guide prompt.
- `/account/analytics` is the signed-in user's local activity summary.
- `/admin` is the local study administration console for assigning a research condition to signed-in users and individual projects.
- `/admin/analytics` is the local study-operations summary for routing and model readiness.

## Research focus

The product is not being evaluated simply as a nicer Vensim replacement, and the study is not asking whether an LLM can generate a complete model. The editor, collaboration, validation, and SFD simulation provide the instrument. Team 2's research question is:

> How should an AI use model state, temporal context, and project history to decide when and how to intervene during Systems Dynamics modelling?

The controlled comparison is between three support conditions using the same modelling task, interface, diagnostics, instructions, and time allowance:

| Condition | Support |
| --- | --- |
| Conventional | Editor, validation, and simulation; no graph-aware AI guidance |
| Reactive | Graph-aware help only after the learner explicitly asks |
| Autonomous | The policy evaluates relevant events and possible impasse; it may choose to observe silently |

The outcomes of interest are model quality, Systems Thinking reasoning, independent recovery, transfer to a new problem, AI reliance, and whether interventions were judged necessary. The proposal describes the main three-condition evaluation as individual-use; collaboration is a product capability and should be held constant or studied separately rather than accidentally becoming a second experimental variable. See [Study environments](./docs/study-environments.md) for the fuller rationale and measurement boundary.

The initial implementation keeps the browser experience intentionally small and readable. The Studio is canvas-first: a single dotted field, a compact tool dock, optional context panels, and a simulation result sheet keep the model in focus. It supports shared model operations: adding, moving, renaming, and connecting variables are broadcast to other open clients, applied idempotently, and persisted in the browser for reloads. The canvas can be panned and zoomed, collaborators appear as avatars in the top-right editor header, and their live canvas cursors carry their names. The built-in 24-step SFD simulation uses deterministic Euler integration: stocks hold initial levels, flow equations are evaluated at each step, `flow → stock` adds a rate, and `stock → flow` subtracts a rate. It is available without a backend and reports equation and structure issues instead of inventing a trend. When InsForge is configured, the same operation, cursor, and presence messages also use the `studio:<sessionId>` realtime channel for cross-device projects.

The current prototype also provides a functional local configuration and support seam for the experiment. `/admin` lists signed-in users known to the current browser, assigns each a pseudonymous participant code and one of the three conditions, and keeps a project-level fallback assignment. A user assignment takes precedence when that user opens the Studio. Reactive requests and autonomous checks now pass through the local rule policy and Ollama phrasing route. The offline-trained classifier, consented research trace, and secure cross-device administration remain the next research slice rather than being implied by the local prototype.

Models can be exported as versioned JSON from the Studio's More menu (`⌘ / Ctrl + E`) and imported into another project (`⌘ / Ctrl + I`). Import validates node and arrow references, preserves polarity, connection style, and SFD fields, and broadcasts the replacement model to connected collaborators.

## Run locally

```bash
pnpm install
pnpm dev
```

Open [http://localhost:3000](http://localhost:3000), sign in, then choose Open studio. The Studio, project editor, Account, Analytics, and Admin routes require a signed-in identity. New projects start blank and persist locally without environment variables. Open `/profile` to change the display name, Fluent avatar, and cursor color shown to collaborators. Open `/account/analytics` for a personal local activity summary, or `/admin` and `/admin/analytics` to configure and review study routing for users and projects created in this browser.

For InsForge integration, copy `.env.example` to `.env.local`, provide the project URL and public key, and enable a `studio:*` realtime channel pattern in the InsForge project. Sign-in and profile updates use InsForge Auth and SSR cookies. The integration boundary is in `src/lib/insforge.ts`; the collaboration adapter is in `src/lib/collaborative-session.ts`. If InsForge is not configured, the sign-in screen provides an email/password account stored locally with a browser-side password hash, while same-origin tabs use `BroadcastChannel` plus local storage automatically. Local sign-in is suitable for the prototype only and is not a production security boundary.

The reactive and autonomous guide uses a local Ollama server when available. Ollama defaults to the installed `llama3.2:latest` model, a small local model that keeps memory and response cost low while following the support instructions more reliably than the smaller legacy models. Start Ollama before `pnpm dev`; set `OLLAMA_MODEL` in `.env.local` only if a different local model is needed. The browser never calls Ollama directly: `/api/intervention` chooses the approved intervention level and asks Ollama only to phrase that scoped response. If Ollama is unavailable or its output fails the safety shape, the safe local fallback keeps the guide usable and labels the response as a fallback.

## Project map

- [PRD.md](./PRD.md) — product requirements, scope, acceptance criteria, and delivery slices.
- [design.md](./design.md) — visual system, page structure, typography, color, and motion decisions.
- [AGENTS.md](./AGENTS.md) — repository conventions for future contributors and agents.
- [CLAUDE.md](./CLAUDE.md) — concise implementation context for coding assistants.
- [docs/architecture.md](./docs/architecture.md) — route, collaboration, and intervention flow diagrams.
- [docs/persistence.md](./docs/persistence.md) — normalized node/arrow persistence contract, indexes, batch mutations, and InsForge migration boundary.
- [docs/study-environments.md](./docs/study-environments.md) — research differentiation, testable conditions, and the local admin assignment workflow.
- [canopy.json](./canopy.json) — architecture-as-code map for Canopy.

## Technical direction

Next.js App Router, TypeScript, React Flow, shadcn/ui patterns, Tailwind CSS, and an SVG-first graph surface form the current frontend. InsForge is the planned backend for authentication, project persistence, realtime collaboration, study assignments, storage, and server-side functions. The product does not require the existing Go/Docker runtime for the web prototype.
