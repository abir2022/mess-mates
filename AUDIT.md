# MessGuild — Production & Google Play Audit

**Date:** 29 November 2026  
**Target audited:** <https://mess-mates.vercel.app> (production)  
**Database:** Supabase project `eyzjjtyyujyexxxuudlmz` (live)  
**Repo:** `github.com/abir2022/messguild` (public, `main`)  
**Auditor:** senior engineering review — live probes, source review, and the automated gates in this repo

---

> **Fix status (29 November 2026):** the three P1 security holes and the Play blockers in this report have been actioned — see `PLAY_RELEASE.md` and migration `013_play_launch.sql`. Payment copy and the WhatsApp purchase path are removed, deletion is self-service, UGC has report/block/moderation, the legal pages are complete, and the icons/manifest are Play-ready. This audit remains the pre-fix evidence; the remaining Play work is the external TWA build and Console declarations.

## 1. Executive summary

The web product is in good shape for a pre-revenue PWA: the accounting engine is tested, RLS is enabled everywhere checked, the live site serves correctly, and migrations 010–012 are already applied in production. The deployed client, however, is **two days behind the working tree**, and three live security holes need fixing before growth.

For Google Play the project is **not publishable yet**. There is no Android artifact, no domain verification file, no in-app account deletion, and the Pro flow sells a digital subscription through WhatsApp, which Play does not allow for in-app digital goods. Chat, display names and avatars are user-generated content with no report/block mechanism, and reviewers cannot sign in with a magic link.

### Release decision

| Area | Verdict |
|---|---|
| Web production | **Live, usable, needs the P1 security fixes** |
| PWA install | **Degraded** — icons are 500×500, no 512×512 PNG |
| Google Play | **Blocked** — no Android app; 7 policy/product gaps |
| Security | **3 live holes** (anon leaderboard read, join-approval bypass, anonymous error-log writes) |
| Reliability | Refresh-token race produces a 400 on every page load |
| Docs | `PROJECT.md` is stale about which migrations are live |

---

## 2. What is actually deployed

| Item | Live value | Evidence |
|---|---|---|
| HTML last modified | **27 Nov 2026 04:39 GMT** | `Last-Modified` header |
| Repo `main` pushed | **27 Nov 2026 02:13 UTC** | GitHub API |
| Entry bundle | `index-xO-TJSJW.js` | live HTML |
| Local build entry | `index-cb5yDgGz.js` | `dist/index.html` |
| `AccountSheet`, guild voting, challenges | **absent from live bundle** | `guild_look`, `my_challenges`, `AccountSheet` = 0 matches |
| Database migrations | **010, 011, 012 applied** | `cycle_totals`, `game_roll`, `guild_look_open`, `my_challenges` return domain errors, not `PGRST202` |

**Consequence:** the live site does **not** include the phone logout button, the dashboard Go Pro button, the account sheet, guild appearance voting, or mess-vs-mess challenges. The database already supports them. Pushing `main` will deploy them.

### Live health checks (passed)

- `GET /` → **200**, HSTS present, Vercel cache hit.
- Landing page renders at 360 px and desktop with **no horizontal overflow**.
- Sign-in page renders: Google, email fallback, Privacy and Terms links.
- `/#/privacy` renders without authentication; `/#/terms` is linked.
- Service worker registers and controls the page (`swController: true`).
- Manifest, `logo.png`, hero and all landing images return 200.
- Anonymous reads of `profiles`, `messes`, `signup_errors`, `push_subscriptions` return **no rows / 401** — RLS is doing its job there.
- `create_mess` without a session returns **“Not signed in”**.
- `deposit-proofs` is private and its folder policy is correctly scoped by mess.

### Live console

One recurring error:

```
POST https://eyzjjtyyujyexxxuudlmz.supabase.co/auth/v1/token?grant_type=refresh_token → 400
```

This is not cosmetic — see **P1-4**.

---

## 3. P0 — Google Play release blockers

### P0-1. There is no Android application

