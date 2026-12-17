# Family Room — Family Task Manager & Parental Supervision Platform

React + TypeScript + Vite + Tailwind frontend (GitHub Pages) on a free-tier **Supabase** backend (Auth, PostgreSQL + RLS, private Storage, Edge Functions). Maps: Leaflet + OpenStreetMap. Everything runs on free tiers — **no paid services, no billing activation**.

**Model:** every person has their own account → a *parent* creates a **Family Room** with an **invite code** → a child enters the code and sends a **join request** → a parent **approves** → the child is a member. Roles (`owner` / `parent` / `child`) live **per room**, not on the account. Multiple parents and children per room; the owner controls each parent's permissions.

---
## 1. Quick start (local)

```bash
npm install
cp .env.example .env        # fill in VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY
npm run dev                 # http://localhost:5173
```
Without `.env` the app shows a "Setup needed" screen instead of crashing.
Camera, geolocation and notifications work on `http://localhost` and on any `https://` site (browsers refuse them on plain http elsewhere).

## 2. Supabase setup (free project) — exact steps

1. Create a free project at supabase.com. **Do not** enable any paid add-on.
2. **Database → SQL Editor → New query**, paste the whole of [`supabase/setup_all.sql`](supabase/setup_all.sql), **Run** once.
   (It is the 5 files in `supabase/migrations/` concatenated in order; you may run them one by one instead. Regenerate with `npm run build:setup`.)
   It creates tables, RLS policies, RPC functions, the private `proofs` bucket + storage policies, grants, realtime publication, and (if available) a per-minute `pg_cron` job.
3. **Authentication → Providers → Email**: keep *Confirm email* ON. **Authentication → URL Configuration**: set *Site URL* to your deployed URL and add `http://localhost:5173/**` and your GitHub Pages URL to *Redirect URLs*.
4. **Project Settings → API**: copy the *Project URL* and the **anon/public** key into `.env`. **Never** copy the `service_role` key anywhere in this repo.
5. (Recommended) **Authentication → Attack Protection**: enable CAPTCHA (Cloudflare Turnstile is free) and review rate limits.
6. **Database → Extensions**: enable `pg_cron` if the setup script reported it as unavailable (needed for missed-task marking while nobody has the app open — see limitations).
7. **Deploy the Edge Functions** (required for server-side file inspection):
   ```bash
   npm i -g supabase            # or: npx supabase ...
   supabase login
   supabase link --project-ref YOUR-REF
   supabase functions deploy validate-proof delete-room delete-account
   supabase secrets set ALLOWED_ORIGIN=https://YOUR-USER.github.io     # restrict CORS
   # optional retention job:
   supabase functions deploy purge-expired-proofs --no-verify-jwt
   supabase secrets set CRON_SECRET=$(openssl rand -hex 24)
   ```
   `SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` are injected into functions by Supabase itself.
   *If you skip step 7*, uploads cannot be submitted (the database requires the validation stamp). For a throw-away demo only, you can run
   `update app_config set value='false' where key='require_edge_validation';` — this weakens upload protection (no magic-byte check).
8. Optional retention schedule (only deletes proof if a room owner set a retention period):
   ```sql
   select cron.schedule('purge-proofs','17 3 * * *', $$ select net.http_post(
     url:='https://YOUR-REF.supabase.co/functions/v1/purge-expired-proofs',
     headers:='{"x-cron-secret":"YOUR-CRON-SECRET"}'::jsonb) $$);   -- needs the pg_net extension
   ```

## 3. First run
1. Sign up as **Parent** → verify email → sign in → **Create a room** → copy the invite code.
2. In another browser/profile sign up as **Child** → *Join with code* → "Waiting for approval".
3. As the parent: **Join requests → Approve**. The child's screen switches to the Member dashboard by itself.
4. Parent: **Create & assign task** (start a minute from now) → child gets the alarm → **START TASK** → capture → parent **Submitted proof → Approve/Reject**.

## 4. Deploy to GitHub Pages (free)
1. Push this repo to GitHub (the `.gitignore` already excludes `.env`).
2. **Settings → Pages → Source: GitHub Actions**.
3. **Settings → Secrets and variables → Actions → Variables**: add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (public values, not secrets).
4. Push to `main` — `.github/workflows/deploy.yml` type-checks, tests, builds with the correct base path and publishes. The app uses hash routing (`/#/p/...`) so deep links and refreshes work on Pages.
5. Add the final URL to Supabase *Redirect URLs* (step 3 above) and to `ALLOWED_ORIGIN`.

