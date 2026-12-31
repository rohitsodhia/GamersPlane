# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

GamersPlane is a tabletop RPG community platform. The repo has two active sub-projects:

- `api/` — Python/FastAPI backend (async, SQLAlchemy 2.0, PostgreSQL)
- `frontend/` — React 19 SPA using TanStack Start in SPA mode (no SSR, no Node server), TanStack Router, TanStack Query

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

**Staging and deploy.** Staging runs at `v2.gamersplane.com` on one droplet via `./compose.sh -e staging up -d --build`, with outgoing mail sent through Amazon SES (`EMAIL_*` in `.env`). Caddy is the edge and serves the built SPA. `docs/pre-staging-checklist.md` is the deploy record: update it when touching deploy, mail, or env work, and keep `.env.example` in step with real defaults. `docker/staging/` holds the seed SQL (regenerate with `docker/staging/make_seed`). The v1→v2 data import will live in `migration/` (read its README first); the v1 PHP source is at `~/www/GamersPlane.old/Gamers_Plane`, outside the repo.

## Commands

### API (`api/`)

Python 3.13, managed with `uv`. All commands run from `api/`. The dev server normally runs through Docker (above).

```bash
uv sync                  # install dependencies
uv run ruff check src/   # lint
uv run ruff format src/  # format

../docker/api_tests                                   # all tests
../docker/api_tests tests/referral_links/test_routes.py   # one file
```

`docker/api_tests` (repo root, not under `api/`) runs `pytest` inside the `gamersplane-api` container, so the stack must be up first. Tests use a real PostgreSQL database named `{DATABASE_DATABASE}_test`. Migrations run once per session (downgrade to base, then upgrade to head), and each test runs inside a savepoint that is rolled back afterwards (`wrap_in_savepoint` in `tests/conftest.py`; the `client` fixture pulls it in, and tests that don't use `client` request it directly). There is no mocking of the database layer.

**Alembic migrations** live in `api/src/alembic/`. Run via `api/alembic.sh` (from `api/`; it runs `docker compose exec`). Staging has a live database, so schema changes are **new revisions**; edit an existing migration only when explicitly asked to.

**Maintenance jobs** (nightly count repairs and cleanup) live in `api/src/app/maintenance/`, one module per job, registered in `JOBS` in `__main__.py`. The server's cron runs them all with `python -m app.maintenance` (inside the API container, from `/app/src`; add a job's name to run just that one). The cron line is in `docs/pre-staging-checklist.md`.

### Frontend (`frontend/`)

Node.js with npm (not pnpm, despite the pnpm section in package.json).

```bash
npm install
npm run dev              # dev server, port 3000
npm run build
npm run lint             # Biome
npm run format           # Biome
npm run check            # lint + format + organize imports
npm test                 # Vitest
npm run generate-routes  # after adding/removing route files
```

Biome uses tabs for indentation and double quotes for JS/TS strings. `routeTree.gen.ts` is auto-generated; never edit it manually.

**Dev server access.** Anything that touches the running dev server (Claude in Chrome, curl, any CLI) targets `http://gamersplane.local:3000`. If nothing is running on port 3000, ask the user to start it (`npm run dev` in `frontend/`) rather than starting it yourself. Never kill or restart it.

**Screenshots and responsive checks.** Use Playwright, not Claude in Chrome, for light/dark and responsive review: resizing the Chrome window doesn't change the viewport, and its JS tool blocks some page reads. From `frontend/`, with the dev server running:

```bash
npm run screenshots                          # every page in pages.mjs
npm run screenshots -- forum-thread-prose    # pages whose name contains the argument
```

Usage, flags, and output details are in the header of `frontend/screenshots/run.mjs`; add a page in `pages.mjs`. Full-page shots of long pages can be over 10,000 pixels tall, so crop them into screen-sized slices (PIL) before viewing.

## Workflow

### Implementation