The repository has no `android/` project, no Trusted Web Activity configuration, no package name, no signing key and no App Bundle. `/.well-known/assetlinks.json` returns **404**, so even a TWA would show a URL bar instead of running full screen.

**To publish:** wrap the PWA with Bubblewrap/PWABuilder as a TWA, choose a permanent application ID (for example `com.nexabro.messguild`), generate and securely store an upload keystore, host `assetlinks.json` with the Play App Signing SHA-256 fingerprint, build an `.aab`, and run an internal test track first. Target the Play-required API level at submission time (35+ today; Play raises it annually).

### P0-2. Account deletion is not available in the app

`delete_my_account()` exists in `007_governance.sql`, but the button was deliberately removed from the UI in the ledger pass (`PROJECT.md` §27.2). What remains is “leave the mess, then ask the admin on WhatsApp”.

Google Play’s data-deletion policy requires apps that let people create an account to offer **an in-app path to request deletion** and **a public web URL** where deletion can be requested. The privacy policy’s WhatsApp number does not satisfy the in-app requirement, and deletion is currently gated behind an admin approving the leave request.

**Fix:** add **Delete account** to the Account sheet (it already exists), with a clear explanation that settled months keep their amounts without the person’s name. Do not require admin approval for the deletion of identity; require only that the person has no active mess (or auto-leave). Add a public `/delete-account` page and put that URL in Play Console.

Note: the current RPC anonymises `profiles` but leaves the `auth.users` row and email in place. A true deletion needs a server-side call with the service role (Supabase Edge Function) to delete the auth user, or an explicit retention statement.

### P0-3. Pro is sold through WhatsApp, outside Play Billing

The landing page, the Pro sheet and the account sheet all open `wa.me/8801797989412` to arrange **৳199/month**. Google Play requires digital subscriptions and in-app digital goods to use Google Play Billing (subject to the small set of approved alternative-billing programmes). Shipping this link inside an Android app is a payments-policy violation.

**Options:**
1. Integrate Play Billing for the Android build, and grant entitlement server-side (the `protect_pro_flag` trigger already blocks client writes).
2. Ship the Android build without any purchase path and keep Pro as a web-only arrangement.
3. Use an approved alternative billing programme if the account is eligible.

Whichever is chosen, the Play build and the web build need different purchase surfaces.

### P0-4. User-generated content has no report/block or moderation

The app hosts free-text chat (`mess_messages`), display names, guild names, avatars, poll questions/options and bazar item text. There is **no report control, no block control, no profanity filter, no moderation queue and no terms acceptance at sign-up**.

Google Play’s UGC policy requires apps that host user content to provide:
- acceptance of terms before posting,
- a way to report content/users,
- a way to block a user,
- moderation and removal of abusive content,
- consequences for repeat abuse.

**Fix:** add a “Report” action on messages and profiles, a mess-level admin moderation queue, a block list, and a terms checkbox on first sign-in. The existing removal poll covers membership, not content.

### P0-5. Reviewers cannot sign in

Authentication is Google OAuth or an email magic link. Google Play reviewers cannot open the developer’s inbox or a personal Google account, so they cannot reach the app behind the auth gate.

**Fix:** create a review account with a documented, non-email credential (for example a Supabase user with a password, or a review-only OTP), plus a seeded mess. Put those credentials in Play Console → App access, and keep the account alive.

### P0-6. Store icon and maskable icon are not Play-ready

`logo.png` is **500×500**, not 512×512, contains a wordmark that reaches near the edges, and is also declared as the **maskable** icon. Play Console requires a 512×512 32-bit PNG app icon; Android adaptive icons crop maskable art to a circle/squircle, which will clip this wordmark.

**Fix:** export a 512×512 store icon without the wordmark; export 192×192 and 512×512 `purpose:any` icons; export a separate 512×512 maskable icon with the glyph inside the 80% safe zone. Keep the SVG for browsers only.

### P0-7. Privacy policy and Data safety are not submission-grade