---
## 5. Roles & permissions
| Capability | Owner | Parent | Child |
|---|---|---|---|
| Room settings, rotate/disable invite, delete room, transfer ownership | ✔ | ✘ | ✘ |
| Grant parent role / edit parent permissions | ✔ | ✘ | ✘ |
| Approve / reject joins | ✔ | if `can_approve_joins` | ✘ |
| Remove children (parents only by owner) | ✔ | if `can_manage_members` | ✘ |
| Create / edit / assign / cancel tasks | ✔ | if `can_manage_tasks` | ✘ |
| Review proof | ✔ | if `can_review_submissions` (never their own) | ✘ |
| View children's location | ✔ | if `can_view_location` | ✘ |
| Own tasks, submit proof, own status | ✔ | ✔ | ✔ (own only) |

A child row can **never** carry parent permissions (database `CHECK`). Only accounts registered as *Parent* can ever hold the parent/owner role.

## 6. Architecture
* **No client writes.** `anon`/`authenticated` have `SELECT` only (through RLS). Every mutation is a `SECURITY DEFINER` RPC that derives the caller from `auth.uid()` and ignores any client-supplied role/user/family id.
* **RLS on every table**; every self-access policy also requires *live* room membership, so a removed member loses access instantly.
* **Proof pipeline:** `begin_submission` (draft) → upload to private bucket (storage policy checks path, ownership, DRAFT state, ≤4 photos / 1 video, extension) → **`validate-proof` Edge Function** (object count, size, MIME, *real file signature*) stamps the draft `VALIDATED` and snapshots object IDs → `submit_task_proof` (exact 4 photos / ≥10 s video, deadline, capture-time window, snapshot match) → parent `review_submission`. Validated drafts are frozen (no swap after validation).
* **Missed tasks / reminders** are computed server-side from server time (`process_task_events`) by `pg_cron` every minute *and* whenever any member's open app calls `refresh_room`.
* Media is never public: 60-second signed URLs only.

## 7. Tests — what was actually run
Run in the build environment before packaging:

| Suite | Command | Result |
|---|---|---|
| TypeScript | `npm run typecheck` | **pass** |
| Production build | `npm run build` | **pass** |
| Unit + component + static-security (27 tests) | `npm test` | **27 / 27 pass** |
| **SQL / RLS / storage-policy suite on real PostgreSQL 16** (77 tests) | `npm run test:sql` | **77 / 77 pass** |
| `setup_all.sql` applied to a pristine database | psql | **pass** (16 policies, 0 public tables without RLS) |
| `npm audit --omit=dev` | | 0 vulnerabilities |

The SQL suite covers: individual accounts; parent-only room creation; invite codes (generic errors, throttling, rotation, disable, expiry, 24 h cool-down); join → approve/reject; owner-only parent grants; permission flags; last-owner protection; **cross-family isolation**; direct-write denial for `anon`/`authenticated`; internal functions not callable; task authorisation & validation; exactly-4-photo and ≥10 s video rules; storage path/ownership/limit policies; swap-after-validation defence; review/reject/resubmission policy; missed-task and reminder generation; location consent/lifecycle/permissions; removal cuts access immediately; audit visibility; room deletion cascade.
`npm run test:sql` needs a PostgreSQL server (set `TEST_DATABASE_URL`; `tests/sql/pg-local.sh` starts a throw-away local one). It uses a small stub of Supabase's `auth`/`storage` schemas (`tests/sql/00_supabase_stub.sql`).

### NOT run (be aware)
* **Anything against a live Supabase project** — real Auth e-mail flows, real Storage uploads/signed URLs, Realtime, `pg_cron`, rate limits. The SQL logic is tested on plain Postgres with a stub; the Supabase-specific pieces are not.
* **Edge Functions** (Deno) were not executed. Their pure logic (`_shared/magic.ts`) is unit-tested; the HTTP/Storage wiring is not. Deploy and smoke-test them (upload 4 photos → submit) before relying on them.
* **Real-browser behaviour:** live camera, MediaRecorder, geolocation, browser notifications, alarm sound, Leaflet map rendering, the 3D scene. No browser was available; component tests use mocks.
* **Mobile & desktop responsiveness was not visually verified** (no browser). The layout is built mobile-first (flex/grid, drawer navigation, safe-area insets) but needs a manual pass on your devices.
* **GitHub Pages deployment** and the GitHub Actions workflows were not executed.
* No automated end-to-end test of the *complete* login → room → task → proof → review journey through the UI.

