# MessGuild — Google Play release runbook

**Status:** all app-side Play blockers are removed in this change. What remains is
account-level work that only the Play Console owner can do: build the Android
wrapper, upload it, and answer the store declarations.

**No trade licence or payment gateway is needed for this release.** A free app
with no in-app purchase and no link to an outside payment method does not need a
merchant/payout profile. Google still charges the one-time **US$25** developer
registration and verifies your identity (government ID; organizations also need
a D-U-N-S number). A merchant account and trade licence only become relevant when
you start selling something.

---

## 1. What changed for Play compliance

| Blocker | Fix in this change |
|---|---|
| Pro was sold over WhatsApp with a price | The price and the WhatsApp purchase link are gone. The sheet now says Pro is **free during launch** and only sends a non-transactional early-access request (`pro_requests`). No external payment link exists anywhere in the app. |
| Account deletion was removed / needed an admin | **Your account → Delete account** now leaves every mess (promoting a replacement admin when needed), anonymises the profile and signs out. A public `/delete-account` page covers people who cannot sign in. |
| UGC had no report/block/moderation | Every chat message has **Report** (message or author); the author can be **Blocked**; blocked messages disappear; mess admins get a **Reports** queue with Remove/Dismiss. |
| Reviewers could not sign in | The sign-in card has **Explore the demo — no account needed**, which opens a seeded mess with every screen. Use this in Play Console → App access. |
| Thin hash-only privacy policy | `/privacy` and `/terms` are full pages (controller, data types, processors, retention, deletion, children, liability), readable signed out, at 14 px with 44 px links. |
| 500×500 wordmark icon | `icon-512.png` (512×512, opaque), `icon-192.png` and `icon-maskable-512.png` generated from the bowl glyph. Manifest now uses PNG only. |
| No security headers / SPA deep links 404 | `public/_headers` and `public/_redirects` (Cloudflare Pages) add the native-path rewrites plus `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy` and `Permissions-Policy`; hashed assets are immutable. |
| Three live security holes from the audit | Migration `013_play_launch.sql` revokes anon access to `guild_leaderboard`, revokes `join_mess`, and restricts `client_errors` to the signed-in author. |

Terms acceptance is now required before a signed-in account can post
(`profiles.terms_accepted_at`, migration 013). The client falls back to
device-local acceptance if the SQL has not been applied yet, so a deploy cannot
lock existing users out.

---

## 2. Apply the migration first

Run `supabase/migrations/013_play_launch.sql` in the Supabase SQL editor before
deploying this build. It is idempotent.

Grant Pro to an early-access mess (SQL editor, service role — never the app):

```sql
update public.messes
   set is_pro_mess = true,
       pro_until = now() + interval '12 months'
 where id = '<mess uuid>';
```

Early requests are visible to the mess admin and in the SQL editor:

```sql
select * from public.pro_requests where status = 'new' order by created_at;
```

---

## 3. Set the public support email

The address is a build-time variable, not a hard-coded placeholder. Set it to an
inbox the team actually monitors before building:

```bash
VITE_SUPPORT_EMAIL=support@your-domain.example
```

`src/lib/support.ts` falls back to `support@messguild.app` when the variable is
missing. Update the Play Console listing and the privacy policy to the same
address; reviewers and users use it for privacy and deletion requests.

---

## 4. Build the Android app (TWA)

There is no Android SDK or signing key in this workspace, so the `.aab` is built
on your machine or in the cloud.

The addresses below assume the Cloudflare Pages project is called `messguild`. If it
has another name (or a custom domain later), use that address everywhere here; the
package, `assetlinks.json` and the Play listing must all name the same origin.

**Recommended: PWABuilder (no local SDK)**

1. Go to <https://www.pwabuilder.com>, enter `https://messguild.pages.dev`.
2. Package for Android:
   - Package ID: `com.nexabro.messguild` (permanent after the first upload)
   - App name: MessGuild
   - Signing: let PWABuilder generate the upload key, download and keep the
     `signing.keystore` + passwords offline.
   - Target API level **36** (required for new apps from 31 Aug 2026).
3. Download the `.aab` and upload it to Play Console.

**Alternative: Bubblewrap**

```bash
npm i -g @bubblewrap/cli
bubblewrap init --manifest https://messguild.pages.dev/manifest.webmanifest
bubblewrap build
```

Use the same package ID and keep the signing key safe.

### Digital Asset Links (removes the URL bar)

`https://messguild.pages.dev/.well-known/assetlinks.json` must list the
**Play App Signing** SHA-256, not the upload key. After the first upload, copy it
from Play Console → Release → Setup → App signing, then add
`public/.well-known/assetlinks.json`:

```json
[
  {
    "relation": ["delegate_permission/common.handle_all_urls"],
    "target": {
      "namespace": "android_app",
      "package_name": "com.nexabro.messguild",
      "sha256_cert_fingerprints": ["<PLAY_APP_SIGNING_SHA256>"]
    }
  }
]
```