The live privacy page is ~1,500 characters in four sections, last updated 25 November. It has no data-controller identity, no email contact, no legal basis, no processor list (Supabase, Vercel, Google Fonts), no international-transfer statement, no per-data-type retention, no children’s section and no change-notification clause. It is served only at `/#/privacy`, a JavaScript hash route.

Play requires a publicly reachable privacy policy that describes what is collected, how it is used and shared, retention and deletion. Data safety must declare email, name, photo, financial info (expenses, deposits), messages, app interactions/crash logs and user IDs, state that data is encrypted in transit, and state the deletion route.

**Fix:** publish a static `/privacy` and `/terms` (not hash-only), name the operator and a contact email, list Supabase/Vercel/Google Fonts as processors, and complete the Data safety form. Add the error-log fields (`user_id`, `mess_id`) that the current policy omits.

---

## 4. P1 — live security and reliability

### P1-1. Anonymous users can read every mess name and guild score

```bash
GET /rest/v1/guild_leaderboard?select=id,name,guild_points
# 200 OK — two production messes returned with the public anon key
```

`guild_leaderboard` is `security_invoker = false` and Supabase grants views to `anon` by default. The public key is in the JS bundle by design, so **anyone** can enumerate every mess name, ID, points, emblem and banner — including the owner’s home name — without an account.

**Fix (SQL editor):**

```sql
revoke all on public.guild_leaderboard from anon;
grant select on public.guild_leaderboard to authenticated;
```

Better: return the leaderboard through a `SECURITY DEFINER` function that asserts `auth.uid() is not null`, so the view is not directly queryable at all.

### P1-2. `join_mess` bypasses join approval and the one-mess rule

`007_governance.sql` still defines `join_mess(p_code)` as executable by authenticated users. It inserts an active membership immediately, does not create or check a `join_requests` row, does not apply the five-per-hour limit, and does not refuse an account that already has an active mess. Verified live: the function responds “Not signed in” rather than “function not found”, so it is reachable.

This contradicts the landing page’s “Approval, not free entry” and lets anyone with a leaked 6-character code walk into a mess.

**Fix (SQL editor):**

```sql
revoke all on function public.join_mess(text) from public, anon, authenticated;
```

Then make the client call `request_join_mess` only (it already prefers it) and delete the pre-009 fallback once 009 is guaranteed. If a compatibility path is required, make `join_mess` raise “Use request_join_mess” instead of inserting.

### P1-3. Anonymous writes to `client_errors` (spam and log poisoning)

`007` creates:

```sql
create policy client_errors_insert on public.client_errors for insert
  to anon, authenticated with check (true);
```

With the public key, anyone can insert unlimited rows, choose any `mess_id` (so an attacker can pollute another mess’s admin error log), choose any `user_id`, and send arbitrarily large `message`/`stack` values. There is no rate limit or retention job.

**Fix:**

```sql
drop policy if exists client_errors_insert on public.client_errors;
create policy client_errors_insert on public.client_errors for insert
  to authenticated
  with check (
    user_id = auth.uid()
    and (mess_id is null or public.is_mess_member(mess_id))
  );
alter table public.client_errors
  add constraint client_errors_message_len check (char_length(message) <= 500),
  add constraint client_errors_stack_len check (char_length(stack) <= 4000);
```

Signed-out crashes can be dropped or sent through an Edge Function with a rate limit. Add a retention delete (for example 90 days).

### P1-4. Two Supabase clients race the same refresh token

`src/lib/telemetry.ts` creates its own client with:

```ts
auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
```

Both this client and the app client read the same `sb-…-auth-token` key. GoTrue rotates refresh tokens on use, so the second refresh can arrive with an already-used token — exactly the `400` seen in production on every load. In the worst case a user is silently signed out.

**Fix:** telemetry does not need a session. Use `persistSession: false`, `autoRefreshToken: false`, `detectSessionInUrl: false`; drop the `getUser()` call, or pass the user id from `AppContext`. The INSERT policy already allows an anonymous row once P1-3 is handled.

