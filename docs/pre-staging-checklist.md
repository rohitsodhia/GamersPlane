# Pre-staging checklist: v2 staging on a new droplet

In order. Items marked **Needs decision:** have no answer in the repo yet. Nothing here touches v1 staging (`staging.gamersplane.com`), which stays as is.

`<staging-host>` is the new subdomain (such as `beta.gamersplane.com`). `<selector>` is the DKIM selector (`YYYYMMDD`, the day the key is generated). `<droplet-ip>` is the new droplet's public IPv4.

## 0. Decisions and inputs

- [ ] Pick `<staging-host>`. It is also the droplet name (section 1), the mail From domain (`no-reply@<staging-host>`) and `POSTFIX_MYHOSTNAME`.
- [x] **Decided:** API hostname is `api.v2.gamersplane.com` (`API_SERVER_NAMES`, a bare hostname in staging; `docker/caddy/Caddyfile` takes it from `.env`).
- [x] **Decided:** images hostname is `images.v2.gamersplane.com` (`IMAGES_SERVER_NAMES`, `IMAGES_HOST_NAME`). Uploads (avatars, backgrounds) are served by the proxy from `./images`. The site itself is `v2.gamersplane.com`.
- [x] **Decided:** TLS approach. Caddy terminates TLS (automatic Let's Encrypt certificates for the bare hostnames) and replaces nginx as the `proxy` service. The cookie is `Secure` whenever `ENVIRONMENT != dev`, so staging will not log in over plain HTTP. Old notes, kept for context: what v1 did: its Apache proxy publishes only `127.0.0.1:80`, and its `docker/apache/ssl/` holds a self-signed local CA/cert for dev. There is no certbot/Let's Encrypt setup in the v1 repo, so prod TLS was presumably terminated outside the compose stack (host or DO-level), which is not recorded. Options: host-level nginx/Caddy with Let's Encrypt in front of the proxy container, or a TLS-terminating container added to the compose stack.
- [x] **Decided:** frontend hosting. A Docker build stage produces the static SPA files (the app runs in SPA mode, so there is no SSR or Node server) and Caddy serves them. Built: `docker/Dockerfile-frontend` (Node 22 build stage, then `caddy:2.11-alpine` with the static files in `/srv/site` and `docker/caddy/sites/site.caddy` copied in), used by the `proxy` service in `compose.staging.yml`. The `VITE_*` values (`VITE_API_BASE_URL`, `VITE_IMAGES_BASE_URL`, `VITE_PAGINATE_PER_PAGE`, `VITE_TURNSTILE_SITE_KEY`) are baked in at build time, so changing one needs `--build`. The SPA shell is prerendered at build time by loading the root route, which fetches from `VITE_API_BASE_URL`: the API must be reachable while the image builds, or the build fails (see section 6).
- [ ] **Needs decision:** staging data source. The prod import (`migration/`) is unbuilt: it only holds BBCode usage queries. Realistic options today are the seed data (section 6) or an empty database.

## 1. Droplet

- [ ] Create the droplet on the existing DigitalOcean account (an older account is the reason outbound SMTP is expected to work).
- [ ] Name it exactly `<staging-host>`. DigitalOcean sets the PTR (reverse DNS) from the droplet name, and mail servers check that the PTR matches the sending hostname.
- [ ] Note `<droplet-ip>`.
- [ ] **Needs decision:** droplet size, region and image (the repo says nothing; Postgres, the API, Caddy, postfix and possibly the frontend build all share it).
- [ ] Cloud firewall: inbound 22 and 443 only (staging publishes no port 80, so Caddy must use the TLS-ALPN challenge for certificates; confirm on first deploy). No inbound 25 is needed (postfix publishes no ports and only sends). Outbound unrestricted.
- [ ] Install Docker Engine and the compose plugin, add your user to the `docker` group.
- [ ] Clone the repo on the droplet and check out the branch to deploy.

## 2. Outbound mail gate (do this before anything else is configured)

- [ ] On the droplet, run:

  ```bash
  docker/email/check_port25
  ```

  The host checks must PASS (the container checks are skipped until postfix is running). If they FAIL, DigitalOcean is blocking SMTP: open a support ticket to lift it, or decide on a relay below.
- [ ] Check `<droplet-ip>` against blocklists (MXToolbox "Blacklist Check", Spamhaus lookup). DigitalOcean ranges are sometimes listed. If listed, destroy and recreate the droplet to get a new IP (and re-do the PTR/DNS below).
- [ ] **Needs decision:** if port 25 is blocked and DO will not lift it, which relay (SES, Brevo, ...)? It needs postfix `relayhost` plus SASL settings in `docker/postfix/main.cf` (not built).

## 3. DKIM key

- [ ] On your own machine (not the droplet), from the repo root:

  ```bash
  docker/email/genkey <staging-host>
  ```

  It writes `docker/opendkim/keys/<staging-host>/<selector>.{private,txt}` and prints the DNS record and the `.env` lines. The keys directory is gitignored.
- [ ] Copy only the private key to the server (never git), same relative path:

  ```bash
  ssh <user>@<droplet-ip> mkdir -p <repo>/docker/opendkim/keys/<staging-host>
  scp docker/opendkim/keys/<staging-host>/<selector>.private <user>@<droplet-ip>:<repo>/docker/opendkim/keys/<staging-host>/
  ```

- [ ] Keep a copy of the key outside the droplet (password manager or backup); regenerating means a new selector and DNS record.

## 4. DNS

Create these at the DNS provider for `gamersplane.com`. SPF is evaluated on the From domain and a subdomain does **not** inherit `gamersplane.com`'s SPF record, so `<staging-host>` needs its own.

- [ ] A: `<staging-host>` -> `<droplet-ip>`
- [ ] A: the API and images hostnames from section 0 -> `<droplet-ip>`. If the frontend ends up hosted elsewhere, `<staging-host>` still has to resolve to the droplet for the PTR check, so that needs a separate sending-hostname decision.
- [ ] TXT on `<staging-host>` itself (SPF): `v=spf1 ip4:<droplet-ip> -all`
- [ ] TXT on `<selector>._domainkey.<staging-host>`: the value printed by `genkey`
- [ ] DMARC: nothing to add. `_dmarc.gamersplane.com` (`p=quarantine`, relaxed alignment) is inherited by subdomains.
- [ ] PTR: set automatically by the droplet name (section 1). Verify, do not set by hand.
- [ ] Verify (run where the private key exists so the DKIM key comparison runs, otherwise it WARNs):

  ```bash
  docker/email/check_dns <staging-host> <selector> <droplet-ip>
  ```

  All lines must PASS. DNS may take a few minutes to propagate.

## 5. `.env` for staging

Copy `.env.example` to `.env` on the droplet and fill it in. `.env.example` is missing several variables the API and compose files read; they are listed under "Not in `.env.example`".

Generate fresh (never reuse dev values):

- [ ] `JWT_SECRET_KEY` (e.g. `openssl rand -hex 32`)
- [ ] `PVAR`: the v1 password pepper, used only by `app/models/legacy/user.py`. Leave it empty for staging round 1 (fresh registrations only). **Needs decision (tied to the migration):** for migrated users, either a legacy-hash fallback (needs the prod `PVAR`) or a forced password reset.
- [ ] `DATABASE_PASSWORD` (note `compose.dev.yml` hardcodes `POSTGRES_PASSWORD=test123`; the base `compose.yml` uses `DATABASE_PASSWORD`, which is right for staging)

Set per environment:

- [ ] `ENVIRONMENT`: anything but `dev` (`staging`). Effects: API image built without dev dependencies, auth cookie `Secure`, `EMAIL_ENABLED` defaults to true, no hot-reload.
- [ ] `TZ`, `ROOT_DIR` (`/app`), `PAGINATE_PER_PAGE`, `VITE_PAGINATE_PER_PAGE`
- [ ] `COOKIE_DOMAIN=.v2.gamersplane.com` (the leading dot lets the cookie cover the site and API hostnames)
- [ ] `HOST_NAME=https://v2.gamersplane.com`: the public frontend URL. Used in CORS and in the activation/reset links in emails.
- [ ] `API_HOST_NAME=https://api.v2.gamersplane.com` and `VITE_API_BASE_URL=https://api.v2.gamersplane.com`
- [ ] `IMAGES_HOST_NAME=https://images.v2.gamersplane.com` and `VITE_IMAGES_BASE_URL=https://images.v2.gamersplane.com` (https, no trailing slash). Logos are served from `<images host>/logos/{id}.png`, and the frontend builds that URL from `VITE_IMAGES_BASE_URL` at build time, so a missing value breaks every logo. The API side also uses `IMAGES_DIR`.
- [ ] Cloudflare Turnstile (registration and contact forms): `VITE_TURNSTILE_SITE_KEY` (public; baked in at build time, example value in `.env.example`) and `TURNSTILE_SECRET_KEY` (API only, never committed). With the secret empty the API skips verification only when `ENVIRONMENT=dev`; anywhere else it rejects every registration and contact submission. In the Cloudflare widget settings, the allowed hostnames must include the staging frontend hostname and `localhost`.
- [ ] Caddy site addresses, bare hostnames (no scheme, so Caddy obtains certificates): `API_SERVER_NAMES=api.v2.gamersplane.com`, `IMAGES_SERVER_NAMES=images.v2.gamersplane.com`, `SITE_SERVER_NAMES=v2.gamersplane.com`
- [ ] `DATABASE_DIALECT=postgresql`, `DATABASE_HOST=postgres`, `DATABASE_PORT=5432`, `DATABASE_DATABASE`, `DATABASE_USER`; leave `DATABASE_SSH_USERNAME` unset
- [ ] `CACHE_HOST`, `CACHE_TTL`: the `cache` service is commented out in `compose.yml` and nothing here requires it; **Needs decision:** whether the API still uses it (not verified).
- [ ] Email:
  - `EMAIL_HOST=postfix`, `EMAIL_PORT=25`
  - `OPENDKIM_KEY=./docker/opendkim/keys/<staging-host>/<selector>.private`
  - `OPENDKIM_SELECTOR=<selector>`
  - `POSTFIX_MYHOSTNAME=<staging-host>` (must equal the From domain, or mail is sent unsigned)
  - Leave `EMAIL_ENABLED` unset (defaults to true outside dev) so activation and password-reset mail works
  - Leave `MASS_EMAIL_ENABLED` unset (defaults to true only when `ENVIRONMENT=prod`, so off on staging): staging must never mass-mail real users (new game emails). It also requires `EMAIL_ENABLED`.

Not in `.env.example` (add them to the example too):

- [ ] `IMAGES_HOST_NAME`, `IMAGES_SERVER_NAMES` (compose passes it to Caddy), `IMAGES_DIR` (`/var/www/images`)
- [ ] `V1_HOST_NAME`: used only as an extra CORS origin; leave unset unless v1 needs to call v2
- [ ] `LEGACY_DATABASE_*`: only for the legacy routes; **Needs decision:** whether staging needs the legacy MySQL at all (the legacy code is slated for deletion).

## 6. Bring-up

What the repo does and does not provide today:

- `compose.staging.yml` exists: it builds the `proxy` service from `docker/Dockerfile-frontend` (the site plus Caddy) and publishes `443/tcp` and `443/udp` (HTTP/3), not 80. `compose.sh` only adds `compose.<env>.yml` if the file exists, so a typo in `-e` silently adds nothing.
- `compose.yml` publishes only `127.0.0.1:8000` (API). Postgres publishes nothing outside dev.
- The image build prerenders the SPA shell (`_shell.html`) by loading the root route, whose loader fetches from `VITE_API_BASE_URL`. If that API is unreachable the shell build fails; `npm run build` still exits 0, so the Dockerfile checks the file exists and fails the build. On a first deploy the public API is not up yet. **Needs decision:** make the root loader tolerate a failed fetch during the shell build, or bring the API up behind a reachable URL before building.
- The base `compose.yml` builds the API with `ENVIRONMENT` defaulting to `prod` in `api/Dockerfile` (the `ENVIRONMENT` build arg is only passed by `compose.dev.yml`), so staging gets the no-dev install.

Checklist:

- [x] `compose.staging.yml` written (TLS termination and the frontend are in the `proxy` service).
- [ ] Confirm on first deploy that Caddy obtains certificates for all three hostnames with only 443 published (TLS-ALPN challenge); check `docker logs gamersplane-proxy`.
- [ ] Create `./images` (bind-mounted into the API and proxy) as the project owner, not root: `mkdir -p images/uploads`. Set `APP_UID`/`APP_GID` in `.env` to that user's `id -u`/`id -g` (default 1000) before the first build, so the API container writes uploads as them. They are build args, so changing them later needs a rebuild. If `./images` already exists root-owned, `sudo chown -R` it first.
- [ ] Check `https://<images host>/uploads/quarantine/anything` returns 404 (reported and removed images live there; the Caddy images block denies it). Staff view a report's quarantined copy through `GET /reports/{id}/snapshot-file` (needs `manage_reports`) instead.
- [ ] Start the stack:

  ```bash
  ./compose.sh -e staging --email up -d --build
  docker ps
  ```

  Expect `gamersplane-proxy`, `-api`, `-postgres-1`, `-postfix`, `-opendkim`.
- [ ] Run migrations (script is `api/alembic.sh`; it runs `docker compose exec ... alembic` and uses the default compose file, so run it from `api/`):

  ```bash
  cd api && ./alembic.sh upgrade head
  ```

- [ ] Load the reference data (referral links, publishers, genres, systems, forums, FAQs, deck types), run after migrations and before anyone registers (registering starts read tracking at forum 0, which must exist). Do not use `cli seed` on staging: it creates demo users with a known password and demo content.

  ```bash
  docker exec -i gamersplane-postgres-1 psql -U "$DATABASE_USER" -d "$DATABASE_DATABASE" -v ON_ERROR_STOP=1 < docker/staging/seed.sql
  ```

- [ ] Register your own account through the site (real email, your own password), then give it the system roles and make it an admin (use the account's id from the `users` table, usually 1):

  ```bash
  docker exec -i gamersplane-postgres-1 psql -U "$DATABASE_USER" -d "$DATABASE_DATABASE" -v ON_ERROR_STOP=1 -v admin_id=1 < docker/staging/roles.sql
  ```

  The account has to be activated first (the activation email, or `UPDATE users SET activated_on = now() WHERE id = 1` if mail isn't working yet).
- [ ] To start staging over, drop and recreate the database (or `docker compose down -v` for the `gp_postgres_db` volume), run migrations, and repeat the three steps above. Users are wiped too, so register again.
- [ ] `docker/staging/seed.sql` and `roles.sql` are generated by `docker/staging/make_seed` from the dev database (`cli seed` first, with the stack up). They carry the alembic revision they were made at; after a migration that changes one of those tables, regenerate and re-check the row counts the script prints (expected: publishers 22, genres 6, systems 34, forums 27, FAQs 10, deck types 2, roles 4).
- [ ] Check the API: `curl -s http://127.0.0.1:8000/docs` on the droplet, then over the public hostname.

## 7. Email verification

- [ ] Send a test message with a real recipient from the droplet:

  ```bash
  docker/email/send_test <to>
  ```

  Expect an opendkim "DKIM-Signature field added (s=<selector>, d=<staging-host>)" line and `status=sent`.
- [ ] mail-tester.com: copy the one-time address from the site, `docker/email/send_test <that address>`, then open the score page. Aim for 9+/10. A missing SPF record, PTR mismatch or listed IP shows up here.
- [ ] Gmail: send to a Gmail account, open "Show original", and confirm `spf=pass`, `dkim=pass`, `dmarc=pass`, with `header.i=@<staging-host>`.
- [ ] Check it did not land in spam. Mark "not spam" once if it did, then re-test later; a new IP and domain start with no reputation.
- [ ] Register a new user with a Gmail address -> the activation email arrives -> the link (`<HOST_NAME>/activate?token=...`) activates the account. This needs the frontend deployed.
- [ ] Password reset: request a reset, confirm the email arrives, and that its link (`<HOST_NAME>/reset-password?token=...`) opens the reset page and sets a new password.
- [ ] Clean up a stuck queue if you tested before DNS was ready: `docker exec gamersplane-postfix postsuper -d ALL`

### Game activity emails

Built on `dev/gm_emails`. In dev only the invite email has been seen in a real send (it bounced because the dev user's address is `test@test.com`); the rest are covered by tests only.

- [ ] **Staging data must not mail real users.** Per-event game emails (invite, apply, accept, character approved, ...) are not `mass`, so `MASS_EMAIL_ENABLED` does not gate them. With `EMAIL_ENABLED` on (the default outside dev), any game action on staging mails the address on the account. If staging holds imported prod users, scrub their emails first or set `EMAIL_ENABLED=false` for those runs. Decide this before the prod import reaches staging. An `EMAIL_ALLOWLIST` guard in `send_email` is planned for after release, so until then this checklist item is the only safeguard.
- [ ] Real-send walkthrough with three accounts on real addresses (GM, co-GM, player): apply -> GMs mailed; invite -> player mailed with the system logo (and none for a `custom` system); accept invite -> GMs; approve player; submit a character -> GMs; approve / reject / remove a character -> owner; make / remove GM -> that player; player leaves -> GMs; GM removes a player (and a co-GM) -> that person.
- [ ] Confirm these send nothing: a GM acting on their own character or on another GM's, a player declining an invite, a GM withdrawing an invite, an owner withdrawing their own character.
- [ ] Logos: emails load system logos from `<IMAGES_HOST_NAME>/logos/<system_id>.png` (the images host, served from `./images/logos`, only when the system has `has_logo`) and the header logo at `<HOST_NAME>/images/header_logo.png` (the frontend origin, from `frontend/public/images/`). Both hosts must be publicly reachable from the recipient's mail client. Open an invite in Gmail and check the images show, once for a system with a logo and once for `custom` (no logo).
- [ ] Preferences: with "Receive GM emails?" / "Receive game emails?" set to No in profile settings, the matching mail stops. A user with no stored row receives it (both default on).
- [ ] With email disabled, each trigger writes a "would have mailed" line to the API log (confirms the hooks fire). Check `docker logs gamersplane-api` on a dev run.

### Forum subscription emails

Built on `dev/forum_subs`. Subscribers choose `forumSubType` (`all`, `new content`, or `none`; a missing row means `new content`). Covered by tests only; nothing has been real-sent yet.

- [ ] **These are `mass` emails.** Unlike the per-event game and PM emails, subscription mail is sent BCC in batches of 100 with `mass=True`, so it is gated by `MASS_EMAIL_ENABLED` (on by default only when `ENVIRONMENT=prod`). A real-send test in dev or staging needs `MASS_EMAIL_ENABLED=true` as well as `EMAIL_ENABLED=true`, and with `MASS_EMAIL_ENABLED` unset nothing is sent. Subscriptions only exist for users who (or whose imported rows) subscribed, so staging data is a risk only after the `forumSubs` import; imported users are set to `none` (see section 8).
- [ ] Real-send walkthrough with three accounts on real addresses (a poster, an `all` subscriber, a `new content` subscriber):
  - new thread in a forum with a forum subscription -> both are mailed, the poster is not;
  - reply in a subscribed thread -> `all` gets one email per reply; `new content` gets one email, then none until it visits the thread, then one again on the next reply;
  - edit a post normally -> only `all` is mailed; tick "minor edit" -> nobody is;
  - a user with both a thread and a forum subscription gets one email, not two;
  - a `none` subscriber, and someone who no longer has read access to the forum, get nothing.
- [ ] Wording and links: the `all` email names who, the thread, and the forum (new post, new thread, and edit variants); the `new content` email says "There's new activity in your subscribed forum/thread" and does not name the poster. Check the thread, post (`?p=...#p...`), forum, and Manage Subscriptions links open the right pages, and no post text appears in either email.
- [ ] BCC: the message is addressed `To: CONTACT_EMAIL`. Confirm in "Show original" that other subscribers' addresses are not visible, and that the sender address is one that can take replies or bounces.
- [ ] Dev with email off: each trigger writes a "would have mailed subscribers" line to the API log. Check `docker logs gamersplane-api`.

## 8. Known gaps before inviting testers

- [x] `compose.staging.yml` and the frontend build now exist; the stale `docker/Dockerfile-nextjs` is removed (section 0 and 6).
- [x] TLS and published proxy ports for staging: Caddy on 443 (section 0 and 6).
- [x] Frontend `/reset-password` page is built.
- [ ] Postfix `main.cf` has `compatibility_level = 3.8` while Alpine installs Postfix 3.11; postfix logs a compatibility warning at startup. Harmless, but bump the level deliberately after reading the 3.9-3.11 release notes.
- [ ] No postfix queue monitoring or bounce handling: failures are only in `logs/postfix/postfix.log` (root-owned on the host; read via `docker exec gamersplane-postfix cat /var/log/postfix.log`). The API logs and swallows SMTP errors, so a user never sees a failed activation email.
- [ ] Bounces pile up: mail to an undeliverable address (seen in dev with `test@test.com`) produces a bounce addressed to `no-reply@<staging-host>`, which has no mailbox, so it sits in the postfix queue. Decide whether to discard those bounces or route them somewhere read.
- [ ] Prod `user_meta` import must carry `gmMail`, `newGameMail` (and `pmMail`) in the `"1"`/`"0"` format. A missing `gmMail`, `gameMail` or `pmMail` row means ON; a missing `newGameMail` row means OFF. Check v1's convention for a missing `gmMail` row before the import, so nobody who opted out in v1 starts receiving GM mail.
- [ ] **PM notification emails** (every new PM mails the recipient, gated on `pmMail`, default on; the body has a 300-character plain-text preview with images shown as `[image]` and quotes dropped). Real-send one PM and one reply, confirm the preview and the `/pms/<id>` link. Like the game emails these are not `mass`-gated, so the staging-data item above applies. Check v1's convention for a missing `pmMail` row at the `user_meta` import, as for `gmMail`.
- [ ] `gameMail` is new, so every existing user receives player-facing game emails (invited, accepted, character approved, ...) without having opted in. Consider telling users in the release notes where to turn it off (profile settings, "Receive game emails?").
- [ ] **Forum subscription import** (`migration/`, unbuilt): import v1 `forumSubs` (`type` `f`/`t`, `ID`) into `forum_subscriptions`, dropping rows whose forum or thread no longer exists, and write `forumSubType = none` explicitly for every imported user so members who have left are not mailed. Users who then want email must switch it on in profile settings or on Manage Subscriptions; mention that in the release notes. New users and anyone without a row default to `new content`.
- [ ] Subscription emails call the BCC send once per (mode, subscription kind) group of up to 100 recipients; a forum with thousands of subscribers sends many messages from a request background task. Watch postfix queue and API logs on the first busy forum after launch.
- [ ] `docker/opendkim/opendkim.conf` sets `ReportAddress postmaster@gamersplane.com` and `SendReports yes`; make sure that mailbox exists and is read, since DMARC reports (`rua=mailto:postmaster@gamersplane.com`) go there too.
- [ ] Rate limits (contact, register, resend activation, password reset, login failures; `app/helpers/rate_limit.py`) are per-process and in memory, so running more than one API worker or container needs a shared store before the limits mean what they say. The client IP is the rightmost `X-Forwarded-For` entry, so Caddy must be the one setting it (and the API must not be reachable around Caddy).
- [ ] No backups for the `gp_postgres_db` volume or `./images`. **Needs decision:** backup approach, even for staging.
- [x] Avatar upload hardening (Pillow decompression-bomb limit, error handling, size check) before opening uploads to outside testers.
- [ ] Responsive layout has not been done site-wide. At phone widths the header nav (about 481px of non-wrapping links) and the footer columns (about 418px) force every page to scroll sideways. Plan: the header becomes a menu button on phones, footer columns stack, 1rem page gutters, then go page by page (forums first). Design and test at 360px (384px is the most common size); mobile is about 40% of returning users per Google Analytics.
- [ ] Light/dark mode needs extensive work: many colors and components don't adapt. Survey first, then fix.
