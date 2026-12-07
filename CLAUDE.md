# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

GamersPlane is a tabletop RPG community platform. The repo has two active sub-projects:

- `api/` — Python/FastAPI backend (async, SQLAlchemy 2.0, PostgreSQL)
- `frontend/` — React 19 SPA using TanStack Start in SPA mode (no SSR), TanStack Router, TanStack Query

There is also a `cli/` directory for internal tooling and a `docker/` directory for infrastructure config.

## Development Environment

The full stack runs via Docker Compose. The `compose.sh` wrapper handles environment selection:

```bash
# Start in dev mode (Caddy proxy on port 81 by default, set by `PROXY_PORT`; API with hot-reload)
./compose.sh -e dev up

# Optional overlays
./compose.sh -o compose.pgadmin.yml up  # include pgAdmin on :8080
```

The API is exposed at `localhost:8000` directly and via the Caddy proxy.

**Staging and deploy.** Staging runs at `v2.gamersplane.com` on one droplet via `./compose.sh -e staging up -d --build`, with outgoing mail sent through Amazon SES (`EMAIL_*` in `.env`); Caddy is the only edge (nginx is gone) and serves the built SPA. `docs/pre-staging-checklist.md` is the deploy record: update it when touching deploy, mail, or env work, and keep `.env.example` in step with real defaults. `docker/staging/` holds the seed SQL (regenerate with `docker/staging/make_seed`). The v1→v2 data import will live in `migration/` (read its README first); the v1 PHP source is at `~/www/GamersPlane.old/Gamers_Plane`, outside the repo.

## API (`api/`)

**Runtime:** Python 3.13, managed with `uv`. All commands run from `api/`.

```bash
# Install dependencies
uv sync

# Run dev server (with hot-reload)
uv run uvicorn --factory main:create_app --host 0.0.0.0 --reload --app-dir src

# Lint
uv run ruff check src/

# Format
uv run ruff format src/

# Run all tests (via the dockerized API container; the script is at the repo root)
../docker/api_tests

# Run a single test file
../docker/api_tests tests/referral_links/test_routes.py

# Run a single test by name
../docker/api_tests tests/referral_links/test_routes.py::TestGetReferralLinks::test_get_referral_links_is_public
```