### P1-5. No security headers / CSP

Production sends only HSTS. Missing: `Content-Security-Policy`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, `X-Frame-Options`/`frame-ancestors`, `Cross-Origin-Opener-Policy`.

The app stores a Supabase session in `localStorage`, so XSS would be token theft. React escapes by default and there is no `dangerouslySetInnerHTML`, but a CSP is the second line of defence and Play reviewers increasingly expect basic hardening.

**Fix:** add `vercel.json` headers. Start in report-only with a nonce/hash policy, then enforce:

```
default-src 'self';
script-src 'self';
style-src 'self' 'unsafe-inline' https://fonts.googleapis.com;
font-src https://fonts.gstatic.com;
img-src 'self' data: blob: https://*.supabase.co;
connect-src 'self' https://*.supabase.co wss://*.supabase.co;
frame-ancestors 'none';
```

Self-host the two fonts to remove the Google Fonts origins (also better for privacy and latency).

### P1-6. Chess and Dice winners are client-written

`award_game_win` now requires `winner_user_id = auth.uid()`, but `game_rooms` still allows any mess member to `PATCH` `state_json`, `status` and `winner_user_id` for chess and dice. A member can set themselves as the winner and claim +25 guild points and +10 XP (once per room).

Impact is currently cosmetic (leaderboard/XP), but it undermines the guild ranking and will matter if points ever unlock anything. Ludo is already protected by the board guard trigger; Hand Cricket still reports its own innings.

**Fix:** extend the guard trigger to lock `winner_user_id`/`status` on all game types, and move chess/dice result adjudication into an RPC that replays the recorded moves.

### P1-7. Production can silently fall back to demo mode

`getBackend()` selects demo whenever `VITE_SUPABASE_URL` or the publishable key is missing. In a production deploy with a typo’d environment variable, the app would happily accept a month of meals into `localStorage` and never sync. There is no build-time assertion or visible “demo” warning on the auth screen (the current live build says “Supabase live”, which is correct).

**Fix:** in `import.meta.env.PROD`, require both variables and render a configuration error screen instead of the demo backend. Keep demo behind an explicit `?demo=1` flag for local review.

### P1-8. Public repo contains business documents

The repository is public and includes:

- `mess_mates_business_plan.md`
- `Mess_Mates_Business_Plan_and_Analytics.docx`
- the three Stage prompt files
- `PROJECT.md` with pricing, growth and audit notes

No secret is tracked (`.env.example` only; `client_secret_*.json` is ignored), but the pricing strategy, analytics plan and internal roadmap are publicly readable. Make the repo private or move the business documents to a private repository before promoting the GitHub link.

---

## 5. P2 — correctness, money and operations

### P2-1. A closed month can still change through a void

`void_bazar_expense` / `void_deposit` are allowed on a closed cycle. The audit trail keeps the amount, reason and actor, but the month’s rate and every member’s balance change. A manager can therefore rewrite a settled month without a vote. Decide the policy: restrict post-close voids to admin + notification, or record the void in a separate adjustment period.

### P2-2. Offline queue has no conflict or version check

Queued writes replay in order with no expected-row-version. Two phones editing the same day’s meals, or a manager approving a bazar row another manager already voided, will apply the last write silently. The optimistically patched cache can also diverge from the server until the next full reload. Add a `updated_at`/version precondition to queued mutations and surface conflicts.

### P2-3. Service-worker fallback returns HTML for failed scripts

```js
.catch(() => caches.match(request).then((cached) => cached || caches.match('./index.html')))
```

A missing JS/CSS chunk while offline resolves to `index.html`, producing a MIME-type error and a broken screen. The cache is also unbounded and the install shell does not include hashed assets.

**Fix:** only fall back to `index.html` for `request.mode === 'navigate'`; return a 504 for other failures; cap cache entries; precache the build manifest.

### P2-4. No rate limiting on chat, polls or games