- The main session stays on its current model (Opus) for discussion, planning, and review. It doesn't write implementation code itself.
- **Small fixes** (a few lines in one or two files, such as a review nit, a copy change, or a one-line bug) are the exception: make them directly, since briefing a subagent would cost more than the change.
- Otherwise, once a plan is agreed, spawn a subagent on Sonnet (`model: "sonnet"`) to do the work. Brief it fully, including the testing workflow below (it spawns the test-audit agent itself, also on Sonnet).
- Tell it to read files with the Read tool (using offset/limit for partial reads), not `cat`/`sed -n`/`head`/`tail` in Bash, and to change files only with Edit/Write. Bash reads need manual approval.
- Split large work into phases, with a review between each.
- When it reports back, review its diff (`git diff`, plus targeted reads only where something needs a closer look) before reporting to the user. Send fixes back to the subagent rather than making them in the main session.
- When a feature is done, before it's merged, run `/code-review` on the branch as well as the end-of-feature test review (see Testing). They check different things: the code, and the tests.

### Testing

After writing or substantially changing a suite of tests (a new test file, or a batch of new tests added to an existing one), spawn an audit subagent (`model: "sonnet"`) after the tests are written but before running them. When a feature is done, before it's merged, spawn a second one to review every test file the feature touched, as whole files and not just the new tests. In both cases the agent only reports; apply the agreed edits, then re-run the suite.

Have it give a KEEP/CUT/MERGE verdict per test, flagging:

- low-value tests that just re-assert a stdlib/framework guarantee rather than our code's behavior;
- trivial wrappers that don't exercise any real logic or branching;
- redundant tests that cover the exact same code path as another with no meaningfully different input or assertion.

Tests that look similar but exercise genuinely distinct branches (keep-highest vs. keep-lowest, three variants of a type flag) are kept.

The end-of-feature review also has the agent read the code under test and grep the rest of the suite (including `tests/repositories/` and `test_middleware.py`) for coverage of the same paths, and additionally flag:

- checks that middleware enforces globally, re-tested per endpoint (login is covered by `test_public_routes.py`);
- shared-helper 404/403s re-tested on every route that uses the helper (keep one or two per helper; a route with its own copy of a check still gets a test);
- repository behavior re-tested through a route that adds no logic of its own (keep the repository test).

### Commits

Never commit unless the user says to. Don't mention uncommitted work in the review right after a subagent finishes; it is obviously uncommitted. Remind the user only once the conversation carries on and the work is still uncommitted, at natural boundaries: after a round of follow-up tweaks, and before the conversation moves to a new phase, feature, or topic. Give a one-line summary of what the commit would contain. Run `git status` first and base the reminder on what it shows, since the user often commits silently; if the work is already committed, say nothing.

## Conventions

These were corrections the user made in practice.

**Code comments:** comment only a non-obvious why; never narrate the code, explain an absence, or record what changed.

**CSS values.** Defaults, not hard rules; use judgment where a literal reads better or a value is a one-off.