`docker/api_tests` (at the repo root, not under `api/`) runs `pytest` inside the `gamersplane-api` container (`docker exec -i -w /app/src gamersplane-api pytest $@`), so the stack must be up (`./compose.sh -e dev up`) before running tests. Tests use a real PostgreSQL database named `{DATABASE_DATABASE}_test`. Migrations run once per session (downgrade to base, then upgrade to head), and each test runs inside a savepoint that is rolled back afterwards (`wrap_in_savepoint` in `tests/conftest.py`; the `client` fixture pulls it in, and tests that don't use `client` request it directly). There is no mocking of the database layer.

**Alembic migrations** live in `api/src/alembic/`. Run via `api/alembic.sh` (from `api/`; it runs `docker compose exec`). Staging has a live database, so schema changes are **new revisions**; edit an existing migration only when explicitly asked to.

## Frontend (`frontend/`)

**Runtime:** Node.js with npm (not pnpm despite pnpm section in package.json).

```bash
# Install dependencies
npm install

# Dev server (port 3000)
npm run dev

# Build
npm run build

# Lint (Biome)
npm run lint

# Format (Biome)
npm run format

# Lint + format + organize imports
npm run check

# Tests (Vitest)
npm test

# Regenerate route tree after adding/removing route files
npm run generate-routes
```

Biome uses tabs for indentation and double quotes for JS/TS strings. The `routeTree.gen.ts` file is auto-generated — never edit it manually.

When referencing an imported CSS module class, always use index/bracket notation (`styles["results"]`), even for a single-word class name that would also work as `styles.results` — consistency over brevity.

**CSS values.** Prefer relative units (`rem`, or `em` when the value should follow the element's own font size) for spacing, type, and component sizing. Keep `px` for hairlines (1–2px borders, strokes, dividers), fixed art or image dimensions, media-query widths (they can't use variables), and minimum touch targets. Before adding a literal color, size, duration, or other repeated value, check `src/styles.css` (`:root`) and the file's own custom properties for one that already exists, and reuse it. If a value repeats within a single file, give it a custom property there. If it is shared across files, put it on `:root`. These are defaults and not hard rules: use judgment where a literal reads better or a value is a one-off.

## Interacting with the Dev Frontend Server

Any time you need to interact with the running frontend dev server — via Claude in Chrome, curl, or any other CLI tool — always target `http://gamersplane.local:3000`. If nothing is running on port 3000, prompt the user to start it (`npm run dev` in `frontend/`) rather than starting it yourself. Never kill or restart the server on port 3000.

## Screenshots and Responsive Checks (Playwright)

Playwright is a devDependency of `frontend/`. Use it for any light/dark or responsive visual review instead of Claude in Chrome: resizing the Chrome window does not change the viewport, so Chrome can't test narrow widths, and its JS tool blocks some page reads.

```bash
# From frontend/, with the dev server running on :3000
npm run screenshots                          # every page in pages.mjs, 3 viewports x 2 schemes
npm run screenshots -- forum-thread-prose    # pages whose name contains the argument
npm run screenshots -- forum-thread --viewport mobile --scheme light
```

- `frontend/screenshots/run.mjs` is the runner. Viewports are mobile 360x800, tablet 768x1024, and desktop 1280x800 (`--viewport`); schemes are light and dark (`--scheme`, set with Playwright's `colorScheme`).
- `frontend/screenshots/pages.mjs` lists the pages (`name`, `path`, `auth`: `out`, `in`, or `both`). Add an entry to cover a new page.
- Logged-in pages sign in as the seeded `Keleth` user and cache the session in `screenshots/.auth.json`.
- Output is full-page PNGs named `{page}-{viewport}-{scheme}.png` in `screenshots/out/`, plus `report.json`. The console also reports horizontal overflow (with the offending elements) and console errors per shot. `out/` and `.auth.json` are gitignored.
- Full-page shots of long pages can be over 10,000 pixels tall, so crop them into screen-sized slices (PIL) before viewing.
- `/forums/thread/5` (page `forum-thread-prose`) is the seeded "Test All Elements" thread, with every prose element, for reviewing prose styling.

## Testing Workflow

After writing or substantially changing a suite of tests (a new test file, or a batch of new tests added to an existing one), spawn a subagent to audit the suite before considering the work done. Run the audit agent after tests are written or updated, but before running the tests. Ask it to flag tests that are low-value: ones that just re-assert a stdlib/framework guarantee rather than our code's behavior, trivial wrappers that don't exercise any real logic or branching, and redundant tests that cover the exact same code path as another test with no meaningfully different input or assertion. It should distinguish that from tests that look similar but exercise genuinely distinct branches (e.g. keep-highest vs. keep-lowest, or three variants of a type flag) — those should be kept. Have it report a verdict (KEEP/CUT/MERGE) per test rather than editing anything itself, then apply the agreed-on edits and re-run the suite.

**End-of-feature test review.** When a feature is done, before it's merged, spawn a subagent (`model: "sonnet"`) to review every test file the feature touched, as whole files and not just the new tests. Have it read the code under test and grep the rest of the suite (including `tests/repositories/` and `test_middleware.py`) for coverage of the same paths. Flag, with a KEEP/CUT/MERGE verdict per test:

- checks that middleware enforces globally, re-tested per endpoint (login is covered by `test_public_routes.py`);
- shared-helper 404/403s re-tested on every route that uses the helper (keep one or two per helper; a route with its own copy of a check still gets a test);
- repository behavior re-tested through a route that adds no logic of its own (keep the repository test);
- plus the per-batch criteria above.

It reports only; apply the agreed cuts, then re-run the suite.

## Implementation Workflow

The main session stays on its current model (Opus) for discussion, planning and review; it doesn't write implementation code itself. Once a plan is agreed with the user, spawn a subagent on Sonnet (`model: "sonnet"`) to do the work. The subagent starts with no context, so brief it fully: the agreed decisions, the exact files involved, the project rules from this file that apply, and the testing workflow above (it spawns the test-audit agent itself, also on Sonnet). Tell it to read files with the Read tool (using offset/limit for partial reads), not `cat`/`sed -n`/`head`/`tail` in Bash, and to change files only with Edit/Write — Bash reads need manual approval. Split large work into phases, with a review between each. When the subagent reports back, review its diff (`git diff`, plus targeted reads only where something needs a closer look) before reporting to the user, and send fixes back to the subagent rather than making them in the main session.

**Commit reminders.** Don't mention uncommitted work in the review you give right after a subagent finishes: it is obviously uncommitted. Remind the user only once the conversation carries on and the work is still uncommitted, at natural boundaries: after a round of adjustments or follow-up tweaks, and before the conversation moves to something slightly different (a new phase, a different feature or topic). Give a one-line summary of what the commit would contain. Run `git status` first and base the reminder on what it shows, since the user often commits silently; if the work is already committed, say nothing. Never commit unless the user says to.

Small fixes (a few lines in one or two files, such as a review nit, a copy change or a one-line bug) are the exception: make them directly in the main session, since briefing a subagent would cost more than the change itself.

## Conventions

Briefing a subagent from this file covers these; they were corrections the user made in practice.

**API**
- Model enum columns use `LabelEnumType(EnumClass, UnderlyingType)` (`app/helpers/enums.py`), never SQLAlchemy's native `Enum` (it creates a Postgres `CREATE TYPE` that survives a table drop and breaks re-running migrations). Alembic revisions write the raw `sa.*` type, not the app's enum class. Use a plain `class X(str, Enum)` unless the enum's `.label` is used server-side.
- The request-body parameter in new FastAPI routes is named `data`. Older routes use `game_data`/`deck_data`; don't change those, and match a sibling file only when editing it.
- Thread-level options are `Thread.Options` flags, not RBAC scopes; forum verbs only gate who may set them.

**Frontend**
- Use the shared RAC wrappers in `src/components/` (`Select`, `Checkbox` with `<label htmlFor>`, `Autocomplete`, …), never native controls; extend the wrapper (e.g. an `ariaLabel` prop) instead of falling back. `Autocomplete` is a bare input-like field with no baked-in label or error markup, it keeps the picked value in the box, and callers build their own list UIs from `items`/`getId`/`getLabel`/`onAction`.
- A popover trigger must toggle (first click opens, second closes): use `usePopoverToggle` (`src/lib/use-popover-toggle.ts`); `MenuTrigger` already toggles.
- Every failed submit or validation shows a visible message near the field or form (`<div className="error" role="alert">` from `field.state.meta.errors`), including custom widgets such as the Editor. Validate on submit as well as blur. Never a silent no-op button or a border-only cue.
- Every input gets a descriptive DOM `name` (e.g. `poll_question`), because password managers treat an unnamed text field as a username. A non-auth field that holds a username, recipient, or search gets a name without `username`/`login`/`email` and spreads `NO_PASSWORD_MANAGER_ATTRS` (`src/lib/constants.ts`); login and register keep the proper `autocomplete` tokens.
- Frontend permission flags are named after the permission (`canWrite`, not `canReply`).
- For an optional route param that is coerced and read in more than one place, use the route-level `params.parse` (e.g. `{-$forumId}` → `Number(params.forumId ?? 0)`); a value read once may be coerced inline.
- Prose rendering is sanitized (`components/tiptap/sanitize-html.ts`): any new node that renders inline `style`, a new iframe host, or a new URL scheme must be added to the sanitizer or it is silently stripped.
- Sheet CSS: `char-sheet.css` holds only the reusable `char-sheet-*` vocabulary; demo-shaped hooks belong in the sheet's schema JSON, never in a helper class.

**Code comments:** comment only a non-obvious why; never narrate the code, explain an absence, or record what changed (also in `~/.claude/CLAUDE.md`; pass it to subagents).

## API Architecture

### App structure

- `src/app/main.py` — `create_app()` factory; wires middleware, CORS, and routers
- `src/app/configs.py` — `ConfigStore` singleton loaded from env vars via `configs.from_env()`
- `src/app/database.py` — `DatabaseSessionManager` with optional SSH tunnel support for remote DB; `DBSessionDependency` is the FastAPI dependency type alias. It commits the session after the request handler returns (and rolls back on exception) — routes and repositories should only `flush()`, never `commit()` or `rollback()` themselves.
- `src/app/middleware.py` — JWT auth (Bearer token) via `validate_jwt`, then `check_authorization`; the `Principal` dependency gives route handlers the current user (`None` on `@public` routes when logged out)
- `src/app/schema_base.py` — `SchemaBase` (Pydantic base class) with a pipeline system for transforming string fields (strip whitespace, nl2br, escape HTML) via `filtered_str()`. The defaults are only `strip_whitespace` and `nl2br`; `escape_html` exists but is opt-in per field, so stored strings are raw (newlines as `<br>`) and templates must escape on output

### Route organization

Each domain has its own directory under `src/app/` (list the directory for the current set) with `routes.py` (new API), and for older domains `legacy_routes.py` (compatibility shim for the old PHP frontend). Newer domains (`threads`, `posts`, `events`, `reports`, `quick_npcs`, `character_sheets`, `forum_subscriptions`, and others) have no legacy routes.

### Auth flow

All routes require authentication by default. Mark a route handler with the `@public` decorator (`app.helpers.decorators`) to allow unauthenticated access; `@requires(...)` gates on global permissions. Auth is resolved per request by the `validate_jwt` and `check_authorization` dependencies wired into `create_app()` (a Bearer token carrying `user_id` and `exp`). Banned or suspended users get a specific 403 on private routes and are treated as guests on `@public` routes. Forum permissions go through the resolver in `app/forums/permissions.py`.

### Models

- `src/app/models/base.py` defines `Base` (SQLAlchemy `DeclarativeBase`), `SoftDeleteMixin` (adds `deleted` timestamp; automatically filtered from all SELECTs via a session event listener), and `TimestampMixin` (`created_at`, `updated_at`)
- `src/app/models/legacy/` — read-only models mapping to the existing MySQL/PostgreSQL schema from the legacy PHP app; used by legacy routes
- `src/app/models/` (non-legacy) — new normalized models for the rebuilt API

### Repositories

`src/app/repositories/` contains data access classes. `legacy/` subdirectory holds repositories for the legacy schema.

### Legacy code

Anything under a `legacy/` directory or `legacy_routes.py` (routes, models, repositories) is compatibility scaffolding for the old PHP frontend and will be deleted once the rebuild is complete. It is not under active development. Do not write tests for it, refactor it, or otherwise touch it unless explicitly asked to.

## Frontend Architecture

Uses **TanStack Start** (built on Vite + Nitro) in SPA mode (`spa: { enabled: true }` in `vite.config.ts`) with file-based routing. There is no SSR or Node server: the build prerenders only the SPA shell (`_shell.html`) and Caddy serves the static output, with `VITE_*` values baked in at build time.

- `src/routes/__root.tsx` — root layout: `<Header>`, `<main class="page-wrap">`, `<Footer>`; attaches global CSS and TanStack devtools
- `src/router.tsx` — creates the router with TanStack Query integration via `setupRouterSsrQueryIntegration` (the helper's name, not a sign of SSR)
- `src/routes/` — file-based routes; each file exports a `Route` object; the router CLI generates `routeTree.gen.ts` from this directory
- `src/integrations/tanstack-query/root-provider.tsx` — provides `QueryClient` as router context
- Path aliases: `#/*` maps to `src/*` (configured in `package.json` imports and `tsconfig.json`)

The React Compiler is enabled via Babel plugin (`babel-plugin-react-compiler`) — avoid manual `useMemo`/`useCallback` unless there's a specific reason the compiler can't optimize it.

### Character sheet builder

The JSON-driven character sheet renderer lives in `src/routes/characters/sheets/-components/`. It is documented for sheet authors in `frontend/src/routes/characters/sheets/-docs/SHEET_AUTHORING.md`, which the site renders publicly at `/characters/sheets/docs` (there is no separate plain-text copy). Whenever you change the sheet builder in a way that affects authoring — a new/removed/renamed element type or key, changed formula operators or coercion, changes to the `styles`/`class`/`columns` allowlists or the `char-sheet-*` CSS vocabulary, or changed value-document/scope behavior — update that doc in the same change.