## 8. Free-tier limitations (do not treat as unlimited)
* **Supabase Free:** ~500 MB database, ~1 GB file storage, limited egress, Edge Function and Realtime quotas; **projects are paused after ~1 week of inactivity** (open the dashboard to resume). Check current limits at supabase.com/pricing. The app stops new submissions at a configurable cap (`storage_cap_bytes`, default 900 MB) and shows "Storage is full"; it never deletes proof automatically unless the owner sets a retention period.
* Photos are compressed (≤1280 px JPEG); videos are capped (1.2 Mbps, ≤120 s).
* **E-mail:** Supabase's built-in sender is heavily rate-limited; sign-ups and resets can be delayed. A free third-party SMTP is possible but needs an account — not added without your approval.
* **OpenStreetMap tiles** are for light use (their tile usage policy applies); attribution is shown.
* **Static hosting cannot push notifications when the app is closed.** Alarms, reminders and browser notifications work **only while the app is open in a tab**; the UI says so and shows when permission is denied/unsupported. Missed-task *status* is still set on time by `pg_cron`.
* **Location:** browsers give no background location. Sharing runs only while the page is visible, after explicit consent, with a visible "Sharing location" indicator, and ends when the tab is hidden/closed (stale sessions are closed after 3 min). Parents see "live" only if the last point is <90 s old. Points are deleted after 7 days.

## 9. Remaining security risks (nothing here is "100 % secure")
1. **Live-camera-only is a strong deterrent, not a guarantee.** A determined user with a modified client or virtual camera can upload pre-made images. Mitigations: no file picker, capture-time window, server-side signature/size/count checks, parent approval.
2. **Video duration is client-reported.** Server bounds: the draft must have existed ≥10 s, plus size/type checks. Real duration is not parsed server-side (no free media-processing service).
3. **No malware scanning** (no genuinely free scanner). Files are never executed or rendered as HTML; only JPEG/WebP/WebM/MP4 signatures are accepted.
4. **A compromised parent account** can approve joins and see proof/location. Use strong passwords; consider enabling CAPTCHA/MFA in Supabase.
5. **A leaked invite code** only allows *requests*; approval is required. Rotate/disable it in Settings.
6. **Login rate-limiting** relies on Supabase Auth's built-in limits (+ optional CAPTCHA). Invite-code guessing is throttled in the database (5 failures/hour).
7. **Security headers:** GitHub Pages cannot set HTTP headers. A CSP `<meta>` is included (no inline scripts); `frame-ancestors`, HSTS and `Permissions-Policy` cannot be set there (GitHub Pages does serve HTTPS). Put the site behind a free Cloudflare proxy if you need real headers.
8. The CSP allows inline *styles* (needed by Leaflet/Framer Motion).
9. Invite-code generation uses `gen_random_uuid()` as the entropy source (cryptographically random in PostgreSQL ≥ 13) with rejection sampling.
10. Supabase's anon key is public by design; safety depends on the RLS policies in this repo. Do not disable RLS or add broad policies.

## 10. Deviations / design decisions (please read)
* **Tasks → assignee** uses a *trigger* (`tasks_validate`) that requires membership at assignment time, instead of the composite foreign key from the v2 plan. Reason: a composite FK would cascade-delete a removed member's history; now their tasks are cancelled and their submissions kept.
* **Only child members share location** (privacy minimisation); parents' own location is never collected. Owner can switch location off for the room.
* **Sidebar:** "Assign Task" is the *Assign to* field of **Create & assign task** plus *Edit / reassign* on each task; "Scheduled / Pending / Completed / Missed" are separate pages sharing one list component.
* **Parents can be assigned tasks only by direct database action**; the UI assigns to children.
* Rejection can optionally set a **new deadline** (needs `can_manage_tasks`), otherwise resubmission is possible only until the original deadline.
* A submit grace period of 120 s after the deadline lets a slow upload finish; a task is marked MISSED after deadline + grace.
* Reviewers cannot review their own submission.
* Account deletion refuses while the user still owns a room (transfer ownership or delete the room first).

## 11. Project layout
```
src/{components,pages,layouts,auth,services,hooks,lib,types,utils,styles}
supabase/migrations/        5 ordered SQL files (tables, RLS, RPCs, storage policies, grants)
supabase/setup_all.sql      same, concatenated for one-paste install
supabase/functions/         validate-proof, delete-room, delete-account, purge-expired-proofs, _shared
tests/unit                  Vitest (logic, components, static security checks)
tests/sql                   RLS / role-isolation suite on real PostgreSQL
.github/workflows           ci.yml, deploy.yml
```
## 12. Android later
The web app talks to Supabase only through RLS-protected tables and RPCs, so an Android client can reuse the same backend unchanged (same auth, RPCs, storage policies).
# family-task-manager
