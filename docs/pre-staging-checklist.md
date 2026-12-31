# Pre-staging checklist: v2 staging on a new droplet

In order. Items marked **Needs decision:** have no answer in the repo yet. Nothing here touches v1 staging (`staging.gamersplane.com`), which stays as is.

`<staging-host>` is the new subdomain (such as `beta.gamersplane.com`). `<droplet-ip>` is the new droplet's public IPv4.

Outgoing mail goes through Amazon SES (region us-east-2, Ohio), not a self-hosted mail server: the API sends SMTP straight to SES. The earlier self-hosted postfix could not deliver to Gmail (`550-5.7.1 IP not authorized`), which is why we moved.

## 0. Decisions and inputs

- [x] **Decided:** `<staging-host>` is `v2.gamersplane.com`. It is also the droplet name (section 1), the mail From domain (`no-reply@<staging-host>`, set as `EMAIL_DOMAIN`).
- [x] **Decided:** API hostname is `api.v2.gamersplane.com` (`API_SERVER_NAMES`, a bare hostname in staging; `docker/caddy/Caddyfile` takes it from `.env`).
- [x] **Decided:** images hostname is `images.v2.gamersplane.com` (`IMAGES_SERVER_NAMES`, `IMAGES_HOST_NAME`). Uploads (avatars, backgrounds) are served by the proxy from `./images`. The site itself is `v2.gamersplane.com`.
- [x] **Decided:** TLS approach. Caddy terminates TLS (automatic Let's Encrypt certificates for the bare hostnames) and replaces nginx as the `proxy` service. The cookie is `Secure` whenever `ENVIRONMENT != dev`, so staging will not log in over plain HTTP.- [x] **Decided:** frontend hosting. A Docker build stage produces the static SPA files (the app runs in SPA mode, so there is no SSR or Node server) and Caddy serves them. Built: `docker/Dockerfile-frontend` (Node 22 build stage, then `caddy:2.11-alpine` with the static files in `/srv/site` and `docker/caddy/sites/site.caddy` copied in), used by the `proxy` service in `compose.staging.yml`. The `VITE_*` values (`VITE_API_BASE_URL`, `VITE_IMAGES_BASE_URL`, `VITE_PAGINATE_PER_PAGE`, `VITE_TURNSTILE_SITE_KEY`) are baked in at build time, so changing one needs `--build`. The SPA shell is prerendered at build time by loading the root route, which fetches from `VITE_API_BASE_URL`: the API must be reachable while the image builds, or the build fails (see section 6).
- [x] **Decided:** staging data source for round 1 is the generated seed SQL (section 6) plus fresh registrations. The prod import (`migration/`) is unbuilt and is round 2 (see "Before the prod import" in section 8).

## 1. Droplet

- [x] Create the droplet on the existing DigitalOcean account.
- [x] Name it `<staging-host>`.
- [x] Note `<droplet-ip>`.
- [x] **Decided:** droplet size. 2GB RAM (`s-1vcpu-2gb`) plus a 2GB swap file: the frontend build runs out of memory on 1GB. Postgres, the API, and Caddy share it.
- [ ] Cloud firewall: inbound 22 and 443 only (staging publishes no port 80, so Caddy must use the TLS-ALPN challenge for certificates; confirm on first deploy). Outbound must allow TCP 587 to SES (the send test in section 7 confirms it).
- [x] Install Docker Engine and the compose plugin, add your user to the `docker` group.
- [x] Clone the repo on the droplet and check out the branch to deploy.

## 2. Amazon SES account

SES signs DKIM itself (Easy DKIM, three CNAME records), so there is no DKIM key to generate or copy. The API connects to SES over SMTP on port 587 with STARTTLS. There is no local mail queue or mail log: a failed send is logged by the API and dropped.

- [ ] Work in the **us-east-2 (Ohio)** region in the SES console; identities, SMTP credentials, and the SMTP endpoint are all per region.
- [ ] The account starts in the **sandbox**: SES delivers only to verified identities, and sends at most 200 messages a day. Verify your own test addresses (below), and request production access before real users register. Request it from the SES console ("Account dashboard", "Request production access"), describing the mail as transactional (activation, password reset, game and forum notifications).
- [ ] Create SMTP credentials (SES console, "SMTP settings", "Create SMTP credentials"). These are an SMTP username and password, not normal AWS access keys; keep them in a password manager and in the server `.env` only, never in git. Use the plain **IAM SMTP credentials** option, not "Mail Manager SMTP" (it creates an ingress endpoint, traffic policy, and rule set that sending doesn't need).
- [ ] Give the IAM user the permission to send. The user the wizard creates can fail with `not authorized to perform 'ses:SendRawEmail'` on a resource that is not the From identity: in the sandbox SES also checks the **recipient's** verified identity, and it checks the identity's default **configuration set** (the console often attaches `my-first-configuration-set`). Attach a policy allowing `ses:SendRawEmail` on both `arn:aws:ses:us-east-2:<account-id>:identity/*` and `arn:aws:ses:us-east-2:<account-id>:configuration-set/*`. Each missing resource shows up as its own error from `docker/email/send_test`.
- [ ] Bounce and complaint handling: SES suspends sending accounts with high bounce or complaint rates. Set up SNS notifications or at least watch the SES reputation dashboard (see the unscheduled list in section 8).

## 3. SES identity

- [ ] Create a **domain identity** for `<staging-host>` (`v2.gamersplane.com`) with Easy DKIM (RSA 2048). SES shows three CNAME records to publish (section 4).
- [ ] Optional: a custom MAIL FROM domain (`mail.<staging-host>`) so SPF aligns with the From domain for DMARC. It must be a subdomain of the identity (so not `mail.gamersplane.com` for a `v2.gamersplane.com` identity) and must not receive real mail, since its MX record points at SES. It needs an MX record and an SPF TXT record, both shown by SES. Without it, DKIM alone still lets DMARC pass.
- [ ] While in the sandbox, verify each recipient address you will test with (SES console, "Create identity", "Email address", then click the link SES mails to it). Also verify `CONTACT_EMAIL` if it is not on a verified domain.

## 4. DNS

Create these at the DNS provider for `gamersplane.com`.

- [x] A: `<staging-host>` -> `<droplet-ip>`
- [x] A: the API and images hostnames from section 0 -> `<droplet-ip>`
- [ ] Three CNAME records from the SES identity page for Easy DKIM (`<token>._domainkey.<staging-host>` -> `<token>.dkim.amazonses.com`). SES marks the identity verified once they resolve; DNS may take a few minutes to propagate.
- [ ] If you set a custom MAIL FROM domain: the MX and TXT (SPF) records SES lists for it. SES marks the domain verified from the MX record alone, so check the TXT separately: `dig +short TXT mail.<staging-host>` must print `"v=spf1 include:amazonses.com ~all"` with no escaped quotes (most DNS providers add the outer quotes themselves; typing them saves them into the value and the record is ignored). A message received before a fix keeps its `spf=none`, so judge it from a fresh send.
- [x] DMARC: nothing to add. `_dmarc.gamersplane.com` (`p=quarantine`, relaxed alignment) is inherited by subdomains.
- [ ] No SPF record or PTR is needed on the droplet: mail no longer leaves from its IP.

## 5. `.env` for staging

Copy `.env.example` to `.env` on the droplet and fill it in. `.env.example` is missing several variables the API and compose files read; they are listed under "Not in `.env.example`".

Generate fresh (never reuse dev values):

- [ ] `JWT_SECRET_KEY` (e.g. `openssl rand -hex 32`)
- [ ] `PVAR`: the v1 password pepper. Nothing in the API reads it now that the legacy code is deleted; it is kept for the migration. Leave it empty for staging round 1 (fresh registrations only). **Needs decision (tied to the migration):** for migrated users, either a legacy-hash fallback (needs the prod `PVAR`) or a forced password reset.
- [ ] `DATABASE_PASSWORD` (note `compose.dev.yml` hardcodes `POSTGRES_PASSWORD=test123`; the base `compose.yml` uses `DATABASE_PASSWORD`, which is right for staging)

Set per environment:

- [ ] `ENVIRONMENT`: anything but `dev` (`staging`). Effects: API image built without dev dependencies, auth cookie `Secure`, `EMAIL_ENABLED` defaults to true, no hot-reload.
- [ ] `TZ`, `ROOT_DIR` (`/app`), `PAGINATE_PER_PAGE`, `VITE_PAGINATE_PER_PAGE`
- [ ] `COOKIE_DOMAIN=.v2.gamersplane.com` (the leading dot lets the cookie cover the site and API hostnames)
- [ ] `HOST_NAME=https://v2.gamersplane.com`: the public frontend URL. Used in CORS and in the activation/reset links in emails.
- [ ] `API_HOST_NAME=https://api.v2.gamersplane.com` and `VITE_API_BASE_URL=https://api.v2.gamersplane.com`
- [ ] `IMAGES_HOST_NAME=https://images.v2.gamersplane.com` and `VITE_IMAGES_BASE_URL=https://images.v2.gamersplane.com` (https, no trailing slash). Logos are served from `<images host>/logos/{id}.png`, and the frontend builds that URL from `VITE_IMAGES_BASE_URL` at build time, so a missing value breaks every logo. The API side also uses `IMAGES_DIR`.
- [ ] Cloudflare Turnstile (registration and contact forms): `VITE_TURNSTILE_SITE_KEY` (public; baked in at build time, example value in `.env.example`) and `TURNSTILE_SECRET_KEY` (API only, never committed). With the secret empty the API skips verification only when `ENVIRONMENT=dev`; anywhere else it rejects every registration and contact submission. In the Cloudflare widget settings, the allowed hostnames must include the staging frontend hostname and the dev one (`gamersplane.local`).
- [ ] Caddy site addresses, bare hostnames (no scheme, so Caddy obtains certificates): `API_SERVER_NAMES=api.v2.gamersplane.com`, `IMAGES_SERVER_NAMES=images.v2.gamersplane.com`, `SITE_SERVER_NAMES=v2.gamersplane.com`
- [ ] `DATABASE_DIALECT=postgresql`, `DATABASE_HOST=postgres`, `DATABASE_PORT=5432`, `DATABASE_DATABASE`, `DATABASE_USER`; leave `DATABASE_SSH_USERNAME` unset
- [ ] `CACHE_HOST`, `CACHE_TTL`: the `cache` service is commented out in `compose.yml` and nothing here requires it; **Needs decision:** whether the API still uses it (not verified).
- [ ] Email:
  - `EMAIL_HOST=email-smtp.us-east-2.amazonaws.com`, `EMAIL_PORT=587`, `EMAIL_START_TLS=true`
  - `EMAIL_USERNAME` and `EMAIL_PASSWORD`: the SES SMTP credentials from section 2 (not normal AWS keys; never committed)
  - `EMAIL_DOMAIN=<staging-host>` (the From domain; it must be the verified SES identity from section 3, or SES rejects the message)
  - Leave `EMAIL_ENABLED` unset (defaults to true outside dev) so activation and password-reset mail works
  - Set `MASS_EMAIL_ENABLED=true` for round 1 (fresh registrations only), so the new-game and forum-subscription mass mail can be tested; it defaults to true only when `ENVIRONMENT=prod`. It also requires `EMAIL_ENABLED`. Every mass send is copied to `CONTACT_EMAIL` (the `To:` address). Set it back to `false` before the prod import (see "Before the prod import" in section 8).

Not in `.env.example` (add them to the example too):

- [x] `IMAGES_HOST_NAME` (the URL), `IMAGES_SERVER_NAMES` (compose passes it to Caddy), `IMAGES_DIR` (the filesystem path, `/var/www/images`, never the URL: that gave `PermissionError: 'https:'` on avatar upload). All three are in `.env.example`.
- [ ] `V1_HOST_NAME`: used only as an extra CORS origin; leave unset unless v1 needs to call v2
- [x] `LEGACY_DATABASE_*`: gone with the legacy code; staging needs no MySQL.

## 6. Bring-up

What the repo does and does not provide today:

- `compose.staging.yml` exists: it builds the `proxy` service from `docker/Dockerfile-frontend` (the site plus Caddy) and publishes `443/tcp` and `443/udp` (HTTP/3), not 80. `compose.sh` only adds `compose.<env>.yml` if the file exists, so a typo in `-e` silently adds nothing.
- `compose.yml` publishes only `127.0.0.1:8000` (API). Postgres publishes nothing outside dev, except `compose.staging.yml`, which publishes it on `127.0.0.1:5432` of the droplet for a GUI client. Connect through an SSH tunnel, never by opening 5432 in the cloud firewall: `ssh -N -L 5433:127.0.0.1:5432 <user>@v2.gamersplane.com`, then point the client at `localhost:5433` with the database user and password from the server `.env`.
- The image build prerenders the SPA shell (`_shell.html`) by loading the root route, whose loader fetches from `VITE_API_BASE_URL`. If that API is unreachable the shell build fails; `npm run build` still exits 0, so the Dockerfile checks the file exists and fails the build. The root loader now tolerates a failed referral-links fetch, so a first deploy builds even though the public API is not up yet.
- The base `compose.yml` builds the API with `ENVIRONMENT` defaulting to `prod` in `api/Dockerfile` (the `ENVIRONMENT` build arg is only passed by `compose.dev.yml`), so staging gets the no-dev install.

Checklist:

- [x] `compose.staging.yml` written (TLS termination and the frontend are in the `proxy` service).
- [x] Confirm on first deploy that Caddy obtains certificates for all three hostnames with only 443 published (TLS-ALPN challenge); check `docker logs gamersplane-proxy`.
- [ ] Create `./images` (bind-mounted into the API and proxy) as the project owner, not root: `mkdir -p images/uploads`. Set `APP_UID`/`APP_GID` in `.env` to that user's `id -u`/`id -g` (default 1000) before the first build, so the API container writes uploads as them. They are build args, so changing them later needs a rebuild. If `./images` already exists root-owned, `sudo chown -R` it first.
- [ ] Check `https://<images host>/uploads/quarantine/anything` returns 404 (reported and removed images live there; the Caddy images block denies it). Staff view a report's quarantined copy through `GET /reports/{id}/snapshot-file` (needs `manage_reports`) instead.
- [ ] Check `https://<staging-host>/robots.txt` shows `User-agent: *` / `Disallow: /`, and `https://<staging-host>/sitemap.xml` is a 404. The site's Caddy block (`docker/caddy/sites/site.caddy`) proxies `/robots.txt` and `/sitemap*.xml` to `api:8000`; the API builds both from `ENVIRONMENT`: only `ENVIRONMENT=prod` serves the real `robots.txt` and the sitemap (index, static, forums, games, threads), every other environment blocks all crawlers and 404s the sitemap. Prod therefore needs `ENVIRONMENT=prod` and `HOST_NAME` set to the public site URL (sitemap and `Sitemap:` URLs are built from it). `frontend/public/robots.txt` was deleted so the static file can't shadow the API. The sitemap's content and speed can't be checked on staging; right after the first prod deploy, fetch `/sitemap.xml` and each child, confirm private forums and games are absent, and time them (the guest-readable forum scan runs on every request; add a short `Cache-Control` if it's slow).
- [ ] Check link previews: `curl -A Discordbot https://<staging-host>/forums/thread/<id>` should return the API's small HTML page with `og:title`, `og:description`, and `og:image` tags, while the same request without the user agent returns the SPA shell. Then paste a thread link into Discord or Slack and confirm the card. Caddy rewrites known preview-bot user agents (`@preview_bot` in `docker/caddy/sites/site.caddy`) to `/link-preview{path}` on the API; threads and forums a guest can't read, private games, and unknown paths get a generic site card. `HOST_NAME` must be set or `og:url` and `og:image` come out relative. Staging's `robots.txt` blocks all crawlers, so Twitterbot (which obeys it) won't build cards there; Discord and Slack will.
- [x] Start the stack:

  ```bash
  ./compose.sh -e staging up -d --build
  docker ps
  ```

  Expect `gamersplane-proxy`, `-api`, and `-postgres-1`.
- [x] Run migrations (script is `api/alembic.sh`; it runs `docker compose exec ... alembic` and uses the default compose file, so run it from `api/`):

  ```bash
  cd api && ./alembic.sh upgrade head
  ```

- [x] Load the reference data (referral links, publishers, genres, systems, forums, FAQs, deck types), run after migrations and before anyone registers (registering starts read tracking at forum 0, which must exist). Do not use `cli seed` on staging: it creates demo users with a known password and demo content.

  ```bash
  docker exec -i gamersplane-postgres-1 psql -U "$DATABASE_USER" -d "$DATABASE_DATABASE" -v ON_ERROR_STOP=1 < docker/staging/seed.sql
  ```

- [x] Register your own account through the site (real email, your own password), then give it the system roles and make it an admin (use the account's id from the `users` table, usually 1):

  ```bash
  docker exec -i gamersplane-postgres-1 psql -U "$DATABASE_USER" -d "$DATABASE_DATABASE" -v ON_ERROR_STOP=1 -v admin_id=1 < docker/staging/roles.sql
  ```

  The account has to be activated first (the activation email, or `UPDATE users SET activated_on = now() WHERE id = 1` if mail isn't working yet).
- [ ] To start staging over, drop and recreate the database (or `docker compose down -v` for the `gp_postgres_db` volume), run migrations, and repeat the three steps above. Users are wiped too, so register again.
- [ ] `docker/staging/seed.sql` and `roles.sql` are generated by `docker/staging/make_seed` from the dev database (`cli seed` first, with the stack up). They carry the alembic revision they were made at; after a migration that changes one of those tables, regenerate and re-check the row counts the script prints (expected: publishers 22, genres 6, systems 34, forums 27, FAQs 10, deck types 2, roles 4).
- [ ] Schedule the nightly maintenance, which repairs the stored thread and forum post counts and the autocomplete term use counts (and removes pending terms no character uses). Check the server's clock first with `timedatectl`: the line assumes UTC, where 08:00 is 3am EST (4am during daylight saving time). Then add this with `crontab -e`, as the user who runs the stack (in the `docker` group; the log goes to their home directory, so it is writable):

  ```cron
  0 8 * * * docker exec -w /app/src gamersplane-api python -m app.maintenance >> "$HOME/maintenance.log" 2>&1
  ```

  Run it once by hand with the same command (without the redirect): `docker exec -w /app/src gamersplane-api python -m app.maintenance`. To run only some jobs, name them: `forum_recount`, `autocomplete_recount`, or both (`docker exec -w /app/src gamersplane-api python -m app.maintenance forum_recount`). It prints one timestamped line per job: `forum_recount: thread post counts: N corrected, forum counts: N corrected` and `autocomplete_recount: N corrected, N added, N removed`. Zeros are normal, and small term numbers are expected (use counts aren't lowered when a character drops a term, until this runs). Repeated thread or forum corrections point to a bug in the live counting. `FAILED` (with a traceback above it, and a non-zero exit) or skipped unreadable characters need a look.
- [ ] Check the API: `curl -s http://127.0.0.1:8000/referral_links` on the droplet (a public route), then over the public hostname. `/docs`, `/redoc`, and `/openapi.json` are turned off in every environment; confirm `https://api.v2.gamersplane.com/docs` returns 404.

## 7. Email verification

- [ ] Send a test message with a real recipient from the droplet:

  ```bash
  docker/email/send_test <to>
  ```

  It prints the SMTP settings in use (not the password) and the server's response, or the SMTP error. While in the sandbox the recipient must be a verified SES identity; otherwise SES rejects it with "Email address is not verified". Bad credentials show as an authentication error, and a blocked port 587 as a timeout or connection error.
- [ ] Gmail: send to a verified Gmail account, open "Show original", and confirm `dkim=pass` (signed by `amazonses.com` or the `<staging-host>` domain), `spf=pass`, and `dmarc=pass`.
- [ ] Check it did not land in spam. Mark "not spam" once if it did, then re-test later.
- [ ] mail-tester.com (needs production access, since its address is not a verified identity): copy the one-time address from the site, `docker/email/send_test <that address>`, then open the score page. Aim for 9+/10.
- [x] First staging activation mail (2026-12-02, sent by the old self-hosted postfix): DKIM passed, and the score was 5.1 against a 5.0 threshold from the template alone (HTML-only part, low-contrast text, a mostly-image body). That still stands with SES: fix the template (plain-text alternative, real paragraphs, a logo URL that serves an image) before wider testing; see the todo list "Email styling". Gmail then rejected mail from the droplet IP with `550-5.7.1 IP not authorized`, which is why staging moved to SES.
- [ ] Register a new user with a Gmail address -> the activation email arrives -> the link (`<HOST_NAME>/activate?token=...`) activates the account. This needs the frontend deployed.
- [ ] Password reset: request a reset, confirm the email arrives, and that its link (`<HOST_NAME>/reset-password?token=...`) opens the reset page and sets a new password.
- [ ] A failed send is only logged (`docker logs gamersplane-api`, look for "Failed to send email"); there is no queue to inspect or retry.

### Game activity emails

Built on `dev/gm_emails`. In dev only the invite email has been seen in a real send (it bounced because the dev user's address is `test@test.com`); the rest are covered by tests only.

- [ ] **Round 2 only: staging data must not mail real users.** Round 1 has fresh testers who expect mail. Per-event game emails (invite, apply, accept, character approved, ...) are not `mass`, so `MASS_EMAIL_ENABLED` does not gate them. With `EMAIL_ENABLED` on (the default outside dev), any game action on staging mails the address on the account. If staging holds imported prod users, scrub their emails first or set `EMAIL_ENABLED=false` for those runs. Decide this before the prod import reaches staging. An `EMAIL_ALLOWLIST` guard in `send_email` is planned for after release, so until then this checklist item is the only safeguard.
- [ ] Real-send walkthrough with three accounts on real addresses (GM, co-GM, player): apply -> GMs mailed; invite -> player mailed with the system logo (and none for a `custom` system); accept invite -> GMs; approve player; submit a character -> GMs; approve / reject / remove a character -> owner; make / remove GM -> that player; player leaves -> GMs; GM removes a player (and a co-GM) -> that person.
- [ ] Confirm these send nothing: a GM acting on their own character or on another GM's, a player declining an invite, a GM withdrawing an invite, an owner withdrawing their own character.
- [ ] Logos: emails load system logos from `<IMAGES_HOST_NAME>/logos/<system_id>.png` (the images host, served from `./images/logos`, only when the system has `has_logo`) and the header logo at `<HOST_NAME>/images/header_logo.png` (the frontend origin, from `frontend/public/images/`; the SPA fallback may answer that path with `_shell.html` instead of an image, so check it with curl). Both hosts must be publicly reachable from the recipient's mail client. Open an invite in Gmail and check the images show, once for a system with a logo and once for `custom` (no logo).
- [ ] Preferences: with "Receive GM emails?" / "Receive game emails?" set to No in profile settings, the matching mail stops. A user with no stored row receives it (both default on).
- [ ] With email disabled, each trigger writes a "would have mailed" line to the API log (confirms the hooks fire). Check `docker logs gamersplane-api` on a dev run.

### Forum subscription emails

Built on `dev/forum_subs`. Subscribers choose `forumSubType` (`all`, `new content`, or `none`; a missing row means `new content`). Covered by tests only; nothing has been real-sent yet.

- [ ] **These are `mass` emails.** Unlike the per-event game and PM emails, subscription mail is sent BCC in batches of 49 (SES allows at most 50 recipients per message, and the To address takes one) with `mass=True`, so it is gated by `MASS_EMAIL_ENABLED` (on by default only when `ENVIRONMENT=prod`). A real-send test in dev or staging needs `MASS_EMAIL_ENABLED=true` as well as `EMAIL_ENABLED=true`, and with `MASS_EMAIL_ENABLED` unset nothing is sent. Subscriptions only exist for users who (or whose imported rows) subscribed, so staging data is a risk only after the `forumSubs` import; imported users are set to `none` (see section 8).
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

### Before the prod import (round 2)

Do these in order, before any migrated data reaches staging. Round 1 runs with `MASS_EMAIL_ENABLED=true` and only fresh testers, so this is the point where staging could start mailing real people.

- [ ] Set `MASS_EMAIL_ENABLED=false` in the server `.env` and recreate the API container.
- [ ] Decide how per-event mail (game events and PMs, not covered by the mass flag) is kept from reaching real users: scrub the imported `users.email` values, or set `EMAIL_ENABLED=false` for the whole round. There is no `EMAIL_ALLOWLIST` guard yet.
- [ ] Only then load the import. Confirm `forumSubType = none` was written for every imported user and the `gmMail`, `gameMail`, `newGameMail`, and `pmMail` values came through (see the gaps below).

- [x] `compose.staging.yml` and the frontend build now exist; the stale `docker/Dockerfile-nextjs` is removed (section 0 and 6).
- [x] TLS and published proxy ports for staging: Caddy on 443 (section 0 and 6).
- [x] Frontend `/reset-password` page is built.
- [ ] No retry queue, mail log, or bounce handling: the API logs and swallows SMTP errors, so a user never sees a failed activation email, and a transient SES failure drops the message. SES reports bounces and complaints itself; wire up SNS notifications (or at least watch the SES reputation dashboard) and consider suppressing addresses that hard-bounce.
- [ ] Prod `user_meta` import must carry `gmMail`, `newGameMail` (and `pmMail`) in the `"1"`/`"0"` format. A missing `gmMail`, `gameMail` or `pmMail` row means ON; a missing `newGameMail` row means OFF. Check v1's convention for a missing `gmMail` row before the import, so nobody who opted out in v1 starts receiving GM mail.
- [ ] **PM notification emails** (every new PM mails the recipient, gated on `pmMail`, default on; the body has a 300-character plain-text preview with images shown as `[image]` and quotes dropped). Real-send one PM and one reply, confirm the preview and the `/pms/<id>` link. Like the game emails these are not `mass`-gated, so the staging-data item above applies. Check v1's convention for a missing `pmMail` row at the `user_meta` import, as for `gmMail`.
- [ ] `gameMail` is new, so every existing user receives player-facing game emails (invited, accepted, character approved, ...) without having opted in. Consider telling users in the release notes where to turn it off (profile settings, "Receive game emails?").
- [ ] **Forum subscription import** (`migration/`, unbuilt): import v1 `forumSubs` (`type` `f`/`t`, `ID`) into `forum_subscriptions`, dropping rows whose forum or thread no longer exists, and write `forumSubType = none` explicitly for every imported user so members who have left are not mailed. Users who then want email must switch it on in profile settings or on Manage Subscriptions; mention that in the release notes. New users and anyone without a row default to `new content`.
- [ ] Subscription emails call the BCC send once per (mode, subscription kind) group of up to 49 recipients; a forum with thousands of subscribers sends many messages from a request background task, and SES enforces a per-second send rate. Watch the API logs and the SES sending statistics on the first busy forum after launch.
- [ ] Make sure the mailbox in the DMARC record (`rua=mailto:postmaster@gamersplane.com`) exists and is read, since DMARC reports go there.
- [ ] Rate limits (contact, register, resend activation, password reset, login failures; `app/helpers/rate_limit.py`) are per-process and in memory, so running more than one API worker or container needs a shared store before the limits mean what they say. The client IP is the rightmost `X-Forwarded-For` entry, so Caddy must be the one setting it (and the API must not be reachable around Caddy).
- [ ] No backups for the `gp_postgres_db` volume or `./images`. **Needs decision:** backup approach, even for staging.
- [x] Avatar upload hardening (Pillow decompression-bomb limit, error handling, size check) before opening uploads to outside testers.
- [x] Responsive layout and light/dark mode: done for now (merged #155; the Tiptap editor pass is done too). Leftovers are tracked in the todo list.