- Use relative units (`rem`, or `em` when the value should follow the element's own font size) for spacing, type, and component sizing.
- Keep `px` for hairlines (1–2px borders, strokes, dividers), fixed art or image dimensions, media-query widths (they can't use variables), and minimum touch targets.
- Before adding a literal color, size, duration, or other repeated value, check `src/styles.css` (`:root`) and the file's own custom properties for one to reuse. A value repeated within one file gets a custom property there; one shared across files goes on `:root`.

**API**

- Model enum columns use `LabelEnumType(EnumClass, UnderlyingType)` (`app/helpers/enums.py`), never SQLAlchemy's native `Enum`. Use a plain `class X(str, Enum)` unless the enum's `.label` is used server-side.
- The request-body parameter in new FastAPI routes is named `data`. Older routes use `game_data`/`deck_data`; don't change those, and match a sibling file only when editing it.
- Routes and repositories only `flush()`; the session commits after the handler returns.
- Thread-level options are `Thread.Options` flags, not RBAC scopes; forum verbs only gate who may set them.

**Frontend**

- Use the shared RAC wrappers in `src/components/` (`Select`, `Checkbox` with `<label htmlFor>`, `Autocomplete`, …), never native controls; extend the wrapper (e.g. an `ariaLabel` prop) instead of falling back.
- A popover trigger must toggle (first click opens, second closes): use `usePopoverToggle`; `MenuTrigger` already toggles.
- Every failed submit or validation shows a visible message near the field or form (`<div className="error" role="alert">` from `field.state.meta.errors`), including custom widgets such as the Editor. Validate on submit as well as blur. Never a silent no-op button or a border-only cue.
- Every input gets a descriptive DOM `name` (e.g. `poll_question`). A non-auth field holding a username, recipient, or search spreads `NO_PASSWORD_MANAGER_ATTRS` (`src/lib/constants.ts`, which has the naming rules).
- Frontend permission flags are named after the permission (`canWrite`, not `canReply`).
- For an optional route param that is coerced and read in more than one place, use the route-level `params.parse` (e.g. `{-$forumId}` → `Number(params.forumId ?? 0)`); a value read once may be coerced inline.
- Prose rendering is sanitized (`components/tiptap/sanitize-html.ts`): a new node that renders inline `style`, a new iframe host, or a new URL scheme must be added there or it is silently stripped.
- When referencing an imported CSS module class, always use bracket notation (`styles["results"]`), even for a single-word name that would also work as `styles.results`.
- Sheet CSS: `char-sheet.css` is global and holds only author-facing `char-sheet--*` rules (the renderer prefixes every sheet `class` token with `char-sheet--`, so only these are reachable from JSON); all internal styling is in `char-sheet.module.css`. Move a rule to the global file only to make it authorable. Demo-shaped hooks belong in the template's schema JSON.

## API Architecture

- `src/app/main.py` — `create_app()` factory; wires middleware, CORS, and routers. Each domain has its own directory under `src/app/` with `routes.py`.
- `src/app/configs.py` — `ConfigStore` singleton loaded from env vars.
- `src/app/database.py` — `DatabaseSessionManager` with optional SSH tunnel support for a remote DB; `DBSessionDependency` is the FastAPI dependency alias.
- `src/app/schema_base.py` — `SchemaBase` (Pydantic base) with `filtered_str()` pipelines for transforming string fields. Defaults are only `strip_whitespace` and `nl2br`; `escape_html` is opt-in per field, so stored strings are raw and templates must escape on output.
- `src/app/models/base.py` — `Base`, `SoftDeleteMixin` (`deleted` timestamp, filtered from all SELECTs by a session event listener), and `TimestampMixin` (`created_at`, `updated_at`).
- `src/app/repositories/` — data access classes.

**Auth flow.** All routes require authentication by default. `@public` (`app.helpers.decorators`) allows unauthenticated access; `@requires(...)` gates on global permissions. Auth is resolved per request by the `validate_jwt` (Bearer token carrying `user_id` and `exp`) and `check_authorization` dependencies in `src/app/middleware.py`, wired in `create_app()`. The `Principal` dependency gives handlers the current user (`None` on `@public` routes when logged out). Banned or suspended users get a specific 403 on private routes and are treated as guests on `@public` routes. Forum permissions go through the resolver in `app/forums/permissions.py`.

## Frontend Architecture

TanStack Start (Vite + Nitro) in SPA mode (`spa: { enabled: true }` in `vite.config.ts`) with file-based routing. The build prerenders only the SPA shell (`_shell.html`) and Caddy serves the static output, with `VITE_*` values baked in at build time.

- `src/routes/` — file-based routes, each exporting a `Route`; the router CLI generates `routeTree.gen.ts` from it. `__root.tsx` is the root layout.
- `src/router.tsx` — creates the router with TanStack Query integration via `setupRouterSsrQueryIntegration` (the helper's name, not a sign of SSR).
- Path aliases: `#/*` maps to `src/*` (configured in `package.json` imports and `tsconfig.json`).

The React Compiler is enabled via Babel plugin (`babel-plugin-react-compiler`) — avoid manual `useMemo`/`useCallback` unless there's a specific reason the compiler can't optimize it.

### Character sheet builder

A character sheet template is what an author builds, versions, and publishes (`sheet_template` in code); a character sheet is the filled-in one belonging to a character, including how it renders.

The JSON-driven character sheet renderer lives in `src/routes/characters/sheet-templates/-components/`. It is documented for template authors in `frontend/src/routes/characters/sheet-templates/-docs/TEMPLATE_AUTHORING.md`, which the site renders publicly at `/characters/sheet-templates/docs` (there is no separate plain-text copy). Whenever you change the sheet builder in a way that affects authoring — a new/removed/renamed element type or key, changed formula operators or coercion, changes to the `styles`/`class`/`columns` allowlists or the `char-sheet-*` CSS vocabulary, or changed value-document/scope behavior — update that doc in the same change.