`mess_messages` trims to the latest 100 rows, so a single member can push the entire history out in a minute. Poll and room creation are limited only by character length. Add per-user-per-minute limits in Postgres (or an Edge Function) and a client cooldown.

### P2-5. i18n is not actually complete

The typed dictionary guarantees EN/BN key parity, but many strings bypass it: transient toasts, ErrorBoundary, Monetization copy, game instructions, WhatsApp templates, some role labels and date-relative text. The legal pages are bilingual, but the PDF and support console still have English-only labels.

### P2-6. Caching and bundle weight

Hashed assets are served `Cache-Control: public, max-age=0, must-revalidate`, so every visit revalidates ~750 KB of JS. Set `public, max-age=31536000, immutable` for `/assets/*`. The marketing landing page also loads the React + Supabase vendor chunks (~750 KB) for a page that needs no data; pre-render it or split the auth/landing bundle. Measured load on a desktop connection was ~850 ms; no field data exists for a 3G phone.

### P2-7. No staging environment

Vercel preview deployments share the production Supabase project. A preview that writes data writes it to real books. Create a second Supabase project (or schema) for previews, and point `Vercel → Preview` at it.

### P2-8. “Deletion” leaves the auth identity

`delete_my_account()` anonymises `profiles`, but `auth.users` keeps the email and the account can still authenticate. Either delete the auth user with the service role, or state clearly that the sign-in identity is retained for legal/accounting reasons. Do not call it “delete account” if the account still exists.

### P2-9. Auth abuse controls

No CAPTCHA on magic-link sign-in; `mailer_autoconfirm` is `true` (fine for OTP, but sign-ups are open). Supabase rate limits help, but a Turnstile check on `signInWithOtp` is cheap insurance against email bombing and list pollution.

### P2-10. Accessibility gaps on the legal route

At 360 px the privacy page body renders at **12 px** (the repo’s own floor is 14 px) and its footer links are **18 px** tall (floor 44 px). This route is linked from sign-in and is what a Play reviewer opens first. Raise the type and targets, and add the page to the modal/keyboard check list.

### P2-11. PWA metadata gaps

The manifest has no `id`, `lang`, `dir`, `screenshots`, `display_override`, `launch_handler` or `shortcuts`. `orientation: "portrait"` is locked even on tablets. `robots.txt` is 404 and there is no sitemap or canonical URL; the marketing site is a hash-routed SPA, so search engines see one HTML page.

### P2-12. No database/RLS tests in CI

CI runs lint, typecheck, unit tests, audit and build. Nothing exercises RLS or the RPCs. The 17-check PGlite harness used for migration 012 was ad hoc and deleted. Add pgTAP (or a seeded Supabase test project) for join approval, role changes, closed-month writes, challenge rosters and the storage policies.

### P2-13. Terms are thin for a paid product

No governing law, liability limitation, refund/cancellation terms for Pro, termination process, UGC licence or indemnity. The Pro section still describes manual WhatsApp billing, which must change with the Play build.

---

## 6. P3 — polish and small wins

- Sign-in says **“One account, all your messes”**, but the backend refuses a second active mess. Change the copy or finish multi-mess support (§24.4 in `PROJECT.md` calls this a known guard).
- The service worker caches every same-origin GET without a size cap; add a quota policy.
- Challenge rooms poll `my_challenges()` every 2.5 s. Fine for two messes; move to Realtime before scale.
- `award_game_win` gives the caller XP even when the winner is another account; the mess gets no points in that case (documented).
- Hand Cricket still trusts the client’s innings; it needs a server ball ledger before points matter.
- No Sentry/alerting; crashes land in a table that nobody watches unless an admin opens Settings.
- `apple-touch-icon` is the 500 px wordmark logo and will look tiny on iOS.
- The landing page's “free forever / unlimited members” claims should be reconciled with any future Pro limits.

---

## 7. Google Play submission checklist

