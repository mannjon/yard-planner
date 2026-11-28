# Yard Planner (web) — deploy guide

Standalone, publicly hostable Yard Planner with per-account layouts.
Same yard for everyone; every account's placements / terrain / settings are
stored separately in Postgres and scoped to that account's session.

## Stack

- Next.js 15 (App Router) + React 19 + TypeScript + Tailwind CSS 3
- Postgres via `DATABASE_URL` (Neon-compatible)
- three.js for the 3D view
- Auth: email + 4-digit PIN, sessions in an httpOnly cookie

**DB library choice: plain `pg`, no ORM.** The data model is six small tables
and a dozen fixed queries. Drizzle would add codegen/migration tooling for no
benefit here; instead the schema is created idempotently
(`CREATE TABLE IF NOT EXISTS …`) the first time the app touches the database
(see `src/lib/db.ts`), so a brand-new Neon database needs **no migration
step** — just the connection string.

## Environment variables

| Name           | Required | Notes                                             |
| -------------- | -------- | ------------------------------------------------- |
| `DATABASE_URL` | yes      | Neon Postgres connection string (pooled is fine). |

That's the only one. Sessions/PIN hashing use Node's built-in crypto
(scrypt + SHA-256), no secrets to configure. Cookies are `Secure`
automatically in production.

## Deploy on Vercel (needs Jonathan's sign-in — do this part in the browser)

1. **Create the database first** (so its connection string exists):
   Vercel dashboard → Storage → Create Database → **Neon Postgres**.
   Pick a region near Texas (e.g. Washington, D.C. `iad1` is fine).
   Neon auto-creates the `DATABASE_URL` env var when the database is
   connected to the project in step 3 — or copy the connection string from
   the Neon console and paste it manually.
2. **Push this folder to a GitHub repo** under `mannjon`
   (one app = one repo), e.g. `mannjon/yard-planner-web`.
   From this folder: `git init && git add -A && git commit -m "Yard Planner web"`,
   create the empty repo on github.com (signed in), add it as `origin`, push.
3. **Import the repo into Vercel**: vercel.com/new → pick the repo →
   Framework preset auto-detects Next.js → before deploying, confirm the
   Neon database is connected to the project (Storage tab) so
   `DATABASE_URL` is present → Deploy.
4. Open the deployed URL, **Sign up** with your email + a 4-digit PIN,
   place a few pieces, reload — the layout should persist. Then have
   Jonathan's wife sign up with her own email/PIN and confirm she starts
   with an empty yard (accounts are fully separate).

No build settings to change: `npm run build` / `next start` defaults.
No cron jobs, no extra services.

### Alternative: deploy from the CLI later

```bash
npm i -g vercel
vercel link        # sign-in required — Jonathan's account
vercel env pull    # after the Neon DB is connected in the dashboard
vercel --prod
```

## Local development

```bash
cp .env.example .env   # set DATABASE_URL to any Postgres
npm install
npm run dev            # http://localhost:3000
```

Any Postgres works locally (the schema auto-creates). There is no seed data:
every new account starts with the same empty parcel.

## What was verified before handoff (2026-11-28)

- `npx tsc --noEmit` — clean.
- `npm run build` — clean production build (all routes listed, no errors).
- **Full API smoke test against a real Postgres** (embedded Postgres 19,
  production build via `next start`), 17/17 checks passed:
  unauthenticated reads → 401; `/` redirects to `/login` when signed out;
  signup creates an account and logs in; placements/terrain/settings save
  and reload; **a second account sees an empty yard and cannot move the
  first account's pieces** (all queries scoped by `user_id`); duplicate
  signup → 409; 5 wrong PINs → further attempts (even with the right PIN)
  → 429 for the lockout window; logout destroys the session; login page and
  `/aerial.jpg` serve 200.

## Not verified / known limits

- **Touch gestures were not driven on a physical phone.** The gesture rules
  are implemented exactly as specced (see the "GESTURE LAW" comment block at
  the top of `src/components/Planner.tsx` and the camera notes in
  `src/components/Yard3D.tsx`), and the code compiles, but the feel —
  especially drawer drag-out vs scroll on a real Android WebView — needs
  Jonathan's on-device check after deploy, same as the Space version did.
- **Photo registration**: the aerial is registered with the south fence on
  y=0 spanning 156', rotation −0.79°, uniform scale (constants in
  `src/lib/catalog.ts`: `PHOTO_ROT_DEG`, `PHOTO_H`). The 2D and 3D views use
  the same constants; if the photo looks a degree off in 3D vs Top, flip the
  sign of the rotation in `src/lib/textures.ts` (`buildGroundCanvas`).
- PIN lockout is per-email and time-based (5 failures / 15 min, stored in
  `login_attempts`). There is no password-reset flow — a forgotten PIN
  means editing the `users` row in Neon (delete the row to let them sign
  up again; that also deletes their layout via FK cascade).
- Sessions last 30 days; there is no "log out everywhere" UI (deleting the
  user's rows in `sessions` does it).