Deploy again, confirm the URL returns 200 JSON, then test the installed build.
Keep the upload keystore: every future update must be signed with it.

---

## 5. Play Console declarations

### App access

> Tap **Explore the demo — no account needed** on the sign-in screen. A seeded
> mess opens with meals, bazar, chat, governance, moderation and games. No
> credentials required. To test a real account, use Google sign-in.

### Privacy policy

`https://messguild.pages.dev/privacy`

### Account deletion

- In-app: avatar → **Delete account**
- Web: `https://messguild.pages.dev/delete-account`

### Data safety (declare at minimum)

| Data | Collected | Purpose | Shared | Deletable |
|---|---|---|---|---|
| Email address | Yes | Account, sign-in | Supabase (processor) | Yes |
| Name, profile photo | Yes | Profile, mess identity | Supabase | Yes |
| Financial info (expenses, deposits, settlement amounts) | Yes | App functionality | Supabase | Mess records retained anonymised |
| Messages (chat, polls) | Yes | App functionality, moderation | Supabase | Yes, latest 100 per mess |
| Photos/files (payment screenshots) | Optional | Proof of payment | Supabase Storage | Yes |
| App activity / crash logs | Yes | Diagnostics | Supabase | Yes |
| Device or other IDs (push endpoint, user agent) | Yes, if notifications on | Notifications | Supabase | Yes |
| User IDs | Yes | Account, mess membership | Supabase | Yes |

- Encrypted in transit: **yes**
- Data sold: **no**
- Ads: **no**
- Independent security review: **no**
- Deletion request URL: as above

### Content rating questionnaire

- Category: utility / productivity (not a game)
- User-generated content: **yes** — chat, names, photos, polls
- Moderation: **yes** — report, block, admin removal, terms acceptance
- Violence/sex/drugs/gambling: **no**
- Shares location: **no**
- Digital purchases: **no** (Pro is free during launch)

### Other declarations

- **Ads:** no ads.
- **Target audience:** 13+; not designed for children.
- **Financial features:** the app records shared household expenses; it does not
  provide loans, banking, wallets or money transfer. Declare accordingly, not as
  a financial product.
- **Government app:** no.
- **News app:** no.
- **Data deletion:** yes, as above.

### Store listing assets

- App icon: `public/play-icon-512.png` (512×512, square, opaque — the shared-plate mark, 4 Dec 2026)
- Feature graphic: 1024×500 PNG (still to create)
- Phone screenshots: at least 2, 16:9 or 9:16, no device frames required
- Short description (80 chars): “Shared mess accounts: meals, bazar, dues and month-end settlement.”
- Full description: reuse the landing-page copy; do not mention a price or an
  outside payment method.

---

## 6. Testing requirement

A **personal** developer account created after 13 November 2023 must run a
**closed test with at least 12 testers opted in continuously for 14 days** before
it can apply for production access. Internal testing is optional and does not
count. Start the closed test as soon as the first `.aab` is accepted.

---

## 7. Submission order

1. Run migration 013 on the live Supabase project, then migration 014 (owner
   console, announcements, events). Seed `platform_admins` with the owner's
   profile id — see `PROJECT.md` §34.
2. Set `VITE_SUPPORT_EMAIL` to the monitored inbox and deploy the web build.
   Optionally deploy `send-push` with VAPID secrets so owner announcements can
   also send Web Push; in-app announcements work without it.
3. Verify `/privacy`, `/terms`, `/delete-account` and `/manifest.webmanifest` on
   the production URL.
4. Build and sign the `.aab`; upload to **internal testing**.
5. Copy the Play App Signing SHA-256 into `assetlinks.json`; deploy; verify it.
6. Create the closed test with 12 testers and wait 14 days.
7. Complete App content (access, privacy, deletion, data safety, content rating,
   ads, target audience, financial features).
8. Upload the store listing assets, apply for production access, roll out.

---

## 8. Deliberately not done here

- **No Android SDK on this machine**, so no signed `.aab` and no local emulator
  run. The wrapper step above is external.
- **No Play Billing integration.** It is not needed while nothing is sold. When
  paid Pro launches, add Play Billing in the Android build and grant the
  entitlement server-side; do not reintroduce a web or WhatsApp payment link.
- **Auth identity deletion is now part of `delete_my_account()`.** It removes
  sessions, refresh tokens and OAuth identities, scrubs the email and metadata,
  sets an infinite ban and anonymises the profile immediately. The profile row
  is deliberately kept as a tombstone so settled months and moderation records
  keep their amounts without the person's name. It does not delete the
  `auth.users` row itself; the identity can no longer sign in.
- **No screenshots or feature graphic** were produced; they are store artwork,
  not app code.