| Requirement | Status | Action |
|---|---|---|
| Android App Bundle (`.aab`) | ❌ | Build a TWA with Bubblewrap/PWABuilder |
| Application ID + signing key | ❌ | Choose permanent ID; generate upload keystore |
| `assetlinks.json` (SHA-256) | ❌ 404 | Host at `/.well-known/assetlinks.json` |
| 512×512 app icon | ❌ 500×500 | Export store icon (no wordmark) |
| 192/512 PNG + maskable icon | ❌ | Add safe-zone maskable icon |
| Privacy policy URL | ⚠️ hash route, thin | Publish static `/privacy`, expand content |
| Account deletion in app + web | ❌ | Re-enable flow, add `/delete-account` |
| Data safety form | ❌ | Declare identity, financial, messages, crash logs |
| UGC report/block/moderation | ❌ | Add report, block, admin queue, terms |
| App access for reviewers | ❌ | Provide a non-email test account + seeded mess |
| Play Billing for Pro | ❌ | Integrate, or remove purchase from Android |
| Content rating questionnaire | ❌ | Complete in Play Console |
| Ads declaration | ✅ no ads | Declare “no ads” (no AdMob SDK) |
| Target API level | ❌ | Use current Play-required level |
| 64-bit support | ➖ | Comes with the TWA build |
| Feature graphic + screenshots | ❌ | 1024×500 graphic, 2+ phone screenshots |
| Contact email + website | ⚠️ phone only | Add a support email and site URL |
| Financial features declaration | ⚠️ | Declare personal-finance/expense tracking; no money transmission |
| Push notification permission | ➖ | Web Push within TWA; request at point of use |

---

## 8. Fix order

### Before the next production push
1. `revoke` anon access to `guild_leaderboard` (P1-1).
2. Revoke `join_mess` and route joining through `request_join_mess` (P1-2).
3. Lock down `client_errors` inserts and add length checks (P1-3).
4. Fix the telemetry client’s auth options (P1-4).
5. Add security headers and immutable asset caching (P1-5, P2-6).
6. Correct `PROJECT.md`’s migration status (done in this change).

### Before inviting real messes
7. Production demo-mode guard (P1-7).
8. Closed-month void policy (P2-1).
9. Offline conflict handling (P2-2).
10. Service-worker fallback fix (P2-3).
11. Rate limits on chat/polls (P2-4).
12. Staging Supabase project (P2-7).

### Before Play submission
13. TWA + asset links + icons.
14. Account deletion (in-app + web).
15. UGC reporting/blocking/moderation.
16. Privacy policy + Data safety + reviewer account.
17. Play Billing decision for Pro.
18. Store listing assets and content rating.

---

## 9. What was verified and what was not

**Verified directly**
- Live HTML, headers, manifest, service worker, icons, `assetlinks` (404), `robots` (404).
- Live page rendering at 635 px and 360 px; no horizontal overflow; sign-in and privacy routes.
- Live JS bundle identity and missing feature strings.
- Anonymous REST probes: `guild_leaderboard` readable; `profiles`, `messes`, `push_subscriptions`, `signup_errors` protected.
- RPC existence for 010–012 and their authentication errors.
- Auth settings: Google + email enabled, anonymous sign-ins off, `mailer_autoconfirm: true`, phone off.
- Source review of telemetry, storage policies, join functions, `award_game_win`, service worker and legal pages.
- Repo visibility and tracked business documents.
- Local gates: `npm run typecheck`, `npm run lint`, `bun test` (123 pass), `npm run build`, `bun audit --audit-level=high` — all clean.

**Not verified**
- No Supabase session was available, so no signed-in end-to-end flow (create mess, join approval, settlement approval, guild vote, challenge) was exercised on production.
- No Play Console, Android SDK, signing key or AAB was available; Play conclusions are from the live app and policy requirements, not a submitted build.
- No Lighthouse/axe run, no real-device install, no field performance data, no push delivery (no VAPID keys).
- The live DB was probed read-only; no rows were written.
