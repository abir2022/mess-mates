# MessGuild — Project Handbook

> The single source of truth for engineers taking over this project: what it is, how it is built, how the pieces fit, how to run and deploy it, and what is still missing.
>
> Last audited: **29 November 2026** · App version **1.0.0** · Status: **live on Vercel + Supabase, moving the web host to Cloudflare Pages (§12), pre-revenue** · Production audit: [`AUDIT.md`](AUDIT.md)

---

## 1. What the product is

**MessGuild** is a mobile-first PWA for shared bachelor messes and hostels in Bangladesh. A mess is a group of people who pool money, buy groceries ("bazar"), cook and share monthly costs. MessGuild replaces the notebook + WhatsApp + calculator workflow with:

- **Meal accounting** — breakfast / lunch / dinner / guest meals per member, per day.
- **Bazar ledger** — grocery expenses with buyer, amount, items and manager approval.
- **Fixed utilities** — cook salary, electricity, gas, Wi-Fi, split per active member.
- **Deposits** — money each member pays into the mess, with payment method, transaction reference and optional receipt image.
- **Automatic settlement** — meal rate, per-member payable, deposits, carried dues/credit and final balances.
- **Social layer** — announcement/chat board, bazar duty roster with WhatsApp nudges, polls.
- **Gamification** — guild points, chess rooms, Hand Cricket, Mess Ludo, Mess Thief (চোর-পুলিশ) for 5–7 players, global guild leaderboard, avatar frames.
- **Monetization hooks** — free tier with ad slots and a demo "Pro mess" upgrade (billing provider not wired).
- **Bangla + English** UI, offline-tolerant writes, installable PWA, print/PDF/CSV/JSON exports.

Default currency is **৳ (BDT)**; ₹, $ and Rs are selectable per mess.

---

## 2. Quick start

```bash
# from the repository root (this folder)
bun install            # or: npm install
cp .env.example .env   # then fill the two values below (optional; see demo mode)

npm run dev            # Vite dev server on http://127.0.0.1:5273
npm run typecheck      # tsc --noEmit
bun test               # unit tests (bun:test runner)
npm run build          # typecheck + production build into dist/
npm run preview        # serve the production build
```

Node 18+ is required. Bun is only needed for the test runner; the app itself is built by Vite.

### Two runtime modes

| Mode | Trigger | Storage / auth |
|---|---|---|
| **Demo** | `VITE_SUPABASE_URL` **or** `VITE_SUPABASE_PUBLISHABLE_KEY` missing/blank | Everything in `localStorage`, seeded demo mess, one-click demo sign-in, no network |
| **Live** | Both variables present | Supabase Postgres + Auth + Storage, Google OAuth or email magic link |

Mode selection is a single branch in `src/lib/backend.ts → getBackend()`. There is no build-time flag; the web host's environment variables decide.

### Environment variables

| Name | Where | Purpose | Secret? |
|---|---|---|---|
| `VITE_SUPABASE_URL` | `.env` locally; Cloudflare Pages → Settings → Variables and secrets | Supabase project URL | No (public) |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | same | Supabase anon / publishable key | No (public by design; RLS enforces access) |
| `VITE_PUBLIC_ORIGIN` | same | The app's public address (`https://messguild.pages.dev`), used in invite texts, game and challenge links, printed footers and the `og:` tags in `index.html`. Unset: links use the address the page was opened from and `index.html` uses the default in `vite.config.ts` | No |

The names are `VITE_`-prefixed because Vite inlines them into the client bundle. **Never put the Supabase `service_role` key, the Google OAuth client secret, a PAT or a payment key in a `VITE_` variable.** `.env`, `.env.demo`, `.env.*` and `client_secret_*.json` are git-ignored; `git ls-files` contains only `.env.example`.

`.env.demo` is a local convenience file for switching to demo mode; it is ignored by git.

---

## 3. Tech stack

| Layer | Choice | Notes |
|---|---|---|
| UI | React 18 + TypeScript 5.6 | Function components, hooks, no state library |
| Build | Vite 5 | `@vitejs/plugin-react`, output `dist/` |
| Styling | Tailwind CSS 3.4 + custom design tokens | `tailwind.config.js`: `brand` (teal), `ink` (slate), `flame` (orange), card shadows, `bg-guild-hero` |
| Icons | `lucide-react` | |
| Routing | `react-router-dom` v6, **HashRouter** | URLs like `/#/meals`; no server rewrite rules needed |
| Backend | Supabase (`@supabase/supabase-js` 2.45) | Postgres, Row Level Security, Auth, Storage |
| PDF | `jspdf` (lazy-imported) | A4 landscape-free portrait layout, multi-page tables |
| Chess | `chess.js` 1.0 + `react-chessboard` 4.7.3 (MIT) | chess.js checks the rules; react-chessboard draws the board (drag, tap, promotion). 4.x because 5.x needs React 19. The bot is our own (`src/lib/games/chessBot.ts`) |
| Tests | `bun:test` | 5 files, 31 tests |
| Hosting | Cloudflare Pages (static; Vercel until cutover) | Auto-deploy from `main`; `public/_headers`, `public/_redirects`, `public/404.html` |
| Fonts | Google Fonts: Plus Jakarta Sans, Hind Siliguri | loaded in `index.html` |

No CSS framework beyond Tailwind, no component library, no i18n library, no global state library, no ORM, no server code.

---

## 4. Repository layout

```
MessGuild App/
├─ index.html                     App shell, fonts, PWA manifest link, theme colour
├─ PROJECT.md                     This handbook
├─ package.json / bun.lock        Scripts and pinned deps
├─ vite.config.ts                 Dev server 127.0.0.1:5273
├─ tailwind.config.js             Design tokens
├─ tsconfig.json                  Strict TS config
├─ public/
│  ├─ logo.png                    500×500 icon (also maskable)
│  ├─ manifest.webmanifest        PWA name, colours, standalone, portrait
│  └─ sw.js                       Service worker (app-shell cache, network-first)
├─ src/
│  ├─ main.tsx                    React root + HashRouter + SW registration on load
│  ├─ App.tsx                     Providers, auth/onboarding gate, lazy routes
│  ├─ index.css                   Tailwind layers, component classes, print rules
│  ├─ context/AppContext.tsx      Session, workspace, settlement, outbox sync state
│  ├─ components/
│  │  ├─ Layout.tsx               Desktop sidebar, mobile header, bottom nav, banners
│  │  ├─ ui.tsx                   Button, IconButton, Modal, Tabs, Avatar, ProgressBar,
│  │  │                           Stepper, CopyButton, EmptyState, Pill, SectionHeading
│  │  ├─ LanguageToggle.tsx       EN/বাংলা switch
│  │  ├─ ReminderCenter.tsx       In-app reminders + device notification + WhatsApp
│  │  ├─ Monetization.tsx         Ad/reward preview, Pro upgrade modal, BannerAdSlot
│  │  ├─ ChessGame.tsx            Hot-seat chess with Supabase-synced room state
│  │  ├─ MessThief.tsx            Mess Thief (চোর-পুলিশ), 5–7 players, one phone each
│  │  ├─ game/WinBurst.tsx        Confetti + trophy banner for the winner's own phone
│  │  └─ ErrorBoundary.tsx        Recoverable crash screen
│  ├─ pages/
│  │  ├─ Auth.tsx                 Splash, sign-in, create/join mess onboarding
│  │  ├─ Dashboard.tsx            Month overview, personal balance, member table
│  │  ├─ MealsBazar.tsx           Meals / Bazar / Utilities / Deposits tabs
│  │  ├─ Arena.tsx                Polls / Games / Guild tabs
│  │  ├─ Hub.tsx                  Board / Roster / Settings tabs
│  │  └─ Settlement.tsx           Printable month-end statement + PDF
│  └─ lib/
│     ├─ types.ts                 Domain types (Profile, Mess, Workspace, …)
│     ├─ backend.ts               Backend interface, demo/live selection, offline wrapper
│     ├─ supabaseBackend.ts       Live implementation (queries, RPCs, storage)
│     ├─ demo.ts                  localStorage implementation with seeded month
│     ├─ calc.ts                  Settlement engine + meal lock rule
│     ├─ outbox.ts                Offline write queue + workspace cache
│     ├─ reminders.ts             Pure reminder derivation
│     ├─ export.ts                JSON backup + settlement CSV
│     ├─ pdf.ts                   jsPDF settlement statement
│     ├─ format.ts                Money, dates, month labels, initials
│     ├─ i18n.ts                  EN/BN dictionaries, `t()`, `useI18n`
│     └─ pwa.ts                   SW registration + update-ready event
├─ supabase/migrations/           001 → 004, run in order in the SQL editor
└─ tests/                         calc, outbox, export, i18n, reminders
```

---

## 5. Architecture and data flow

```
                 ┌───────────────────────────────┐
                 │  React pages / components     │
                 │  (read via useApp())          │
                 └───────────────┬───────────────┘
                                 │ useApp()
                 ┌───────────────▼───────────────┐
                 │ AppContext                    │
                 │  user, ws, cycle, settlement  │
                 │  run(action) = action+refresh │
                 └───────────────┬───────────────┘
                                 │ Backend interface
              ┌──────────────────▼───────────────────┐
              │ getBackend()                         │
              │  demo → localStorage                 │
              │  live → createOfflineBackend(        │
              │            createSupabaseBackend())  │
              └───────────────┬──────────────────────┘
                              │
        ┌─────────────────────┴──────────────────────┐
        │ Supabase Postgres + RLS + Storage          │
        │ tables, RPCs, views, triggers              │
        └────────────────────────────────────────────┘
```

Key rules:

1. **Pages never call Supabase directly.** They call `backend.*` through `useApp()`.
2. **Every mutation goes through `run(...)`**, which sets `busy`, awaits the write, reloads the whole workspace, and shows a toast/error. There are no optimistic updates except the offline outbox.
3. **`loadWorkspace()` returns one `Workspace` object** containing profile, mess, members, cycles, meals, bazar, utilities, deposits, duty, polls, votes, messages, games and leaderboard. Pages derive everything from it.
4. **Settlement is computed on the client** (`computeSettlement`) from the workspace snapshot. The SQL view `cycle_member_summary` mirrors the formulas for reporting but the UI does not read it.
5. **The live backend maps Postgres JSON column names to client fields** (`options_json → options`, `shopping_list_json → shopping_list`, `state_json → state`). Keep this mapping when adding JSON columns.

### AppContext surface

| Field | Meaning |
|---|---|
| `backend` | The selected `Backend` implementation |
| `user` | Signed-in `Profile` or `null` |
| `ws` | `Workspace` or `null` (null + user ⇒ onboarding) |
| `cycle` / `cycleId` | Selected month; defaults to the open cycle |
| `settlement` | `computeSettlement(ws, cycle.id)` |
| `ready` | Initial session/workspace load finished |
| `busy` | A mutation or sync is in flight |
| `online`, `pending` | Connectivity and queued-write count |
| `error`, `notice` | Transient toast strings (English, auto-dismiss) |
| `run`, `refresh`, `syncNow` | Mutation helper, reload, flush outbox |
| `signIn*`, `signOut`, `createMess`, `joinMess` | Auth/onboarding actions |

---

## 6. Data model (Supabase)

All tables live in `public`. RLS is enabled on every table. IDs are UUIDs except demo fixtures.

### Core tables

| Table | Key columns | Relationships |
|---|---|---|
| `profiles` | `id` (= `auth.users.id`), `full_name`, `email`, `avatar_url`, `is_pro`, `xp_points`, `avatar_frame`, `frame_unlocked_until` | 1–1 with auth user; created by trigger `handle_new_user` and repaired client-side by `ensureProfile()` |
| `messes` | `id`, `name`, `invite_code` (6 chars, unique), `currency_symbol`, `guild_banner`, `guild_emblem`, `guild_points`, `is_pro_mess`, `meal_lock_hour`, `created_by` | the tenant/root aggregate |
| `mess_members` | `id`, `mess_id`, `user_id`, `role` (`admin`/`manager`/`member`), `status` (`active`/`left`), `joined_at`, unique (`mess_id`,`user_id`) | membership + role; soft leave preserves history |
| `monthly_cycles` | `id`, `mess_id`, `month_label` (`YYYY-MM`), `status` (`open`/`closed`), unique (`mess_id`,`month_label`) | accounting period |
| `daily_meals` | `cycle_id`, `user_id`, `date`, `breakfast`, `lunch`, `dinner`, `guest_meals`, unique (`cycle_id`,`user_id`,`date`) | decimals in 0.5 steps; all meals stored even 0 |
| `bazar_expenses` | `cycle_id`, `buyer_id`, `amount`, `items_summary`, `expense_date`, `status` (`pending`/`approved`) | only approved rows count in the rate |
| `fixed_utilities` | `cycle_id`, `title`, `total_amount`, `split_type` (`equal`/`custom`) | always split equally by active member count today |
| `member_deposits` | `cycle_id`, `user_id`, `amount`, `paid_date`, `note`, `method` (`cash`/`bkash`/`nagad`/`bank`/`other`), `reference`, `proof_path` | proof stored in private bucket |
| `bazar_schedule` | `mess_id`, `assigned_user_id`, `scheduled_date`, `market_route_notes`, `shopping_list_json`, `status` (`upcoming`/`completed`/`missed`) | bazar duty roster |
| `polls` | `mess_id`, `question`, `options_json`, `closes_at`, `created_by` | options are a JSON array of strings |
| `poll_votes` | `poll_id`, `user_id`, `option_index`, unique (`poll_id`,`user_id`) | one vote per member, updatable |
| `mess_messages` | `mess_id`, `user_id`, `content` (≤800 chars), `is_announcement` | trigger trims to latest 100 per mess |
| `game_rooms` | `mess_id`, `game_type` (`chess`/`dice`/`challenge`/`hand_cricket`/`ludo`/`thief`; `dice` stays for old rows), `code`, `state_json`, `status`, `winner_user_id`, `points_awarded` | chess = `{fen, history, lastMove, players?: {w, b}}`; thief = `{players, names, alive, phase, round, acted, log, winner, roles (only when finished), host, phaseStartedAt, paid}`; hand cricket = `{seats, innings, turn, target, phase, last, winner}`; ludo = `{seats, tokens, turn, dice, seq, rolls, phase, winnerSeat, winnerTeam}` |
| `signup_errors` | `user_id`, `email`, `sqlstate`, `message` | diagnostics only; service-role readable, no policies |
| Storage `deposit-proofs` | path `<mess_id>/<uuid>.<ext>` | private bucket, 5 MB, png/jpeg/webp/pdf |

### Views

- `guild_leaderboard` — `security_invoker = false`, exposes `id, name, guild_points, guild_emblem, guild_banner` to any authenticated user, used for the global Arena ranking (no invite codes).
- `cycle_member_summary` — `security_invoker = true`, SQL mirror of the settlement formulas. Not consumed by the app currently; useful for SQL/BI.

### RPCs (SECURITY DEFINER)

| Function | Caller | Purpose |
|---|---|---|
| `create_mess(p_name, p_currency)` | authenticated | Creates mess, admin membership, first cycle, unique invite code |
| `join_mess(p_code)` | authenticated | Joins by code; re-activates a left membership |
| `award_game_win(p_room)` | member | +25 guild points to the mess, +10 XP to caller, exactly once (`points_awarded`) |
| `set_member_role(p_member, p_role)` | admin only | Role change; protects the last admin |
| `remove_mess_member(p_member)` | admin/manager | Soft-removes; managers can't remove admins; last admin protected |
| `leave_mess()` | authenticated | Soft-leaves own membership; sole admin must hand over first |
| `handle_new_user()` | trigger | Profile bootstrap that never blocks sign-up (003) |
| `enforce_meal_lock()` | trigger | Closed cycle blocks all meal writes; members locked out of past days and after `meal_lock_hour` |
| `enforce_open_cycle()` | trigger | Closed cycle blocks bazar/utility/deposit writes |
| `trim_mess_messages()` | trigger | Keeps the newest 100 messages per mess |
| `is_mess_member`, `can_manage_mess`, `mess_of_cycle`, `can_manage_cycle`, `role_in_mess`, `cycle_status_of` | internal | RLS helpers (avoid recursive policies) |

### Role matrix

| Action | Member | Manager | Admin |
|---|---|---|---|
| View mess data | ✅ | ✅ | ✅ |
| Edit own meals (today, before lock) | ✅ | ✅ | ✅ |
| Edit any meal / past day | ❌ | ✅ | ✅ |
| Add bazar (auto-approved?) | pending | approved | approved |
| Approve/delete any bazar | own only (delete) | ✅ | ✅ |
| Add/delete utilities | ❌ | ✅ | ✅ |
| Add deposit (self) | ✅ | ✅ | ✅ |
| Add deposit for others | ❌ | ✅ | ✅ |
| Bazar duty create/delete | ❌ | ✅ | ✅ |
| Complete own duty | ✅ | ✅ | ✅ |
| Polls create/delete | create; delete own | ✅ | ✅ |
| Post announcements | ❌ | ✅ | ✅ |
| Mess settings, cycles, close month | ❌ | ✅ | ✅ |
| Roles / remove members | ❌ | remove non-admins | ✅ |
| Leave mess | ✅ | ✅ | ✅ (if another admin) |
| Guild banner/emblem | any member | any member | any member |

> The client hides what a role cannot do, but **RLS/RPCs are the enforcement layer**; never rely on the UI for authorization.

---

## 7. The financial engine (single source of truth)

Implemented twice, intentionally: `src/lib/calc.ts` (UI/tests) and `cycle_member_summary` (SQL reporting). Keep them in sync.

For a cycle:

```
totalMeals   = Σ (breakfast + lunch + dinner + guest_meals) for all logs in the cycle
totalBazar   = Σ amount of bazar rows with status = 'approved'      (pending excluded)
totalUtilities = Σ total_amount of fixed utilities
roster         = cycleRoster(cycle): members with a meal, deposit, approved bazar or
                 approved settlement in this cycle, plus active members who joined
                 (Dhaka calendar) on or before this cycle's month
mealRate     = totalMeals > 0 ? round(totalBazar / totalMeals, 2) : 0
utilityShare = round(totalUtilities / roster, 2)

memberMeals  = Σ that member's four meal fields
mealCost     = round(memberMeals × mealRate, 2)
payable      = round(mealCost + utilityShare, 2)
deposits     = Σ that member's deposits in this cycle
carried      = net balance from every cycle with an earlier month_label
balance      = round(deposits + carried − payable, 2)
```

- `balance < 0` ⇒ member owes the mess (shows red).
- `balance > 0` ⇒ member is refundable / in credit.
- `refundable` = Σ positive balances, `due` = Σ |negative balances|.
- Carry-forward is recursive over earlier months (`carriedBalances`), so unpaid dues compound; `carryForward: false` is used internally to compute each month in isolation.
- Bazar paid by a member is **not** added to their balance directly; it funds the pool through the meal rate, and the dashboard shows `bazarPaid` separately.
- All money is rounded to 2 decimals with `round2`; meal quantities are rounded to 0.5 in the client and stored as `numeric(6,2)`.
- A member who leaves stays in the roster of every month they have activity in, including the month they left, so they keep their meal cost and utility share there. A member who joins later never enters an earlier month's roster.

### Meal lock

- Closed cycle ⇒ nothing can be written to meals/bazar/utilities/deposits (DB trigger).
- Open cycle, role `member`, date before today ⇒ locked.
- Open cycle, role `member`, today at/after `meal_lock_hour` (default 22:00 Asia/Dhaka) ⇒ locked.
- Admins/managers bypass date/hour locks (but not the closed-cycle lock).
- The client shows the same rule early via `isMealLocked`, but Postgres is authoritative.

---

## 8. Features and how they interact

### 8.1 Auth and onboarding (`pages/Auth.tsx`)

```
Splash (AppContext.ready=false)
   │
   ├─ no user ──► AuthScreen
   │                ├─ Live: Google OAuth OR email magic link
   │                └─ Demo: "Enter demo mess"
   │
   ├─ user + no workspace ──► OnboardingScreen
   │                           ├─ Create mess (name + currency) → RPC create_mess
   │                           └─ Join mess (6-char code)        → RPC join_mess
   │
   └─ user + workspace ──► AppLayout + routes
```

- Google OAuth redirects back to `window.location.origin + window.location.pathname`; because of HashRouter the path is `/`, so `https://messguild.pages.dev/` (Vercel: `https://mess-mates.vercel.app/` until cutover).
- Email uses `signInWithOtp` (magic link), same redirect.
- `supabaseBackend.currentUser()` calls `auth.initialize()` first so a failed OAuth redirect surfaces a real error instead of silently returning to login.
- Profile creation is belt-and-braces: DB trigger + `ensureProfile()` client fallback with three insert attempts (full row, id+name, id only).

### 8.2 Dashboard (`/`)

Reads the selected cycle's settlement and shows:

- meal rate, total meals, approved bazar, pending bazar, deposits-vs-bazar progress
- personal net balance, deposits, meal cost, utility share, carried balance, total payable
- member breakdown table (meals, bazar paid, deposits, payable, balance)
- manager-only WhatsApp "Send" reminder per member with a negative balance
- bazar duty card for today/tomorrow with WhatsApp nudge
- two latest announcements
- `ReminderCenter`, guild rank link, ad slot / Pro badge
- cycle selector; free tier locks archives older than the two most recent cycles (UI gate → opens Pro modal)

### 8.3 Meals & Bazar (`/meals`)

Four tabs share the selected cycle:

1. **Meals** — date picker (±1 day, Today), per-active-member steppers for breakfast (0.5 step, max 3), lunch/dinner (max 4), guests (max 10). Saves each change immediately. Shows day total and its money value. Lock banner when the day/cycle is locked.
2. **Bazar** — expense form (amount, item summary, date). Members submit `pending`; managers get `approved` directly. List with status pills, manager approve button, delete (manager or the buyer). Approved/pending totals.
3. **Utilities** — managers add title + amount (always equal split); everyone sees total and per-member share; managers delete.
4. **Deposits** — managers can record for any member; members only for themselves. Fields: amount, date, method (cash/bKash/Nagad/bank/other), transaction reference, optional receipt (≤2 MB client-side; bucket allows 5 MB), note. Receipts open through a 1-hour signed URL. Closed cycle disables the form.

**Interaction with settlement:** meals drive `mealRate`, bazar approval drives `totalBazar`, utilities drive `utilityShare`, and deposits drive each balance. Pending bazar is visible but excluded.

### 8.4 Hub (`/hub`)

1. **Board** — group chat + announcements. Any member posts; managers/admins can pin a message as an announcement. Newest 100 kept by DB trigger. Enter sends, Shift+Enter newline.
2. **Roster** — bazar duty cards (assignee, date, route notes, shopping list), WhatsApp nudge, mark completed/missed (manager or assignee), delete (manager), plus history.
3. **Settings**
   - mess profile: name, currency, meal lock hour (managers)
   - invite code with copy
   - own display name
   - member list: admin can change roles and remove members; manager sees read-only roles here
   - cycles: view/close any cycle, start a new month (closes older ones)
   - Pro card (demo upgrade)
   - **Data & privacy**: download full workspace JSON, download settlement CSV for the selected cycle, leave mess, account-deletion support note
   - account: sign out; in demo mode, reset demo data

### 8.5 Arena (`/arena`)

1. **Polls** — create (question, 2–4 options, closes in 1/2/3/7 days). Vote once, change vote allowed until close. Results bars appear after you vote or when closed. Delete own poll; managers can delete any.
2. **Games**
   - **Fair play (016)** — guild points are paid only when at least two different members played the game, and at most 5 paid wins per mess per Dhaka day (`game_pay_mess`, ledger `game_payouts`). Practice against bots is free and pays nothing. The lobby shows the rule and the wins left (`game_wins_left`).
   - **Chess** — the host picks two players (`state.players = {w, b}`); each phone can only move its own side, Black sees the board from its side, and anyone else watches. Every move writes `{players, fen, history, lastMove}` (the database refuses a write that changes `players`). A checkmate calls `award_game_win`, which checks the mate on the recorded board and that the caller owns the winning colour. A board with no players is a practice board.
   - **Hand Cricket** — 18 balls an innings, same number is out, second side chases. With 016 a new match runs on the server (`cricket_create`, `cricket_pick`): each player picks on their own phone, the picks stay in `game_secrets` until both are in, and nobody can write the match directly. An empty seat is a bot that picks on the server. Older one-phone matches keep the local mode and `game_finish`.
   - **Mess Thief (চোর-পুলিশ)** — 5–7 members, each on their own phone. The server deals one Thief (two at seven), one Police and Mates (মেসমেট), and keeps roles in `thief_roles`. Night: everyone picks someone (so nobody can tell who acted); the Thief's pick goes to bed hungry, the Police learns whether their pick is a thief. Day: everyone votes, the single top vote is out, a tie spares all. Mates win when every thief is out; thieves win when they match everyone else. `thief_me` tells a player only their own role, partner and checks; `thief_act` records a pick and settles the phase when all have picked; the host may `thief_advance` after 90 s. The winning side gets +10 XP each and the mess +25 (within the daily cap). Rules live in `src/lib/games/thief.ts` (mirrored by the demo and `tests/thief.test.ts`).
   - **Dice Duel** was removed (4 Dec 2026): it was a one-phone game anyone could "win".
       - **Mess Ludo** — four seats in two teams (0 & 2 against 1 & 3), `duo` mode gives two mates two partner seats each, `squad` mode one seat each. The die is **rolled by the database** (`game_roll`) into an append-only ledger, and every move goes through `game_move` / `game_pass`, which check the turn, the die, the capture and the win on a locked row. A guard trigger refuses a browser write to a Ludo room's board, so the client only ever sends a token id. Empty seats are bots. The room's opener plays them; any seated phone takes over if a bot turn sits for 6 s (§39).
   - **Chess vs bot** (§39) — a local practice game against the computer, Easy / Medium / Hard, saved on the device. No points.
   - **Lobbies and invites (018, §41)** — every new game starts as a lobby: open to the mess or invite-only, mates invited in the app, a six-character code and a share link (`#/arena?join=CODE`). The host starts it; Ludo and cricket can also start against bots at once.
   - **Board list (017, §40)** — Your games (boards you sit at, with Leave), Other games in the mess (collapsed; Watch, or Close for the opener or a manager) and Recent results (last week, five at most). Quiet boards close by themselves.
   - **Challenge room** — rewarded-ad gate, then a chess room with a custom title.
3. **Guild** — guild banner/emblem pickers (any member can change the mess guild identity), avatar frame picker (premium frames gated by Pro or a rewarded ad), global leaderboard from `guild_leaderboard`, own rank.

### 8.6 Settlement (`/settlement`)

Printable statement with header, five summary tiles, full per-member table (B/F/L/D/guest/meals/meal cost/utility/payable/deposits/carried/balance), totals, dues vs refundable cards, formula explanation and signature lines.

- **Print** uses `window.print()` and dedicated `@page` A4 CSS (10 mm margins, hidden nav/buttons, unclipped table, repeated header, page-break-safe rows).
- **Branded PDF** uses lazy-loaded jsPDF; free users must "watch" a 5-second rewarded-ad preview first. Non-Latin currency symbols print as `BDT`.

### 8.7 Reminders (`components/ReminderCenter.tsx` + `lib/reminders.ts`)

Pure rules over the current workspace/cycle/user:

| Kind | Condition | Link |
|---|---|---|
| `dues` | my balance < −0.5 | `/meals` |
| `duty` | my upcoming duty today/tomorrow | `/hub` |
| `meals` | open cycle, no meal logged today | `/meals` |
| `poll` | unvoted poll closing today/tomorrow | `/arena` |
| `approvals` | manager/admin + pending bazar this cycle | `/meals` |

Managers also get "Remind all" which composes a WhatsApp message listing every defaulter and the meal rate. Device notifications are requested manually and fire **at most once per day** while the app is open (`mm_reminders_notified_v1`). There is no push server.

### 8.8 Exports

| Format | Code | Contents |
|---|---|---|
| JSON backup | `lib/export.ts → downloadWorkspace` | Entire workspace, `app: "messguild"`, `schema: 1`, `exportedAt` |
| CSV | `lib/export.ts → downloadSettlementCsv` | Selected cycle settlement, UTF-8 BOM for Excel/Bangla, RFC 4180 quoting |
| PDF | `lib/pdf.ts` | A4 settlement statement, multi-page, BDT fallback |
| Print | `Settlement.tsx` + print CSS | Browser print dialog |

### 8.9 PWA, offline and updates

- `public/manifest.webmanifest`: standalone, portrait, theme `#0d6963`, 500×500 icons.
- `public/sw.js` (`messguild-v2`): caches the shell on install, `skipWaiting` + `clients.claim`, network-first for same-origin GETs, caches only real same-origin 200s, skips `/auth/` and `/rest/`, offline fallback to cached request then `index.html`. It does **not** cache Supabase API responses.
- `lib/pwa.ts`: registers only in production builds; detects a waiting/installed worker and emits `mm-pwa-update`; checks for updates when the tab becomes visible and hourly. `Layout` shows a "New version ready — Reload / Later" banner.
- **Offline writes** (`lib/outbox.ts` + `createOfflineBackend`): when offline or a network error occurs, replayable writes are queued in `localStorage` (`mm_outbox_v1`, max 250), optimistically applied to the cached workspace (`mm_workspace_cache_v1`), and replayed in order on `online`/manual sync. Max 3 attempts for non-network failures; a still-offline failure does not consume an attempt. Queued operations: meals, bazar add/status/delete, utilities add/delete, deposits add/delete, duty add/update/delete, polls create/delete/vote, messages, profile patch, mess patch. **Not queued:** auth, create/join mess, role changes, member removal, cycles, games, storage uploads.
- Offline banner in `Layout` shows connection state and queue length, with a Sync now button.

### 8.10 Internationalisation

- `src/lib/i18n.ts` holds a single typed English object (`as const`) → `MessageKey`, and `bn: Record<MessageKey, string>`. A missing Bangla key is a TypeScript error.
- `useI18n()` returns `{ lang, setLang, toggle, t }`; language persists in `mm_lang_v1`; `<html lang>` and the Hind Siliguri font class are updated.
- Dates use `toLocaleDateString('en-US')` helpers in `format.ts`, so month names stay English in both languages.
- Known untranslated UI: PDF body/labels, transient `run(...)` success/error toasts and offline-sync messages, Monetization modals/banner, ChessGame instructions, ErrorBoundary, WhatsApp message templates, `relativeDay` ("Today"/"Tomorrow"), `roleLabel` enum values in a few pills.

---

## 9. Security model

- **RLS on every table.** Membership is checked through `SECURITY DEFINER` helpers to avoid recursive policies.
- Members can only see their own mess; `profiles_select` also allows co-members.
- Money writes are further constrained by cycle status and meal-lock triggers, so a modified client cannot rewrite a closed month.
- Private storage bucket `deposit-proofs`, path-scoped by `mess_id`, owner-checked insert, member-checked read, owner/manager delete, 1-hour signed URLs.
- Role changes and removals use RPCs with explicit checks, not table writes, because the 001 `members_update` policy was too broad.
- The Supabase anon/publishable key is public by design; **all** protection must be RLS, not key secrecy.
- `guild_leaderboard` deliberately exposes all mess names/points to authenticated users. If that becomes a privacy concern, restrict the view.
- Members are soft-removed (`status='left'`); their history stays, and they can rejoin with the invite code. Removal is **not** a ban. A real ban list would need a new column/table and a `join_mess` check.
- No CSRF concern (token-based Supabase client), no server routes, no cookies set by this app.
- Secrets hygiene: `.env*`, `.vercel`, `client_secret_*.json` are ignored. Audit of git history found only `.env.example` (placeholders). If a real PAT or OAuth secret was ever pasted into a chat/issue, rotate it.

---

## 10. Supabase setup (fresh environment)

You need a Supabase account and project. The existing project ref is `eyzjjtyujyexxxuudlmz`.

1. **Create the project** (region close to Bangladesh, e.g. Singapore/Mumbai).
2. **Run migrations** in the SQL Editor, in order. Every file is idempotent:
   1. `supabase/migrations/001_mess_mates.sql` — tables, helpers, RLS, views, RPCs, triggers.
   2. `supabase/migrations/002_hardening.sql` — deposit payment columns, cycle/meal lock triggers, `deposit-proofs` bucket + policies.
   3. `supabase/migrations/003_fix_signup.sql` — signup error log, profile schema repair, non-blocking profile trigger.
   4. `supabase/migrations/004_roles_and_members.sql` — `set_member_role`, `remove_mess_member`, `leave_mess`.
   5. `supabase/migrations/005_realtime.sql` — realtime publication for the workspace tables.
   6. `supabase/migrations/006_pro_entitlement.sql` — Pro flag locked to the server-side grants.
   7. `supabase/migrations/007_governance.sql` — leave requests, removal votes, manager elections.
   8. `supabase/migrations/008_ledger.sql` — per-mess identity, history after leaving, late settlements.
   9. `supabase/migrations/009_trust_and_adoption.sql` — join approval, bazar receipts, voidable utilities, Pro expiry, push subscriptions and Dhaka date defaults.
   10. `supabase/migrations/010_scale_and_support.sql` — hot-path indexes, `cycle_totals`, platform admins, the support console RPCs and `push_deliveries`.
   11. `supabase/migrations/011_games.sql` — widens `game_type` for Hand Cricket and Ludo, adds server-rolled dice (`game_roll`), server-validated moves (`game_move`, `game_pass`) with a Ludo board guard trigger, the atomic `game_finish` that reads its winner from the recorded board, and hardens `award_game_win` so a room with no winner pays nobody.
   12. `supabase/migrations/012_guild_looks_and_challenges.sql` — member-voted guild appearance (`guild_look_open`, `guild_look_vote`, `guild_look_apply`) and mess-vs-mess Ludo challenges (`create_mess_challenge`, `accept_mess_challenge`, `decline_mess_challenge`, `my_challenges`) with strict same-mess roster checks and cross-mess `game_room_player` access.
   13. `supabase/migrations/013_play_launch.sql` — Play launch: closes the anon leaderboard read, the `join_mess` bypass and anonymous `client_errors` writes; adds terms acceptance, free Pro early-access requests (`pro_requests`), content reports and the admin moderation queue, user blocks, and self-service account deletion that leaves every mess and revokes the sign-in identity (sessions, refresh tokens, OAuth identities, email scrub and ban) while keeping an anonymous profile tombstone for settled records.
   14. `supabase/migrations/014_platform_admin.sql` — owner console: platform announcements, events, moderation and Pro grants.
   15. `supabase/migrations/015_ledger_integrity.sql` — closes direct-write holes and repairs 006's `protect_pro_flag()` (which failed on profile and mess updates): deposits are manager-only (members use `request_deposit`), a buyer cannot approve their own bazar, members cannot re-key a meal/bazar row to another member, month or day, messes can only be created through `create_mess`, `guild_points`/Pro/`xp_points`/`email` are not client-writable, push subscriptions must belong to a mess the user is in, and the platform owner is re-seeded from the **verified `auth.users` email** (removing any owner row seeded from a forged `profiles.email`). Run it right after 014; it needs no client change.
   16. `supabase/migrations/016_fair_play_and_mess_thief.sql` — fair play and Mess Thief: `game_type` gains `thief`; `game_payouts` + `game_pay_mess` (two humans, five paid wins per mess per Dhaka day, +25 guild points) and `game_wins_left()`; `award_game_win` re-checks a chess mate on the board and the caller's colour; `game_finish` pays Ludo only with two humans; the `game_rooms_fair_guard` trigger locks chess seats and turn order and makes server-run rooms read-only to clients; two-phone Hand Cricket (`cricket_create`, `cricket_pick`, hidden `game_secrets`); Mess Thief (`thief_create`, `thief_me`, `thief_act`, `thief_advance`, secret `thief_roles` / `thief_actions`). Idempotent; verified on PGlite. The client detects a missing RPC and falls back (one-phone cricket; Mess Thief shows "needs migration 016").
   17. `supabase/migrations/017_game_room_cleanup.sql` — leftover boards: `game_rooms.closed_reason` ('expired', 'abandoned', 'resigned', 'left', 'closed'); `game_started()` and `game_closed_state()` helpers; `game_tidy()` closes the caller's mess boards that never started for 2 h, or had no move for 24 h (72 h chess, 6 h Mess Thief), and finishes their mess-vs-mess challenge; `game_leave(room)` turns a Ludo leaver's seats into bots (the last human closes the board), resigns a started chess or cricket game to the other player, lets only the host end Mess Thief, and lets the opener or a manager close a board they are not playing on. Nothing pays points. Idempotent; verified on PGlite (23 checks). The app calls `game_tidy` when the Games tab opens; before 017 it hides quiet boards instead, and Leave says the update is needed.
   18. `supabase/migrations/018_game_lobbies.sql` — lobbies and invites: `game_lobbies` (game, Ludo duo/squad, visibility 'mess' or 'invite', host, seated `players`, max/min seats, six-character code, 30-minute `expires_at`, `room_id` once started) and `game_invites` (from/to, pending/accepted/declined/expired). Both are read-only to clients (select via `is_mess_member` / own invites) and published for Realtime. `lobby_create`, `lobby_join` (by id or code; the code counts as an invitation), `lobby_invite`, `lobby_decline`, `lobby_leave` (host leaving cancels) and `lobby_start` (host only; inserts Ludo/chess rooms, calls `cricket_create`/`thief_create` from 016; empty Ludo/cricket seats are bots, chess needs 2, Mess Thief 5). One open lobby per host per game. Idempotent; verified on PGlite (26 checks). Before 018 the workspace query fails quietly (`lobbies: null`) and the Arena opens boards directly as before.
   19. `supabase/migrations/019_challenge_codes.sql` — mess-vs-mess challenge codes: `mess_challenges.opponent_mess_id` becomes nullable, new `expires_at` (24 h), status adds 'expired' and 'cancelled', and the table joins the Realtime publication. `challenge_open(mess, team)` returns a single-use six-character code (no 0/O or 1/I; at most three waiting per mess); `challenge_peek(code)` shows who sent it; `challenge_accept_code(code, mess, team)` refuses the challenger's own mess, used, cancelled and expired codes, sets the rival and hands over to the 012 `accept_mess_challenge`, which checks both rosters and opens the 2v2 board; `challenge_cancel` is for the opener or a manager. A trigger stops an old targeted challenge being accepted after 24 h; `my_challenges()` now returns `expires_at`, shows expiry, and hides cancelled rows and codes that ran out over a day ago. Idempotent; verified on PGlite with the 012 challenge section (24 checks). Before 019 the app falls back to typing the rival's invite code.
   20. `supabase/migrations/020_challenge_grants.sql` — closes the 019 functions to signed-out (`anon`) callers, as 017 and 018 already do; `challenge_json` becomes internal only. 019 revoked from `public` only, and Supabase grants new functions to `anon` directly. Each function already refused without a signed-in user, so this is tightening, not a leak fix. Idempotent; verified on PGlite (29 checks with 012 + 019).
   21. `supabase/migrations/021_owner_controls.sql` — owner controls: `platform_audit` (written by triggers on announcements, events, owners, Pro requests, reports, suspensions, app settings, Pro changes on `messes` and chat-message deletes, only when the actor is a platform owner; long text trimmed to 300 characters), `platform_suspensions` (user or mess, reason, optional end, one active per target) enforced by `platform_guard_write()` before inserts on `mess_messages`, `game_rooms`, `game_lobbies` and `mess_challenges` and before a challenge accept, and `app_settings` (one row: chat/games/challenges switches and a notice; readable by everyone, on Realtime; owners bypass the switches). RPCs: `my_restrictions(mess)`, `admin_suspend`, `admin_lift_suspension`, `admin_save_settings`, `admin_insights()` (counts, active suspensions, crash groups for 7 days, last 100 audit rows) and `admin_open_report_count()`. Suspensions never touch meals, bazar, deposits or settlement. Idempotent; verified on PGlite (40 checks). Before 021 the console shows a "needs 021" note and nothing else changes.
   > **Current live project (verified 29 Nov 2026):** `010`, `011` and `012` are applied — `cycle_totals`, `game_roll`, `guild_look_open` and `my_challenges` all exist and answer with their own errors rather than “function not found”. The 27 Nov client predates them; the current bundle from 29 Nov includes them. **`013` is written but not yet applied**: run it before the next deploy, because terms acceptance, free Pro requests, reports, blocks and self-service deletion depend on it. The three live security findings it closes are detailed in [`AUDIT.md`](AUDIT.md); the Play submission steps are in [`PLAY_RELEASE.md`](PLAY_RELEASE.md).
3. **Auth → Providers → Google**: enable, add the Google client ID/secret from Google Cloud Console. Authorised redirect URI in Google Cloud: `https://<project-ref>.supabase.co/auth/v1/callback`.
4. **Auth → URL Configuration**:
   - Site URL: `https://messguild.pages.dev` (was `https://mess-mates.vercel.app`; keep its redirect entry until the Vercel project is deleted)
   - Redirect URLs: `https://messguild.pages.dev/**`, `https://mess-mates.vercel.app/**` (until cutover), `http://127.0.0.1:5273/**` (and `http://localhost:5273/**` if you use it).
5. **Auth → Email**: magic links use the default Supabase mailer; configure custom SMTP before relying on it for real users (default limits are low).
6. **Storage**: bucket `deposit-proofs` is created by 002; keep it **private**.
7. Copy **Project URL** and **anon/publishable key** from Project Settings → API into `.env` / Cloudflare Pages.

Useful verification SQL:

```sql
select table_name from information_schema.tables
 where table_schema = 'public' order by 1;

select proname from pg_proc
 where proname in ('set_member_role','remove_mess_member','leave_mess');

select * from public.signup_errors order by created_at desc limit 20;
```

---

## 11. Local development

```bash
bun install
cp .env.example .env      # optional; leave blank for demo mode
npm run dev
```

- Dev server is pinned to `127.0.0.1:5273` in `vite.config.ts` (override with `npm run dev -- --port 5199`).
- Demo sign-in needs no credentials; the seeded mess is "Chittagong Boys Mess", invite code `MM7K2Q`, two cycles, 5 members, meals/bazar/utilities/deposits/polls/duty/games.
- Demo state lives in `localStorage` under `messguild.demo.v1`; reset from Hub → Settings → Reset demo data.
- Service worker is **not** registered in dev (`import.meta.env.PROD`), so PWA update behaviour must be tested against a production build (`npm run build && npm run preview`) or Vercel.
- Tests are fast and pure; they do not touch Supabase or the DOM.

### Quality gates currently in the repo

```bash
npm run typecheck   # must exit 0
bun test            # 31 tests / 5 files, all pass
npm run build       # tsc --noEmit + vite build (a >500 kB chunk warning is expected)
```

There is **no ESLint/Prettier config, no CI workflow, no E2E/browser test suite, and no coverage threshold.** Adding CI that runs the three commands above is the highest-value engineering follow-up.

---

## 12. Deployment (Cloudflare Pages)

The app is a static SPA (Vite build → `dist/`), so hosting is a file drop: no adapter, no
Worker, no server route. Cloudflare Pages Free is enough (unlimited static requests and
bandwidth). Supabase stays the backend; only the web host changes.

- Repo: `github.com/abir2022/messguild` (branch `main`).
- Pages project `messguild` (address `https://messguild.pages.dev`): connect the repo,
  production branch `main`, framework preset **None**, build command
  `bun install --frozen-lockfile && bun run build`, output directory `dist`, variables
  `BUN_VERSION=1.4.4` (or newer) and `NODE_VERSION=22`. The repo has `bun.lock` and no
  `package-lock.json`, so the install is spelled out rather than left to detection.
- Environment variables `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` and
  `VITE_PUBLIC_ORIGIN` (plus the optional `VITE_SUPPORT_*`, `VITE_VAPID_PUBLIC_KEY`, `VITE_APP_VERSION`) go in
  **Pages → Settings → Variables and secrets** for Production and Preview. They are baked
  into the bundle at build time, so changing one needs a new deploy.
- `public/_headers` carries the security headers, the CSP and `immutable` caching for
  `/assets/*`; `public/_redirects` answers the four native paths `App.tsx` reads from
  `window.location.pathname` (`/privacy`, `/terms`, `/delete-account`, `/signin`). Vite copies
  both into `dist/` and Pages parses them from the output root — a `_headers` left in the repo
  root or read from `public/` at deploy time is silently ignored. There is no catch-all rule,
  and `public/404.html` exists, which turns off Pages' single-page fallback: a missing asset
  returns a real 404 (that page) instead of index.html.
- `HashRouter` means every in-app route is `/#/…` and never hits the host; only the four native
  paths above need a rule.
- The rewrite target in `_redirects` is `/`, not `/index.html`: Pages answers `/index.html`
  with a 308 to `/`, so a rule pointing there would redirect `/privacy` to the home page.
  Checked with `bunx wrangler@4 pages dev dist` (no sign-in needed): the four paths return
  200 with the path kept, unknown paths and missing assets return 404 with `404.html`, and
  the CSP, HSTS, `immutable` and `sw.js` `no-cache` headers match `vercel.json`.
- Preview deployments get `<hash>.<project>.pages.dev` and use the **live** Supabase project.
  Set Settings → Builds → Branch control → preview branches to **None** until there is a
  staging Supabase project. If you sign in from a preview, add that origin to Supabase
  redirect URLs first.
- `vercel.json` and the Vercel project are still live while the Pages URL is being verified.
  Keep `vercel.json` until the cutover is checked, otherwise the next Vercel deploy loses the
  CSP and headers. Delete it (and the Vercel project) in the last cutover step.
- `.vercel/` is git-ignored and local-only.

**Cutover checklist**

1. `npm run typecheck && bun test && npm run build && bun audit --audit-level=high`
2. Create the Pages project, connect the repo, set the variables above, deploy `main`.
3. In Supabase → Auth → URL Configuration, set Site URL and add `https://<new-origin>/**`
   to Redirect URLs (keep the `http://127.0.0.1:5273/**` local entries). In Google Cloud →
   OAuth client, add the new origin to Authorized JavaScript origins; the Authorized redirect
   URI stays `https://<project-ref>.supabase.co/auth/v1/callback`.
4. Check the headers on the live Pages URL: `curl -I https://<new-origin>/` must show the CSP,
   HSTS and `X-Frame-Options`, and `curl -I https://<new-origin>/assets/<file>.js` must show
   `cache-control: public, max-age=31536000, immutable`.
5. Open `/privacy`, `/terms`, `/delete-account` and `/signin` directly (not hash links) and
   sign in with Google and with an email magic link.
6. Done in code (4 Dec 2026): the origin comes from `VITE_PUBLIC_ORIGIN` (`src/lib/site.ts`,
   `__PUBLIC_ORIGIN__` in `index.html`), the legal pages name Cloudflare, and
   `PLAY_RELEASE.md` uses `messguild.pages.dev`. `AUDIT.md` keeps the Vercel address because
   it records what was audited. The manifest uses relative paths only.
7. Then delete `vercel.json`, remove the Vercel project and confirm the Pages URL still serves
   the headers.

**Release checklist (every deploy)**

1. `npm run typecheck && bun test && npm run build`
2. Confirm migrations on the target Supabase project (especially any new one).
3. Commit + push `main`; wait for the Pages deployment to report success.

4. Open the deployed URL, sign in, hard-reload once to pick up the new service worker.
5. For PWA, check the update banner appears after a second deploy (production only).

---

## 13. Operations / troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| "Database error saving new user" / OAuth bounces to login | profile trigger raised | Run 003; inspect `public.signup_errors`; confirm `profiles` schema matches |
| Live role change / remove / leave errors | migration 004 not applied | Run `004_roles_and_members.sql` |
| Polls, roster or chess room crashes in live mode | Postgres JSON columns not mapped to client fields | Already fixed in `supabaseBackend.loadWorkspace`/`createGame`; keep mapping for new JSON columns |
| Deposit save fails | 002 not applied (no `method`/`reference`/`proof_path`) | The client falls back to a legacy insert; run 002 for full features |
| Receipt upload fails | bucket/policies missing or file >5 MB | Run 002; keep files ≤2 MB in the client |
| "This monthly cycle is closed…" | expected DB guard | Re-open the cycle or use managers' override for meals? No: closed blocks everyone; reopen in Hub |
| "Meals for past days are locked" | expected member lock | Manager/admin edit, or change `meal_lock_hour` |
| Stale UI after another member's change | no realtime subscription | Reload/press Sync in the relevant screen; add Supabase Realtime later |
| PWA serves an old build | service worker lifecycle/browser cache | Reload when banner appears; verify `messguild-v<N>` cache name; hard reload |
| Queued offline changes not syncing | still offline or RLS rejection | Open the banner's Sync now; check console; rejected ops retry 3× then drop with an error toast |
| Excel shows garbled Bangla | CSV opened without UTF-8 | Files include a BOM; use Excel's import or Google Sheets |
| PDF shows `BDT` instead of ৳ | jsPDF WinAnsi fonts | Expected; embed a Unicode font if this matters |

### Rotating credentials

1. Supabase → Settings → API → rotate anon key if abused; update the Cloudflare Pages variable; redeploy.
2. Google Cloud → Credentials → rotate the OAuth client secret; update Supabase provider settings (never the repo).
3. GitHub → Developer settings → revoke old PATs; use a fine-grained token or SSH.
4. If the repo is public, make it private unless the project is intentionally open source; the anon key is still safe by RLS, but business plans/customer data should not be public.

---

## 14. Testing map

| File | Covers |
|---|---|
| `tests/calc.test.ts` | meal rate, utility share, payable/balance, pending exclusion, guest meals, zero meals, rounding, inactive members, carry-forward (dues, advance, multiple months, isolation), `carryForward:false` |
| `tests/outbox.test.ts` | optimistic apply per op, queue persistence, ordering, retry/attempts, offline detection, cache, flush, max queue |
| `tests/export.test.ts` | JSON backup envelope, CSV quoting/BOM/rows, filename slugs |
| `tests/i18n.test.ts` | interpolation, missing placeholders, every key present in Bangla, sample translations differ |
| `tests/reminders.test.ts` | dues/duty/meals/poll/approval rules, tones/links, outstanding dues ordering, WhatsApp text |
| `tests/chessBot.test.ts` | chess bot: legal moves at every level, finds mate in one, takes a free queen, null when mated, symmetric evaluation |
| `tests/admin.test.ts` | owner console helpers: audit action wording, live-suspension lookup (mirrors 021) |
| `tests/challenge.test.ts` | challenge codes: code clean-up, time left, on-screen expiry, countdown split, which accepts to announce (mirrors 019) |
| `tests/rooms.test.ts` | game board lifecycle: started per game, expiry and abandon thresholds, seated players, Games tab grouping, leave/resign/close rules (mirrors 017) |
| `tests/thief.test.ts` | Mess Thief role deal, night/day resolution, tied vote, both win conditions, pick validation |
| `tests/closeOut.test.ts` | close-out warnings (pending bazar, empty month, no deposits), informational dues/credit, transfer count |

Not covered: React components, Supabase RLS/RPCs, auth flows, PWA/service worker, PDF layout, print CSS. Those are verified manually (or not at all — see §16).

---

## 15. Product / business context

The repo also contains early planning documents (not used at runtime):

- `mess_mates_business_plan.md`, `Mess_Mates_Business_Plan_and_Analytics.docx`
- `Stage 1 The Master Foundation & Accounting Engine Prompt.md`
- `Stage 2 Social Collaboration, Bazar Roster & Voting Prompt.md`
- `Stage 3 Mini-Games, Guild Challenges & AdPro Monetization Hooks.md`

Business model in the code:

- **Free tier**: all accounting, social features, two recent cycle archives, ad slots, rewarded-ad gates for premium frames/challenge rooms/branded PDF.
- **Pro mess** (`৳199/month` shown in UI): ad-free, unlimited archives, premium frames, challenge rooms. There is still no payment provider, so **Pro is granted manually by support** (SQL in the dashboard) and the app cannot change the flag at all — see §22.
- Ads are placeholders (`BannerAdSlot`, 5-second rewarded preview); no AdSense/AdMob SDK is installed.
- Guild points (25/win) and XP (10/win) are the retention loop; leaderboard is global across messes.

---

## 16. Audit findings (24 Nov 2026)

### Fixed during this audit

1. **Live JSON-shape bug (high).** `loadWorkspace()` cast Postgres rows directly to `Poll`, `BazarDuty` and `GameRoom`, but the DB stores `options_json`, `shopping_list_json` and `state_json`. In Supabase mode, opening Arena → Polls crashed on `poll.options.map`, Hub → Roster crashed on `duty.shopping_list.length`, and a chess room crashed reading `room.state.fen` (caught by ErrorBoundary). Added explicit mapping in `supabaseBackend.loadWorkspace()` and for `createGame()`'s returned room.

### Open issues, ranked

1. **Migration 004 not applied to the live database (blocker for the newest features).** Role changes, member removal and self-leave will error until the SQL is run. User action required.
2. ~~**No CI.**~~ **Fixed** — `.github/workflows/ci.yml` runs install → typecheck → tests → build on every push to `main` and every pull request (see §20).
3. ~~**Monetization is not production-safe.**~~ **Client hole closed** — the free `upgradePro()` path is gone and migration `006_pro_entitlement.sql` blocks client writes to both Pro flags (§22). Still open: there is no billing provider and no subscription state, so activation stays manual.
4. **Free archive limit is cosmetic.** The two-cycle cap is a Dashboard dropdown gate; Supabase still returns every cycle, so a modified client can read all history. **Do not "fix" this by trimming the fetch:** `carriedBalances()` in `src/lib/calc.ts` walks every earlier cycle to build the carry-forward chain, so dropping old cycles from the payload silently zeroes real money in the current month's settlement. A real cap has to keep the chain readable (an RLS rule on the cycle tables plus a server-side aggregate for the carry) and needs a product decision about what a downgraded mess keeps.
5. **Removal is not a ban.** A removed member can rejoin with the invite code (`join_mess` re-activates).
6. ~~**No realtime.**~~ **Fixed in code** — the app subscribes to Postgres changes for every workspace table and reloads on a debounce (see §21). Needs migration `005_realtime.sql` run once on the live project; until then it falls back to manual refresh.
7. **Device reminders are foreground-only.** No Web Push/service-worker push, no scheduled server job; WhatsApp nudges open a prefilled chat and depend on the user pressing send.
8. **i18n is incomplete** in PDF, toasts, Monetization, game instructions, ErrorBoundary, WhatsApp templates and date-relative labels (see §8.10).
9. ~~**Dice Duel records the caller as winner.**~~ **Fixed** — `DiceDuel` now reports the real highest scorer (`null` on a draw) and `finishDice` stores that id. `award_game_win` credits the *caller's* XP, so it now only runs when the device owner actually won; a mate's win is recorded under their name and earns the caller nothing. Remaining limitation: in that case the mess itself gains no guild points for the duel.
10. **No server-side rate limits/abuse controls** on poll/message/game creation beyond RLS and character limits.
11. **`guild_leaderboard` is global** and reveals every mess name/points to any authenticated user.
12. **No account deletion flow.** Hub only shows a support note; GDPR/data-deletion needs an admin RPC or dashboard process.
13. **Accessibility not audited**: icon-only buttons have some `title`/`aria-label`, but focus traps, contrast and keyboard navigation in modals/chess have not been verified.
14. **No error reporting** (Sentry/etc.) and no analytics; crashes only reach `console`.
15. **No staging environment**; Pages preview deployments share the production Supabase project, so preview branches stay off (§12).

### Verified in this audit

- `npm run typecheck` — pass.
- `bun test` — 31 pass / 0 fail (5 files).
- `npm run build` — pass (known >500 kB chunk warning from jsPDF/chess).
- Git history contains no `.env` or `client_secret_*.json`; only `.env.example` is tracked.
- Working tree contained the uncommitted backlog work (#9 i18n, #11 print, #13 roles, #14 exports/leave, #16 PWA update); it is committed with this handbook.

### Not verified

- No browser click-through of the new features (roles, export buttons, print dialog, PWA update banner, chess/polls against live Supabase).
- No live Supabase session was available, so RLS/RPC behaviour was reviewed statically; migration 004's functions have not been exercised on the live project.
- No device install/PWA offline test, no Lighthouse/accessibility audit.

---

## 17. Glossary

| Term | Meaning |
|---|---|
| **Mess** | The tenant/group; one household sharing costs |
| **Cycle** | One accounting month (`YYYY-MM`), open or closed |
| **Bazar** | Grocery/market shopping; an expense row with a buyer |
| **Meal rate** | Approved bazar ÷ total meals; the price of one meal |
| **Utility share** | Fixed utilities ÷ active members |
| **Deposit** | Money a member puts into the mess |
| **Payable** | What a member owes for meals + utilities |
| **Carried balance** | Net over/under-payment rolled from earlier months |
| **Settlement** | The full month-end statement |
| **Guild** | The gamified identity of a mess (banner, emblem, points) |
| **Pro** | Demo subscription state that removes ads and unlocks extras |

---

## 18. Handover checklist

- [ ] Get access to the GitHub repo, Vercel project and Supabase project.
- [ ] Run migration `004_roles_and_members.sql` on the live Supabase project.
- [ ] Put `VITE_SUPABASE_URL` + `VITE_SUPABASE_PUBLISHABLE_KEY` in `.env`; never commit them.
- [ ] Decide repo visibility and rotate any credential that may have been shared in chat.
- [ ] Read `src/lib/backend.ts`, `src/lib/calc.ts`, `src/context/AppContext.tsx` first; then the four tabs of `MealsBazar` and `Hub`.
- [x] CI runs install → typecheck → tests → build on every push and PR (`.github/workflows/ci.yml`, §20).
- [ ] Run `supabase/migrations/005_realtime.sql` so live updates work (§21).
- [ ] Before charging money: integrate a real billing provider and move Pro entitlement server-side.
- [ ] Before growing: add Realtime and push notifications, then address the open issues in §16.

---

## 19. UI system, responsive rules and design skills (24 Nov 2026)

### 19.1 Design tokens

Defined in `tailwind.config.js`; never use raw hex in components.

| Token | Value | Role |
|---|---|---|
| `brand` 50–900 | teal, `500 = #16a394`, `600 = #0c8279` | primary actions, active nav, links |
| `ink` 50–900 | slate, `50 = #f4f7f9`, `900 = #0f2b3d` | page ground, text, sidebar |
| `flame` 50–900 | orange, `500 = #fb5d12` | warnings, duty nudges, gold CTAs |
| `bg-guild-hero` | radial teal→ink | the one bold surface (dashboard rate card, auth hero) |
| `shadow-card` / `shadow-lift` | flat 4px ambient / deep modal | cards sit quiet, modals lift |
| screens | `xs 420`, `sm 640`, `md 768`, `lg 1024`, `xl 1280` | mobile-first |

Semantic classes in `src/index.css`: `.card`, `.field`, `.label`, `.chip`, `.nav-link`,
`.table-head`, `.app-main` (bottom bar clearance), `.app-nav` (safe area), `.sheet-safe`.

Typography: **Plus Jakarta Sans** for UI, **Hind Siliguri** for Bengali (`html[lang='bn']`),
`tabular-nums` for every amount, sentence-case labels (all-caps is reserved for the 10 px guild
badge). Type floor: 14 px body, 12 px metadata, 16 px inputs on phones so iOS never zooms.
The Bangla UI sets `letter-spacing: normal` on every element — the wide tracking used for Latin
caps labels is unreadable in Bengali. Touch-target floor is 44 px at phone widths, enforced in the
`Button`/`IconButton`/`Stepper`/`Tabs` primitives.

### 19.1a Logo: the shared plate (4 Dec 2026)

Replaced the tilted "MG on a shield with a pink ৳ coin" icon, which had three ideas fighting, a
non-token pink, text that blurred below 48 px, and a shield every gaming app uses.

**Who it is for.** Bangladeshi students and early-career professionals (18–30) in bachelor messes
and hostel floors, Android-first, reading English and Bangla, who share one plate of costs every
month. The mark had to say "we split this fairly" without words, so it works for both languages.

**Directions considered.** (1) *Shared plate* — a mess plate from above cut into four shares, yours
lifted off. (2) *Khata* — the manager's open notebook folded into an M with a tally. (3) *Guild
handi* — a rice pot on a crest. The plate won: it is the meal and the settlement in one shape, it
has no letters to localise, and it stays a clear four-part circle at 16 px. The khata leaned on
Latin letters; the handi repeated the shield problem.

**The mark.** An `ink-900` rounded tile, an `ink-800` plate with an `ink-700` rim, three
`brand-400` shares and one `flame-500` share lifted past the rim: your share, the number the app
settles. Four shares also read as four mates around one table. The same artwork works on light
and dark grounds because it carries its own tile; on the dark rail it gets a `ring-white/15` edge.

| File | Use |
|---|---|
| `src/components/LogoMark.tsx` | in-app mark (rail, phone header, auth, onboarding, landing, settlement printout). Colours are Tailwind token classes, no hex. `tile={false}` drops the tile; `title=""` hides it from screen readers when the word "MessGuild" sits beside it. |
| `<LogoMark animated>` + `.logo-serve` in `src/index.css` | the splash moment: plate lands, three shares are dealt, yours lifts off with a small overshoot. Plays once in ~1.1 s, transform/opacity only, no JS; reduced motion shows the finished mark. |
| `public/icon.svg`, `icon-512.png`, `icon-192.png`, `logo.png` | rounded tile (rx 112/512) for the manifest `any` icons, notifications and the SW shell |
| `public/icon-maskable.svg`, `icon-maskable-512.png` | full-bleed tile, plate inside the 80 % safe circle |
| `public/play-icon-512.png` | square, opaque 512 icon for the Play Console listing (Play rounds it) |
| `public/favicon.svg`, `favicon-32.png` | favicon with bigger gaps and no rim so it holds at 16 px |
| `public/apple-touch-icon.png` | 180 px square for iOS home screens |

PNGs were rendered from the SVGs with headless Chrome at exact pixel size. The service-worker cache
is `messguild-v4` so installed apps fetch the new icon. `public/og_image_1200x630.png` and the
repository-root `logo.png` carry the new mark too.

**Loading states.** `<LogoLoader>` (in `LogoMark.tsx`) replaces the old ring spinners for page and
panel loads: the route fallback in `App.tsx`, the Admin page and the three game fallbacks in
Arena. It uses `animated="loop"`: the serve plays once, then your share settles back onto the plate
and lifts again every 1.6 s (`.logo-loop`, `logo-you-bob`). The splash screen uses the same loop.
It is `role="status"` with a screen-reader label (`common.loading`, EN + BN). Button spinners
(`Button loading`) stay small `Loader2` icons — a logo inside a button would be noise.

**Brand files and video.** The marketing scripts in `Documentation/` (gitignored) now draw the mark
from `Documentation/assets/logos/logo_glyph.png` / `logo_glyph_white.png` instead of thresholding the
icon for white pixels. `Documentation/gen_logo_animation.py` writes the glyph SVGs, the stand-alone
animated SVGs and a recording stage; the video files (MP4 intro, square MP4, transparent WebM,
transparent PNG sequences) live in `Documentation/assets/logo-animation/`.

### 19.1b Home: one answer first (4 Dec 2026)

A design review found Home crowded: four loud surfaces (streak gradient, meal-rate gradient, two
orange gradient buttons), the balance said twice and below the fold, caps micro-labels, and four
icon-in-tile stat cards. Home now reads top to bottom as one story:

1. **Balance hero** (`data-tour="balance"`, the page's only `bg-guild-hero`): "The mess owes you ৳…" /
   "You owe ৳…" / "You are all square" as the heading, a status pill, the meal-rate line, and two
   actions (See why → Settlement, Log meals & bazar). The breakdown (deposits, meal cost, utility
   share, carried balance, total payable) sits beside it from `lg`, and behind a native
   `<details>` "How it adds up" on phones so the answer stays above the fold.
2. **Today** (`TodayCard`): a plain card. The streak is a line with a small flame tile, the
   "still to log" nudge is a row with a secondary button, then the meal steppers. Its old
   balance footer was removed (the hero says it).
3. **Quest board** while quests are open.
4. **This month**: one flat card of eight figures (rate, meals, bazar, pending, deposits, utility
   share, members, bazar paid by me) split by hairlines, plus the deposits-vs-bazar bar. It
   replaced the second gradient card and the four stat tiles.
5. Reminders, notices, duty, member breakdown and the guild line, as before.

Also: the header "Early access" gradient button is gone from Home (the sidebar and the card at the
bottom keep it); the `gold` button variant is now solid `flame-400` with ink text (no gradient,
4.5:1); the role label in the member table is sentence-case. New strings: `dash.thisMonth`,
`dash.rateLine`, `dash.howItAddsUp` (EN + BN). Checked at 360 px and 1440 px, light and dark.

### 19.1c Meals & Bazar cleanup (4 Dec 2026)

Same rules as Home (§19.1b), applied to `src/pages/MealsBazar.tsx` and `StandingPlan.tsx`:

- **Daily work first.** The meal grid tab opens on the day controls and the squad's steppers; the
  "My usual meals" card (a set-once setting) moved below them. Your own card is first in the squad.
- **Day controls in two rows.** Row 1: previous / date / next (+ "Today" only when you are on
  another day). Row 2: editable/locked pill and "Fri · Meals 15". At 360 px nothing wraps on its own.
- **No eyebrows or caps.** The "LIVE CYCLE" kicker and the Bazar/Utilities/Deposits kickers (they
  repeated the tab names) are gone; every 9–11 px caps label is now 12 px sentence case. The month
  in the subtitle reads "December 2026", not `2026-12`.
- **Solid colour.** The selected weekday is solid `brand-600` (no gradient, no segment overlay); the
  "Turn on usual meals" button is `primary`, not gold — gold stays for the one money-related call
  to action on a screen.
- `Tabs` (shared) now sets `type="button"` and `aria-pressed` on the active tab.

Checked at 360 px (dark) and 1440 px (light).

### 19.1d Arena cleanup (4 Dec 2026)

Arena is allowed to be the loud screen — the game covers on the Games tab and the member-chosen
guild banner keep their colour. What changed in `src/pages/Arena.tsx` is the chrome around them:

- The "GAME NIGHT · GUILD ARENA" eyebrow is gone. Each poll card used to carry a caps kicker
  ("POLLS"); general polls now have none, and governance polls show a `warn` pill (removal,
  election).
- Poll result bars are solid (`brand-200/70`, dark twin `brand-500/30`) with no segment overlay;
  option text is 14 px.
- The Pro challenge card has no amber gradient wash; its text is ink.
- Guild tab: no blur blob on the banner, caps labels ("GUILD PROFILE", "GLOBAL RANK", banner names,
  "EMBLEM") are sentence case, and the rank block left-aligns when it wraps on phones.
- Leaderboard medals (1st/2nd/3rd) are solid amber / ink / orange instead of gradients.
- Every 10–11 px label is 12 px.

Checked at 360 px (light, all three tabs) and 1440 px (dark).

### 19.1e Hub and Settlement cleanup (4 Dec 2026)

Same rules as Home, Meals and Arena: one bold surface, solid colours, sentence-case labels, 12 px floor.

- **Hub:** the page and board kicker eyebrows are gone. A governance poll is marked with a `warn` Pill,
  as in Arena. The member's own chat bubble, the bazar-duty date tile and the Pro card are now solid
  (`bg-brand-600`, `bg-ink-900`) instead of gradients. Caps micro-labels became `text-xs font-semibold`,
  and every `text-[8–11px]` became `text-xs`.
- **Settlement:** the Branded PDF button is solid `bg-flame-400 text-ink-900`, and the statement's top
  stripe is solid brand. The kicker is a sentence-case brand line, and the table headers and stat
  labels are sentence case. The "Total dues" and "Total refundable" boxes gained dark twins
  (`dark:bg-rose-500/10`, `dark:bg-emerald-500/10`); before this they were light panels in dark mode.
  The `print:` classes are unchanged.
- **SettlementCard:** the same label and type-floor fixes.

### 19.2 The application shell

| | Phone (< 768 px) | Desktop (≥ 768 px) |
|---|---|---|
| Navigation | fixed bottom bar, 5 items (Dashboard, Meals, Arena, Hub, Settlement), safe-area padded | 288 px left sidebar, scrollable, guild card + nav + cycle + profile + Pro note |
| Context | compact header: mess name, emblem + points, language toggle, avatar | sidebar guild card + cycle/member summary |
| Content | `px-3.5 → sm:px-5`, bottom padding `--nav-h + --safe-b + 24px` | `max-w-6xl`, `md:px-8 lg:px-10`, `pb-10` |
| Height | `min-h-dvh` (not `100vh`) so mobile browser chrome cannot clip the nav | `h-dvh` sticky sidebar |

Toast/banner stack floats above the bottom bar via `bottom-[calc(var(--nav-h)+var(--safe-b)+.75rem)]`.
Modals are bottom sheets on phones (drag handle, sticky header/footer, body scroll lock,
`max-h-[92dvh]`) and centred dialogs from `sm` up.

### 19.3 Responsive patterns used

1. **Tables become cards.** `Dashboard` member breakdown and the `Settlement` statement render a
   `hidden xl:block print:block` table plus an `xl:hidden print:hidden` card list. The switch is at
   `xl` (1280 px) because the 7- and 11-column tables need ~720 px; below that the table would
   scroll sideways inside its card. Printing always uses the table.
2. **Steppers stack.** Meal steppers go `grid-cols-1 → xs:2 → xl:4`; form field pairs go
   `grid-cols-1 → sm:2`.
3. **Forms first on phones.** The auth screen puts the sign-in card above the marketing hero
   (`order-1 md:order-2`).
4. **Chat sizes in dvh.** `Hub → Board` is `h-[calc(100dvh-15rem)] lg:h-[70vh]`, so the composer is
   always reachable.
5. **Tap feedback everywhere.** Buttons and tabs use `active:scale-[0.985]`; hover styles are
   additive, never the only affordance.
6. **Reduced motion** is honoured globally (`prefers-reduced-motion` disables animation).

### 19.3a Game tables (4 Dec 2026)

The Arena games are drawn like physical games, not like forms. The board materials are fixed
colours, so they live as classes in `src/index.css` (section "Game tables"). Each one has a dimmer
`html.dark` twin, and the reduced-motion block turns off its motion.

| Class / component | Used by | What it draws |
|---|---|---|
| `.game-felt` | lobby covers, Ludo die tray, cricket scoreboard | dark teal table felt with soft top light |
| `.chess-frame` + `--chess-*` variables | `ChessTable` (room and bot games) | wooden frame around `react-chessboard`. Square colours, last move, selection, legal-move dots, capture rings and check come from `--chess-light/-dark/-last/-pick/-hint/-check` (dark twins in `html.dark`). Player bars show captured pieces and material lead. |
| `<Die>` (`src/components/game/Die.tsx`) + `.die-*` | `LudoGame` | 3D CSS cube with pips. Bumping `rollKey` adds whole turns, so the cube tumbles into the face the caller (or server) chose. |
| `.ludo-board`, `.ludo-cell`, `.ludo-pawn(-ready)`, `.ludo-yard-active` | `LudoGame` | yards with nests, start and safe stars, coloured home lanes, a four-triangle home, glossy pawns. Pawns hop square by square (`useLudoAnimation`), the ones you can move bob and take taps, and the yard whose turn it is glows. |
| `.game-thinking` | chess and Ludo player bars | three "thinking" dots for a bot or a mate |
| `.cricket-ball(-picked)`, `.game-callout` | `HandCricket` | leather-ball number pad and a broadcast scoreboard (overs, "need X off Y", balls this over), with FOUR/SIX/OUT callouts. The batter's pick is never highlighted, so the bowler cannot see it. |
| `<GameCover>` (`src/components/game/GameCovers.tsx`) | Arena game cards | original mini art per game (chess, thief, cricket, ludo), which replaced the icon-in-gradient headers |
| `.game-night`, `.game-day`, `.thief-phase` | `MessThief`, Mess Thief lobby card | starry night table and daylight table; a new phase slides in |
| `<WinBurst>` + `.win-burst` | Chess, Hand Cricket, Ludo, Mess Thief | confetti for 2.4 s and a trophy banner, shown only on the winner's own phone when a mate was beaten. Reduced motion keeps only the banner. |
| `buzz()` (`src/lib/haptics.ts`) | all games | short vibrations: tap (move, pick), strong (capture, OUT, a six on the die), turn (your turn, new phase), win. Silent without the Vibration API (iOS) and under reduced motion. |

Game logic, sync and scoring did not change. The rule that board pieces and seat colours (rose,
emerald, amber, sky) are game materials, not brand colours, applies only inside these components.

### 19.4 Design skills installed in-repo

Installed under `.agents/skills/` (agent-agnostic convention, read by `AGENTS.md`):

| Skill | Source | Notes |
|---|---|---|
| `ui-ux-pro-max` | github.com/nextlevelbuilder/ui-ux-pro-max-skill | Rules + CSV datasets + Python search script (`scripts/search.py ... --design-system`) |
| `frontend-design` | github.com/anthropics/skills (`skills/frontend-design`) | Aesthetic direction, typography, copy voice |
| `design-taste-frontend` | github.com/Leonxlnx/taste-skill (`skills/taste-skill`) | Anti-slop composition; its 37 MB `assets/` library is gitignored |

`AGENTS.md` is the short version: mobile-first, 44 px targets, type floor, token discipline,
EN+BN for every string.

### 19.5 Verified for this pass

- `npm run typecheck` — pass.
- `bun test` — 31 pass / 0 fail.
- `npm run build` — pass (same >500 kB vendor chunk warning from jsPDF).

**Checked in a real browser** (Chromium, demo backend so no sign-in is needed: run
`VITE_SUPABASE_URL= VITE_SUPABASE_PUBLISHABLE_KEY= npx vite --port 5274`): every route at 360 px
and 1280 px, plus 768 px for the shell. Measured in the page, not by eye:

- `document.scrollWidth <= innerWidth` on all five routes at 360 px — no sideways scrolling.
- Every `button`/`a` in `main` and the header is at least 44 px tall at 360 px (the audit found and
  fixed: `Button size="sm"` and `Tabs` were 36 px, `Stepper` ±36 px, meal-grid day arrows 38 px,
  poll option buttons 38 px, the Settlement back link 32 px and its print/PDF buttons 38 px).
- The `Tabs` strip fits without clipping at 360 px (icons are hidden below `sm` so long labels such
  as "Settlement" and "Settings" fit); it still scrolls if a future tab is added.
- Bangla at 360 px: same checks pass. Labels no longer carry Latin letter-spacing (see §19.1).

Fixed from the review: duplicated "Live draft" status on the Settlement header (the pill already
shows it), clipped 10 px stat labels on the dashboard stat cards (now wrap to two lines), clipped
`৳17,500.00` in the hero's three-up figures (12 px below `sm`), and the table/card switch moved from
`md` to `xl` so tablets stop scrolling a wide table inside a narrow card.

**Still not verified:** no Lighthouse or axe run, no screen-reader pass, and no check with a real
Supabase session (only the seeded demo workspace). Hover/focus states were not exercised with a
keyboard.

To review the UI without an account, start a second dev server with the Supabase variables emptied —
`getBackend()` in `src/lib/backend.ts` then falls back to the seeded demo workspace:

```bash
VITE_SUPABASE_URL= VITE_SUPABASE_PUBLISHABLE_KEY= npx vite --port 5274
```

---

## 20. Continuous integration (24 Nov 2026)

`.github/workflows/ci.yml` is the only workflow. It runs on every push to `main` and every pull
request, with a 10-minute timeout and `cancel-in-progress` per ref.

| Step | Command |
|---|---|
| Install | `bun install --frozen-lockfile` |
| Typecheck | `bun run typecheck` (`tsc --noEmit`) |
| Test | `bun test` |
| Build | `bun run build` (`tsc --noEmit && vite build`) |

Why Bun and not npm: the repo is locked with `bun.lock` and there is no `package-lock.json`, and the
test suite is Bun's runner. `oven-sh/setup-bun` is pinned to **1.4.0**, the version every command was
verified against locally. The job needs no secrets — the app builds into demo mode without
`VITE_SUPABASE_URL`, so CI never touches Supabase or Vercel.

Local dry run of the exact sequence (all four steps exit 0): install reported "no changes" from the
frozen lockfile, typecheck clean, 31 tests pass, build succeeds with the known jsPDF chunk warning.

**Verified on GitHub:** the first run (id `45336650549`, commit `d4207f9`, push to `main`) finished
**success in 19 s** — checkout, Bun install from the frozen lockfile, typecheck, 31 tests and the
build all passed on `ubuntu-latest`.

---

## 21. Live updates (24 Nov 2026)

Before this, two mates on two phones only saw each other's meals, votes, chat and chess moves after
a manual refresh. Now the workspace reloads itself.

**How it works**

1. `Backend.subscribe(onChange)` is part of the backend interface (`src/lib/backend.ts`). Demo mode
   returns a no-op because the seeded workspace lives in one browser with no server to broadcast
   from.
2. `createSupabaseBackend` opens one Realtime channel (`messguild-workspace`) and attaches
   `postgres_changes` with `event: '*'` for every table the workspace renders: `daily_meals`,
   `bazar_expenses`, `bazar_schedule`, `fixed_utilities`, `member_deposits`, `mess_members`,
   `mess_messages`, `polls`, `poll_votes`, `game_rooms`, `monthly_cycles`, `messes`, `profiles`.
   RLS still applies, so a member only hears about rows they may read. Calling `subscribe` again
   drops the previous channel first; the returned function removes it.
3. `AppProvider` subscribes once per signed-in user id and reloads through the existing `refresh()`
   after a **600 ms debounce**, so a burst of writes costs one fetch. The effect unsubscribes on
   sign-out and on unmount.

**Setup: run `supabase/migrations/005_realtime.sql`.** It adds those tables to the
`supabase_realtime` publication and sets `replica identity full`. The second part matters: a DELETE
whose old record only has the primary key cannot be RLS-checked, so Realtime silently drops it —
without it, collapsing a bazar entry or deleting a poll never reaches other phones. The script is
idempotent (it swallows `duplicate_object`), so it is safe to re-run.

**Known trade-offs**

- One reload per change burst, not a delta merge: simple and always consistent, but every change
  re-reads the whole workspace snapshot.
- `replica identity full` writes more WAL per update on the listed tables. Fine at mess scale.
- The offline outbox replays straight to the backend; the resulting row changes come back through
  the channel like any other write.

**Not verified:** no live two-account test was run (there is no Supabase session available to the
assistant), and `005_realtime.sql` has not been applied to the live project. To check it: apply the
migration, sign in on two devices, log a meal on one and watch the other's meal rate update within a
second or two without touching refresh.

---

## 22. Pro entitlement (24 Nov 2026)

The Pro tier used to be self-service: `upgradePro()` wrote `messes.is_pro_mess` and
`profiles.is_pro` straight from the browser, and any mess manager could call it. Even after deleting
that method the hole stayed open at the database level, because the row policies are column-blind:

- `messes_update` — `can_manage_mess(id)`: an admin could update every column of their mess,
  `is_pro_mess` included.
- `profiles_update` — `id = auth.uid()`: any user could set their own `is_pro`.

**What changed**

1. `upgradePro()` is removed from `Backend`, `createSupabaseBackend` and the demo backend. No code
   path in the app writes either flag.
2. `supabase/migrations/006_pro_entitlement.sql` adds a `before update` trigger on `messes` and
   `profiles` (`protect_pro_flag()`). It raises `42501` when the request's JWT role is
   `authenticated` or `anon` and either flag changes. The service role and the SQL editor are not
   client roles, so support can still grant it.
3. The upgrade modal no longer activates anything. It explains that activation is manual and opens a
   prefilled WhatsApp request (`pro.contact`, `pro.contactHint`, `pro.waMessage` in `src/lib/i18n.ts`).

**Granting Pro today** (Supabase → SQL editor):

```sql
update public.messes set is_pro_mess = true where id = '<mess uuid>';
update public.profiles set is_pro = true where id = '<user uuid>';  -- personal grant only
```

**Still missing:** a real billing provider (Stripe/bKash), a webhook that calls the grant, receipt
storage and subscription state with an expiry. Until then Pro is a manual switch and the price
shown in the modal is a placeholder, not a checkout.

**Not verified:** the trigger has not been run against the live database (it needs the migration
applied), and no attempt was made to call the API from outside the app to confirm the 42501. The
modal itself was opened in the demo build and renders in both languages.

---

## 23. What is deliberately still open (24 Nov 2026)

These came up in the audit and were left alone on purpose, with the reason. They need a decision or
a credential, not a code edit:

| # | Item | Why it is not a quick fix |
|---|---|---|
| 4 | Free 2-cycle archive cap | Trimming the fetched cycles breaks the carry-forward chain and changes settlements (§16.4). Needs an RLS rule plus a server-side carry aggregate, and a decision on what a downgraded mess keeps. |
| 5 | Removal is not a ban | Needs a `removed` membership state and a `join_mess` check — a schema change with a data-migration question (what happens to a removed mate who is still owed money). |
| 12 | No account deletion | Deleting a profile would orphan settled history that other members' balances depend on. Needs an agreed anonymise-vs-delete policy before any RPC. |
| 14 | No error reporting / analytics | Needs a provider account and a DSN (or an equivalent self-hosted collector) — a decision plus a secret, not code. |
| 8 | Remaining i18n gaps | PDF labels, toasts, ErrorBoundary copy, chess/dice instructions and WhatsApp templates are still hardcoded English. The Pro dialog was localised in this pass; the rest is a mechanical sweep best done in one commit. |

The Pro tier also still has no billing provider: activation is manual (§22).

---

## 24. Value pass: settle-up, first run, bundle split (24 Nov 2026)

### 24.1 Who pays whom

`settleUpPlan(settlement)` in `src/lib/calc.ts` turns member balances into the actual payments: every
member in credit is paid by members in debt, largest first. It is greedy matching, not the
mathematical minimum number of transfers (that problem is NP-hard) — but it never exceeds
`debtors + creditors - 1` payments, moves exactly `min(total dues, total credit)`, and ignores
balances under half a paisa so rounding cannot invent a transfer.

The `Settlement` page renders it above the member list as **Who pays whom**, with a **Copy plan**
button that produces a WhatsApp-ready block (`Mess · Month`, then `A → B: ৳n`). It prints with the
rest of the statement.

Covered by five tests in `tests/calc.test.ts`: single payer, a member in credit never pays, the
`members - 1` bound, an already-settled month, and sub-paisa noise.

### 24.2 First run and invites

- `QuestBoard` (Dashboard) turns the first run into six XP quests: log today's meals, record the
  first bazar, deposit a share, vote in the arena, add fixed utilities and invite a messmate. Each
  row links to the screen that clears it, completed rows are struck through, and the panel shows
  banked/total XP plus a segmented progress bar. The quest list lives in `src/lib/quests.ts`
  (`questStatus`, `questProgress`), so the Dashboard also knows when the board is finished: once all
  six are cleared the panel leaves the top of the page and the header keeps one small
  *Quests · all clear* chip that reopens it (and an X puts it away again). The first four come from
  the pure `gettingStartedState(ws, cycle, today)` in `src/lib/gettingStarted.ts`, covered by six
  tests in `tests/gettingStarted.test.ts`; the vote and deposit quests read the workspace and this
  month's settlement.
- A guided tour (`src/lib/tour.ts` + `src/components/Tutorial.tsx`) explains each screen through the
  two landing characters — Rafi, the night owl, and Mim, the guild captain. Steps point at real
  elements through `data-tour="…"` anchors on Dashboard, Meals, Arena, Hub and Settlement, so the
  copy cannot drift away from the UI. The overlay dims the page, cuts the current target out of the
  dimmer and draws the step as a speech card with Back / Next / Skip, Escape and arrow keys. Mim's
  portrait is the help button in the sidebar and the phone header; the Dashboard tour opens once by
  itself, and a finished tour is remembered under `mm.tour.<messId>.<screen>`. The Dashboard step
  explains that a cleared board packs itself into that header chip, so a returning user who reopens
  the tour still finds the first anchor where the copy says it is. Tour narration is
  bilingual in `src/lib/tour.ts` (the same `Record<Lang, …>` pattern as the landing copy), while
  short chrome strings live in `src/lib/i18n.ts`.
- The shell carries the landing's night-corridor mood in its chrome only: a `.app-rail` sidebar and
  `.app-dock` bottom bar in deep teal with a lit top edge, and Mim's face as the guide. Panels keep
  the neutral `.card` / `.hud-panel` surfaces so screens stay readable and the settlement still
  prints black on white.
- `ShareButton` (ui.tsx) uses `navigator.share` where it exists — the OS sheet opens WhatsApp,
  Messenger or SMS on a phone — and falls back to the clipboard on desktop. Hub → Settings now offers
  **Share invite** next to the existing copy button, with the mess name, invite code and app URL in
  the message.

### 24.3 Bundle split

`vite.config.ts` now pins `react` and `supabase` to their own chunks, `Arena` lazy-loads `ChessGame`
(so `chess.js` is fetched only when a room opens), and `START_FEN` moved to `src/lib/chess.ts` so
importing the constant cannot pull the board in. Measured from `npm run build`:

| Chunk | Before | After |
|---|---|---|
| entry `index` | 528.4 kB (154.6 kB gzip) | **138.8 kB (43.0 kB gzip)** |
| `react` vendor | in entry | 164.1 kB (53.6 kB) — cached across deploys |
| `supabase` vendor | in entry | 230.5 kB (60.1 kB) — cached across deploys |
| `ChessGame` + chess.js | in entry | 43.6 kB (15.6 kB), on demand |
| `jspdf` | 390 kB | unchanged (already dynamic) |

The `>500 kB chunk` warning that had been in every build since the audit is gone.

### 24.4 One mess per account, explicitly

`loadWorkspace()` takes a single active membership, so joining a second mess silently hid the first.
`supabaseBackend.joinMess()` now checks for an existing active membership and refuses with a clear
message (leave the current mess from Mess Hub → Settings first). This is a guard, not multi-mess
support — a mess switcher is still the real fix.

### 24.5 Not done from the ranking, and why

| Item | Blocked on |
|---|---|
| Verify `005`/`006` against a real Supabase project | Needs a Supabase account/project or a live session — cannot be created from here. |
| Billing provider (bKash/SSLCommerz or Stripe) | Price and the WhatsApp contact are live (§26.3); only the checkout needs a provider account + keys + a webhook endpoint. The client hole is already closed (§22), so this is additive. |
| Web Push reminders | Needs VAPID keys and a scheduled Edge Function deploy. |
| Per-member payment slips, cycle close-out assistant | Not started; the transfer plan covers the main "who pays whom" need first. |
| Error reporting / analytics | Vendor-free crash log is live (§26.4). Product analytics still needs a provider. |
| pgTAP suite, isolated staging project | Needs a local/CI Postgres and a second Supabase project. |

**Verified for this pass:** typecheck pass; `bun test` 42 pass / 0 fail across 6 files; build pass with the chunk table above; Settlement transfer card and the Bangla copy checked in the browser at 360 px (no horizontal overflow, `Nayeem Chowdhury → Rakib Hasan ৳1,838.56` rendered from the live demo data). The first-run checklist was exercised through its unit tests, not visually, because the seeded demo mess already has every step complete.

---

## 25. Daily-flow pass: batch meals, close-out review, focus trap (24 Nov 2026)

### 25.1 Copy previous day and the week strip

Logging meals was the most repeated task in the app: every member, every day, four steppers each, one write per tap. The Meal tab now has two additions:

1. **Copy previous day** builds one row per active member from the day before and saves them in a single call. It only fills members who have **nothing** logged on the selected day, so an existing edit is never overwritten; the button disables when the day is locked or there is nothing left to copy. The toast names the source date and how many mates were filled.
2. **Week at a glance** under the date toolbar shows Sunday→Saturday totals for the selected week; tapping a day selects it. It uses the same cycle data, so days outside the cycle simply show no total.

New backend method `setDayMeals(rows: DayMealInput[])`:

- **Live** — one `upsert` on `daily_meals` with `onConflict: 'cycle_id,user_id,date'`. The meal-lock trigger still evaluates every row, so a member cannot use it to rewrite a locked day.
- **Demo** — the same merge into the local state.
- **Offline** — queued as the `setDayMeals` outbox operation and applied optimistically like `setMeal`.

Why a batch method rather than a client loop: five members × four fields is twenty round trips, which reads as a frozen button on a phone. This is one request.

### 25.2 Close-out review

Closing a month is final — the DB blocks every meal, bazar, utility and deposit write afterwards — but it used to be a one-line “Close” button with no checks. Managers now press **Review & close** on any open cycle, which opens a sheet with:

- a four-figure summary (meal rate, total meals, approved bazar, deposits collected)
- warnings that should be fixed first: pending bazar that would be excluded, a month with no meals, no deposits
- informational lines: missing utilities, members who still owe (carried forward), members in credit, and the number of payments the settle-up plan needs
- the lock note, then **Close month**

`src/lib/closeOut.ts → closeOutReview(ws, cycle, settlement)` is pure and covered by six tests in `tests/closeOut.test.ts`. Warnings mark the review as not ready; dues and credit do not, because carrying a balance is normal at month end.

### 25.3 Modal focus trap

`Modal` now moves focus into the sheet when it opens, keeps Tab/Shift+Tab inside it, and returns focus to the trigger on close. Escape and the body scroll lock are unchanged, but the effect now runs only when `open` changes (the close callback is held in a ref), so re-renders no longer re-run the body-lock work.

### 25.4 Verified for this pass

- `npm run typecheck` — pass.
- `bun test` — **48 pass / 0 fail across 7 files** (136 expects). New file: `tests/closeOut.test.ts`.
- `npm run build` — pass. Entry `index` grew from 138.8 kB to **143.6 kB (44.7 kB gzip)** for the new UI and close-out logic; the vendor and lazy chunks are unchanged, so the previous chunk warning does not return.

**Checked in the demo build at 360 px** (Chromium, `VITE_SUPABASE_URL= VITE_SUPABASE_PUBLISHABLE_KEY= npx vite --port 5274`): the week strip renders Sunday→Saturday totals and selects a day; **Copy previous day** filled 2026-11-25 from the 24th (5 mates, 14 meals) in one call, updated the week strip and showed the toast; the close-out sheet for November opened with the four summary figures, the pending-bazar warning, dues/credit and transfer count, focus landed inside the dialog, and the document did not scroll sideways. The dialog closed on Escape and returned focus to the page.

**Not verified:** no live Supabase session was available, so the batch `upsert` and its RLS/trigger behaviour have only been exercised against the demo backend, and nothing has been checked on a physical phone.

---

## 26. Governance, payment requests, manual billing and a vendor-free error log (24 Nov 2026)

This pass implements the mess's own rules instead of leaving them to whoever remembers them. Everything is enforced in Postgres (`007_governance.sql`), mirrored in the demo backend, and the screens only offer the actions the rules allow.

### 26.1 Leaving, deletion and removal

| Situation | Rule now | Where |
|---|---|---|
| A member wants to leave | They send a **leave request**. An admin approves (membership becomes `left`) or rejects it. | Mess Hub → Council, `create_member_request` / `decide_member_request` |
| The admin never decides | The member may **leave without waiting**. The request becomes `auto_left`; the membership becomes `left`; nothing is deleted. | `leave_mess_override()` |
| The member changes their mind | They can withdraw the request while it is pending. | `withdraw_member_request()` |
| A member wants to delete their account | They request deletion, admin approves the leave, and only then can they delete it. Their profile is **anonymised** (`full_name = 'Former member'`, email/photo cleared, `deleted_at` set), never hard-deleted, because meals, bazar and deposits still point at it. | `delete_my_account()`; the button lives on the onboarding screen, which is what they see once they have left |
| An admin wants to remove someone | They must open a **removal poll**. 80% of active members must vote. Majority for removal → member removed **and banned** from rejoining. Majority against → the admin may still remove them, but they **can rejoin** with the invite code. A tie decides nothing. | `create_governance_poll('member_removal')`, `apply_poll_result()` |
| `leave_mess()` / `remove_mess_member()` are called directly | Both now raise a clear error pointing at the request/poll flow, so old code cannot bypass the rules. | same migration |

The member's complete accounting can be exported at any point from the request row or the removal poll (`downloadMemberStatement` → one CSV with per-cycle settlement, every meal, every bazar entry and every deposit). That is the "admin can export it and send it or download it" part of the rule; nothing has to be exported *before* the member leaves for the records to stay correct.

### 26.2 The manager and the money

- The manager is **elected by the same 80% quorum** (`create_governance_poll('manager_selection')`). Candidates default to every active member; the admin can deselect. Applying the result (`apply_poll_result`) closes the previous `manager_terms` row, gives the winner the `manager` role, demotes other managers, and opens a new term. Hub → Council shows who the manager is and since when.
- A member's payment is a **request**: Meals & Bazar → Deposits now says *Send to manager* for non-managers. It creates a `deposit_requests` row and does **not** affect the meal rate or balances. The manager sees *Payments waiting for the manager* and approves or declines; only approval inserts the real `member_deposits` row. Managers and admins keep the direct "record a deposit" form for cash they collected themselves.
- Requests can be cancelled by the member while pending; closed cycles reject them.

### 26.3 Billing: price shown, activation by WhatsApp

There is still no payment gateway, so Pro is sold as follows:

- The upgrade sheet shows **৳199 / month** and the contact number **01797989412 (WhatsApp)**. The button opens `wa.me/8801797989412` with a prefilled message that includes the mess name, invite code and price.
- Gateway settings exist but are **hidden and disabled** in `src/lib/billing.ts` (`gateways.enabled: false`, plus empty `bkash` and `stripe` blocks). Nothing renders them. When a gateway is available: fill the block, flip the flag, and add the checkout branch to the upgrade sheet. The entitlement is already server-only (`006`), so no client change can grant Pro.

### 26.4 Vendor-free error reporting

`client_errors` is a plain table in the project's own database. `src/lib/telemetry.ts` installs `window.onerror` and `unhandledrejection` handlers (`main.tsx`) and `ErrorBoundary` reports React crashes. It stores message, stack, route, user agent, app version, user id and mess id — no form values or tokens — with at most five reports per session and one per unique message. Admins get **Settings → App errors → Load recent errors**, reading the last 20 rows for their mess. Reporting is best-effort and silently no-ops without Supabase credentials.

### 26.5 Security changes worth knowing

- `mess_members` no longer has direct client `insert`/`update`/`delete` policies. Every membership change goes through a `SECURITY DEFINER` function, otherwise an admin (or a banned member) could sidestep the poll and request rules with a hand-written API call.
- Direct poll inserts are limited to `kind = 'general'`; governance polls are created by the RPC. Governance polls cannot be deleted before their result is applied.
- New tables are read-only to clients: `member_requests`, `mess_bans`, `manager_terms`, `deposit_requests`. Writes happen only inside those functions.
- `007` adds the new tables to the Realtime publication (same pattern as `005`).

### 26.6 Setup and verification

**Required once, in the Supabase SQL editor:** run `supabase/migrations/007_governance.sql` after `001`–`006`. The app degrades rather than crashing on a project without it (the extra queries are ignored and governance writes fail with the DB's message), but none of §26.1–26.2 works until it is applied.

- `npm run typecheck` — pass.
- `bun test` — **67 pass / 0 fail across 8 files** (166 expects). New file `tests/governance.test.ts` covers quorum maths, majority/ban/tie verdicts, election winners, request helpers and manager terms.
- `npm run build` — pass; the Hub chunk grows to 43.2 kB (10.9 kB gzip) for the Council tab.

**Checked in the demo build at 360 px:** the Council tab shows the elected manager with their term start, the pending leave request, the 80%-quorum reminder and the per-member removal buttons; approving the request marked the member `left`, removed them from the removal list and kept the request in history with an export button; a removal poll was created for Rakib and rendered "0/4 voted · 4 needed" with both options and an export link; the deposit tab showed Tanvir's ৳2,000 payment as *waiting for the manager*, and approving it added the deposit (৳25,000 → ৳27,000) and cleared the card.

**Not verified here:** no live Supabase session was available, so the `007` functions, RLS changes and Realtime additions have only been exercised against the demo backend — they must be tried with two real accounts after the migration (see the checklist in the handoff message). The owner ran `005` and `006` on 24 Nov 2026; I could not independently confirm the publication/trigger state from this machine.

## 27. One account, many messes: per-mess identity, lasting history and settlements (25 Nov 2026)

The owner's policy, now enforced in the database rather than described in the UI:

1. A person has **one account** and **one identity per mess**. `mess_members.display_name` / `avatar_url` override the profile for that mess only, so a new mess sees a clean name instead of inheriting an old nickname. Set it in **Mess Hub → Settings → Your name in this mess**; the RPC is `set_member_identity()`, which only lets a person rename themselves.
2. **Leaving deletes nothing.** The membership row turns `left`; every meal, bazar entry and deposit stays with the mess, and the member keeps read access to their own rows. Accounting is never detached from the person who created it.
3. **Each side sees only its own books.** The new mess sees the person, never the old mess's figures. The old mess keeps its rows and can export the member's statement. The member sees all their months in **Mess Hub → My ledger** (and on the join-a-mess screen after leaving).
4. **A closed month never changes.** A late payment is recorded in `dues_settlements` *beside* the month: the member sends it with proof, the manager approves it (or records cash received), and the ledger's outstanding balance falls while the month's rate, utilities and totals stay byte-identical.
5. **Money rows are never deleted.** `member_deposits` and `bazar_expenses` lost their delete policies; the manager voids a row with a reason (`void_deposit`, `void_bazar_expense`), and the amount, the reason and the name of whoever voided it stay on the record. `enforce_open_cycle()` allows exactly one update shape on a closed month — stamping a void — and refuses anything else.

### 27.1 Schema and rules (`supabase/migrations/008_ledger.sql`)

- `mess_members.display_name`, `mess_members.avatar_url`.
- `member_deposits` / `bazar_expenses`: `voided_at`, `voided_by`, `void_reason`; delete policies dropped (`deposits_delete`, `bazar_delete`).
- New table `dues_settlements` (`direction` `member_to_mess` / `mess_to_member`, `status` `pending`/`approved`/`rejected`/`cancelled`, method/reference/proof, requested_by/decided_by/decided_at/decision_note). RLS: the member sees their own rows, the mess's admin/manager sees the mess's rows; no client insert/update/delete.
- RPCs: `set_member_identity`, `void_deposit`, `void_bazar_expense`, `request_settlement`, `record_settlement`, `decide_settlement`, `cancel_settlement`, `my_ledger`.
- `my_ledger()` is `SECURITY DEFINER` and filters every aggregate by `auth.uid()`. It returns one row per month per mess: meals, meal cost, utility share, payable, non-void deposits, approved bazar paid, settlements in/out and `outstanding` (positive = the member owes). Computing the month's rate needs mess-wide totals, so this is the only way a former member can read their own line without seeing anybody else's.
- New read policies keep history readable after leaving: own rows on `daily_meals` / `member_deposits` / `bazar_expenses`, own `mess_members` row, and `messes` / `monthly_cycles` where a membership row exists (`is_mess_alumnus`). `profiles_select` now requires *active* co-membership, so past mates keep the accounting but no longer see an ex-member's email.
- `dues_settlements` joins the Realtime publication.

### 27.2 App

- `src/lib/ledger.ts` (pure): `memberName` / `memberAvatar` (per-mess first, profile fallback), `outstandingOf`, `ledgerTotals`, `pendingSettlements`, `openSettlementFor`, `suggestedSettlement`, `isVoided`.
- `computeSettlement` ignores voided deposits and bazar rows, so a void instantly leaves the rate, the totals and every balance.
- **My ledger** (`src/components/LedgerPanel.tsx`): Hub tab and onboarding card. Months grouped per mess with payable / paid / settled / outstanding, a total, and **Settle** on a closed month with an open balance.
- **Late payments & refunds** (`src/components/SettlementCard.tsx`) in Meals & Bazar → Deposits: pending requests with approve/reject, plus a form for the manager to record money already held (member picker includes former members).
- `Backend` gained `setMemberIdentity`, `loadLedger`, `requestSettlement`, `recordSettlement`, `decideSettlement`, `cancelSettlement`, `voidDeposit`, `voidBazar`; `deleteDeposit`/`deleteBazar`/`deleteAccount` are gone (the offline outbox queues `voidBazar`/`voidDeposit` with their reason). Both backends implement the same rules; the demo mirrors the SQL.
- The "Delete account" button and its RPC call are removed from the UI. Its `delete_my_account()` function stays in `007` for compatibility but nothing calls it: leaving plus a lasting ledger covers the need, and true identity deletion would need the service role.

### 27.3 Setup, verification and limits

**Required once, in the Supabase SQL editor:** run `supabase/migrations/008_ledger.sql` after `007_governance.sql`. Until then the new queries fail quietly (the ledger is empty, void/settle writes return the DB's error), but the rest of the app behaves as before.

- `npm run typecheck` — pass.
- `bun test` — **78 pass / 0 fail across 9 files** (197 expects); new `tests/ledger.test.ts` covers per-mess names, outstanding arithmetic, totals, one-open-request-per-month and the void rules inside `computeSettlement`. `tests/outbox.test.ts` now asserts that a void keeps the row with its reason instead of removing it.
- `npm run build` — pass.

**Checked in the demo build:** My ledger rendered both seeded months with their own payable/paid/outstanding; a ৳150 manager payment recorded from the Deposits tab appeared under *Recently settled* and moved October's outstanding by exactly ৳150 with the month's rate unchanged; voiding a ৳6,000 deposit kept the row on screen marked **Voided** with the typed reason while the month's paid total dropped to ৳0. (The void test was run on an open month; the SQL allows a void on a closed one.)

**Not verified here:** there is no live Supabase session on this machine, so the `008` policies, RPCs (`my_ledger`, settlements, voids) and the Realtime channel have only run against the demo backend. They need one two-account check after the migration: member leaves, opens My ledger, settles a closed month, manager approves, and the old month's figures do not move. A void on a closed month should succeed; any other edit must be refused.

## 28. Truth pass: settlements, settle-up copy, history, no fake ads, standing plan

The audit's five trust findings are fixed. Nothing here needs a new migration except where noted; the app is otherwise unchanged in what it stores.

### 28.1 A settlement now moves the balance

- `computeSettlement` reads `workspace.settlements`, keeps only `status = 'approved'` rows for the selected cycle, and adds them to the balance:
  `balance = deposits + settledIn − settledOut + carriedBalance − payable`.
- `MemberSettlement` gained `settledIn` / `settledOut`; `Settlement` gained `totalSettledIn` / `totalSettledOut`.
- Because `carriedBalances` is built from `computeSettlement`, a late payment recorded against a **closed** month now also lowers what is carried into the next month. Before this, a settled due was still shown — and re-carried — as due.
- Pending and rejected requests are never money. The month's own figures (rate, totals, utilities) still never change.

### 28.2 Settle-up says what is actually true

`settleUpState(settlement)` returns one of four states, and the settlement page prints the matching sentence:

| state | when | copy |
|---|---|---|
| `transfers` | at least one member in credit and one in debt | "N payment(s) clear the month" |
| `owed_to_mess` | nobody has credit, members still owe | "Members owe the mess ৳X" |
| `mess_owes_members` | deposits ahead of spending | "The mess owes members ৳X" |
| `settled` | every balance is zero | "Everyone is settled up" |

"No transfers needed" used to be printed for all of the middle two cases, which is how a mess with ৳4,730 of dues told its manager everyone was square. Approved late payments are now also listed in the settlement card ("৳X of approved late payments is already counted").

### 28.3 The ledger is never behind a paywall

`Dashboard` no longer slices the month selector at two, and there is no `(Pro)` lock: every month a member can see is open to them. The Pro sheet no longer claims "unlimited historical archives".

### 28.4 Placeholder monetisation removed

- `BannerAdSlot` ("Banner slot · AdSense / AdMob ready") is deleted, along with its dashboard placement and the free/Pro ad footer.
- The five-second "rewarded ad" modal is deleted from `Monetization.tsx`. `showAd` / `openReward` are gone from the context; only `isPro` and `openUpgrade` remain.
- The branded month-end PDF is free for every mess — no ad gate, no "AD" badge.
- Challenge rooms open directly. Premium avatar frames are the one real Pro perk, and a free mess gets the upgrade sheet instead of a fake video slot.

### 28.5 Meal cut-off and a standing plan

- The cut-off already lived in Postgres (`meal_lock_hour`, `enforce_meal_lock()`); the Meals page now also states the pass-time and blocks member edits through `isMealLocked`, and the standing-plan card repeats it (`meals.standingLocked`).
- **Standing plan** (`src/lib/standingPlan.ts`, `src/components/StandingPlan.tsx`): per person **per mess**, stored in `localStorage` under `mm.standing.v1`. The card sits at the top of the Meal grid with breakfast/lunch/dinner steppers, an on/off switch and **Fill today**.
- `StandingPlanAutoApply` is mounted in `AppLayout`, so it runs on any page, not just Meals. It fills **the signed-in member's own meals for today, once a day**, and only when that day has no figures yet (`shouldFill`). It never touches a mate's row, never a locked/closed day, and never overwrites an existing log — the worst case is saving four taps.
- Reminders now go through the service worker (`src/lib/notify.ts` → `registration.showNotification`), so a notification survives a tab switch; `public/sw.js` gained a `notificationclick` handler that focuses the app or opens it. This is **not** Web Push: nothing is delivered while the app is closed, and the UI copy says "nudge you once a day when you open the app". True background push needs a VAPID key pair plus a server-side send step (Supabase edge function + `push_subscriptions` table), which is not in this pass.

### 28.6 Verification

- `npm run typecheck` — pass.
- `bun test` — **91 pass / 0 fail across 10 files** (224 expects). `tests/calc.test.ts` gained `approved settlements` (a late payment lowers the month and the carry-forward; a pending one does not; a refund raises the due) and `settleUpState` (all four states). `tests/standingPlan.test.ts` covers the once-a-day rule, the empty plan and that zeros are never written.
- `npm run build` — pass.
- Checked on the live dev server (signed in against the real Supabase project): the settlement page, the dashboard month picker and the Meals page.

**Still open at the end of this pass:** the items now listed in §29.9. A settlement approved by a *second* account has still not been exercised end to end — only one account is available on this machine.

---

## 29. Second audit pass — adoption, trust and Bangla (25 November 2026)

This pass implements the rest of the audit: everything that did not need a vendor decision or a credential. `supabase/migrations/009_trust_and_adoption.sql` is new and **must be run** for join approval, bazar receipts, voidable utilities, Pro expiry and push subscriptions. Every client change degrades gracefully on a project that has not run it.

### 29.1 Localisation is complete (F10)

`src/lib/format.ts` now reads the same language store as the dictionary:

| Function | Bangla behaviour |
|---|---|
| `money` / `formatMeals` / `compactMoney` | Bengali digits (৳১,২৩৪.৫০), same value |
| `monthTitle` / `shortDate` / `weekdayShort` | Bengali month and weekday names (নভেম্বর ২০২৬, ২৫ নভে, বুধ) |
| `relativeDay` / `timeAgo` / `clockTime` | আজ / আগামীকাল / গতকাল, “২ ঘণ্টা আগে”, “রাত ৯:৩০” |
| `translate()` | numeric placeholders localise automatically (`{count}` → ২) |

`todayISO()` is now the **Dhaka** calendar date (`Intl` with `timeZone: 'Asia/Dhaka'`), and `isMealLocked` uses the Dhaka hour. `009` also changes the SQL defaults for `paid_date` / `expense_date` to Dhaka, so a payment recorded at 00:30 no longer lands on the previous day (F20).

### 29.2 Dark mode (F11)

- `tailwind.config.js` uses `darkMode: 'class'`; `src/lib/theme.ts` stores `light | dark | system` under `mm_theme_v1`, applies `.dark` on `<html>` before the first paint (`initTheme()` in `main.tsx`), and listens for OS changes while on `system`.
- `index.css` remaps the small set of surface/text/border utilities the app already uses, plus the tinted alert surfaces, so every screen (including the auth hero and print preview) has a dark equivalent without a second palette.
- `ThemeToggle` sits in the desktop sidebar and the phone header; **Mess Hub → Settings** has System / Light / Dark.

### 29.3 Join approval (F12)

- New `join_requests` table (RLS: own requests or the mess admin) and two RPCs: `request_join_mess(code, note)` and `decide_join_request(request, approve)`.
- A code now opens a **pending request**; only an admin can add the member. Five requests per hour per account, one pending request per person per mess, and the existing ban list still blocks a removed member.
- `joinMess()` still falls back to the old `join_mess` RPC on a pre-009 database, so the app is not broken while the migration is pending.
- Pending requests appear in **Hub → Settings → Join requests**, with the requester’s name and email.

### 29.4 Bazar receipts and itemised lists (F13)

`bazar_expenses` gained `items_json` and `proof_path`. The bazar form accepts a receipt photo (same private `deposit-proofs` bucket, 2 MB limit) and one item per line; the list renders as chips on the expense and the receipt opens through a one-hour signed URL. `addBazar()` retries without the new columns on a pre-009 database.

### 29.5 Utilities are voided, not deleted (F14)

- `fixed_utilities` gained `voided_at` / `voided_by` / `void_reason`; the delete policy is dropped so no client can make a shared cost vanish.
- `void_utility(id, reason)` keeps the row, the amount and the reason; `computeSettlement` excludes voided utilities from the split. The UI shows the voided row struck through with its reason.
- The native `window.prompt` is gone (F15): bazar, deposits and utilities all use the app’s `Modal` with a required reason (`VoidModal` in `MealsBazar.tsx`).

### 29.6 Offline queue covers money (F5)

`src/lib/outbox.ts` now queues `requestSettlement`, `recordSettlement`, `decideSettlement`, `cancelSettlement`, `requestDeposit`, `decideDepositRequest`, `cancelDepositRequest` and `voidUtility`. Queued operations are applied optimistically to the cached workspace, so a manager on a weak connection sees the pending settlement or void immediately instead of a generic failure.

### 29.7 Recovery, duplicate accounts and legal pages (F19, F6, F26)

- `ErrorBoundary` gained a `compact` route mode keyed by `location.pathname`; a crash in Arena or a game now leaves the sidebar, bottom bar and toasts alive, with Try again / Reload.
- `src/lib/identity.ts` + a Hub warning for admins: two active members whose names match after honorifics (`Md.`, `Mohammad`, …) or whose email/photo match are flagged as “two accounts may be the same person”. Nothing is merged automatically — the admin removes one membership and every past month keeps its figures.
- `/privacy` and `/terms` are real routes outside the auth gate, in English and Bangla, linked from the sign-in screen, the Hub account card and the Pro sheet.

### 29.8 Pro expiry and push plumbing (F22, F7, F24)

- `messes` gained `pro_until`, `pro_plan`, `pro_reference`; the Pro card shows “Pro until …” when a date is recorded. The export is still free; a Pro mess only gets the Pro footer.
- **Web Push is now implemented, not just described**: `push_subscriptions` (owner-only RLS), `src/lib/push.ts` (VAPID public key from `VITE_VAPID_PUBLIC_KEY`, subscribe/unsubscribe, store per account + mess), a `push` handler in `public/sw.js`, and `supabase/functions/send-push/index.ts` (Deno, `web-push`, removes 404/410 subscriptions). To turn it on: set `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` as Edge Function secrets, add the public key as `VITE_VAPID_PUBLIC_KEY`, deploy the function and call it on a schedule. Without the key the reminder centre keeps the on-device notifications and says so.
- Install icons: `public/icon.svg` and `public/icon-maskable.svg` (safe-zone art) join the existing PNG in the manifest.

### 29.9 Bangla PDF (F27)

`src/lib/pdf.ts` keeps the vector jsPDF path for Latin-only statements. When the UI is Bangla or any name contains Bengali, it draws the statement on a 1240×1754 canvas (the browser shapes conjuncts correctly), paginates the table, and embeds each page as an image in the PDF. `৳`, Bengali names and month labels render; the vector path never had the glyphs.

### 29.10 Verification and what is still open

- `npm run typecheck` — pass.
- `bun test` — **103 pass / 0 fail across 12 files** (251 expects). New: `tests/format.test.ts` (Bengali digits/months/relative dates, Dhaka date maths) and `tests/identity.test.ts` (honorifics, false positives, shared email); `tests/outbox.test.ts` covers queued settlement + void.
- `npm run build` — pass.
- **Not verified here:** migration `009` has not been run against the live project (no SQL credentials on this machine), so join approval, receipts, utility voiding and push storage are untested end to end; the push function has never been deployed and no VAPID pair exists; the canvas PDF was built but not opened on a Bangla statement; dark mode was checked by build/CSS inspection, not on a phone.
- **Still needs a decision or a vendor:** price change (F21 — the audit suggests free core + ৳499/year per mess); phone/SMS OTP (F9 — needs an SMS provider); server-side `cycle_summary` and incremental realtime (F16/F17); ESLint + dependency audit in CI (F18); an admin console that can grant/expire Pro without SQL (F23, partially covered by the new expiry field); a separate marketing landing page (F25).

> **Superseded by §30:** F16/F17, F18, F23 and F25 were implemented in the next pass.

---

## 30. Third pass — scale, support, acquisition (26 November 2026)

**`supabase/migrations/010_scale_and_support.sql` is new and must be run** after 009. It adds indexes, server-side cycle totals, the platform-admin console and the push delivery log. Every client path degrades safely until it is applied.

### 30.1 Server totals and indexes (F16, partial)

- `cycle_totals(cycle)` returns meals, meal rate, approved bazar, pending bazar, utilities, deposits and active members for one month, using the same filters as `calc.ts` (approved + non-voided bazar, non-voided utilities/deposits). Access is checked against active membership.
- The dashboard uses these values when the RPC is available and falls back to `computeSettlement` on a pre-010 database. Per-member money, carried credit and the transfer plan still come from the client calculation, so there is **one** implementation of the settlement rules. A full server-side settlement is deliberately not duplicated.
- Indexes cover the cycle-scoped reads (`daily_meals`, `bazar_expenses`, `fixed_utilities`, `member_deposits`, `dues_settlements`), plus messages, cycles, join requests and push subscriptions.

### 30.2 Incremental realtime (F17, partial)

- `Backend.subscribe` now reports `{ table, eventType, row, oldRow }` instead of a bare “something changed”.
- Chat (`mess_messages`) and meals (`daily_meals`) are merged into the workspace as rows arrive, so the two noisiest tables no longer trigger a full refetch. Deletes are applied by id.
- Every other table still takes the 600 ms debounced full reload. A hidden tab marks itself dirty and reloads once on `visibilitychange`, instead of fetching in the background.

### 30.3 Push reminders (F7 activation)

- `send-push` now requires `Authorization: Bearer $PUSH_TRIGGER_SECRET`; before this, anyone with the function URL could push to every stored subscription.
- `mode: "reminders"` finds unlogged meals for today, pending bazar approvals for managers, and tomorrow’s bazar duty. `push_deliveries` makes each reminder once per person per kind per Dhaka day, so a cron retry cannot spam.
- `.github/workflows/push-reminders.yml` calls it at 07:30 and 21:00 Dhaka when `SUPABASE_URL` and `PUSH_TRIGGER_SECRET` exist as repository secrets. Setup is in `supabase/functions/send-push/README.md`.

### 30.4 Support console (F23)

- `platform_admins` is separate from mess roles: a mess admin cannot grant themselves Pro, and support cannot read a mess’s books. `support_overview()` returns only mess metadata, member counts and the last 25 client errors; `admin_set_pro()` grants, renews or revokes Pro with a plan and reference.
- The page is `#/support`, linked from Hub → Account only when `is_platform_admin()` is true. Seed the first admin once:

  ```sql
  insert into public.platform_admins (user_id, note)
  select id, 'owner' from public.profiles where email = 'you@example.com'
  on conflict (user_id) do nothing;
  ```

### 30.5 Landing page and sign-in route (F25)

- Signed-out visitors now land on `src/pages/Landing.tsx` at `/`: bilingual hero, feature grid, how-it-works, trust section, current pricing and FAQ. Sign-in is `/signin`; the auth screen links back home.
- Section navigation uses buttons and `scrollIntoView`, not `href="#features"`, because a hash link would replace the HashRouter route.
- Pricing copy was **not** changed: free core plus Pro at ৳199/month arranged on WhatsApp. F21 remains a business decision.

### 30.6 Toolchain and CI (F18)

- ESLint 10 flat config (`eslint.config.js`) with TypeScript, React hooks and fast-refresh rules. `npm run lint` passes with two fast-refresh warnings (context/provider files export a hook beside a component).
- CI now runs lint, typecheck, tests, build and `bun audit --audit-level=high`.
- `react-router-dom` 7.18 removed the open-redirect/deserialisation advisories; Vite 7 and `@vitejs/plugin-react` 5 removed the dev-server advisory. `bun audit` is clean (308 packages).

### 30.7 Verification

- `npm run typecheck` — pass.
- `npm run lint` — pass (0 errors, 2 warnings).
- `bun test` — **103 pass / 0 fail across 12 files** (251 expects). No new pure logic was added that warranted a separate test file.
- `npm run build` — pass on Vite 7.
- `bun audit --audit-level=high` — clean.
- Browser checks on the local server: landing page in English; Bangla switch; `/signin`; demo sign-in; support console loaded; Pro grant showed “Pro until …”, enabled Revoke and persisted; Hub Settings exposed the support link and theme controls; dashboard rendered with the server totals path (367 meals, ৳47.68 rate at the time of the check).

### 30.8 Still open

- **Run migration 010** before deploying this client; the dashboard, support console and push de-duplication rely on it (all have fallbacks, but the features stay off).
- **Push delivery is still not exercised**: no VAPID pair, function deployment, secrets or repository secrets exist here. The GitHub workflow exits cleanly until they do.
- **Two-account acceptance test** (join approval, settlement decision) is still not possible on this machine.
- **Full server-side settlement** (carried balances, per-member money) is still client-side by design; only headline totals moved to SQL.
- **F9 phone OTP** needs an SMS vendor. **F21 pricing** needs the owner’s decision. **F6 account merge** remains detection-only; merging history needs a designed flow.

---

## 31. Arena games — Hand Cricket and Mess Ludo (28 November 2026)

**`supabase/migrations/011_games.sql` is new and must be run** after 010. Until it is, the two new rooms cannot be created (the `game_type` check rejects them, and the Arena now shows the translated “migration 011” note instead of the raw constraint text) and Ludo rolls and moves locally with an on-screen “not server-verified” label; the existing chess and dice paths are unaffected.

### 31.1 Server-side dice and moves

- `game_roll(room)` is the only producer of a Ludo die. It locks the row, checks active membership, checks `state_json.turn` against the caller (an empty seat is a bot, so any member may roll for it), refuses a roll while an unplayed die is waiting, rolls `1 + floor(random() * 6)`, appends `{seq, seat, dice, by, at}` to `state_json.rolls`, and returns the new state. A browser cannot choose its own number.
- `game_move(room, token)` is the only way a Ludo board changes. It locks the row, checks membership and the turn (an empty seat is a bot, so any member may move for it), requires a waiting die, and validates the token: in the yard it needs a six, on the track it must not overshoot 56. It resolves the capture (same track square, not a safe square, not a partner), keeps the turn on a six, and — when all four of a seat's tokens reach 56 — writes `phase = finished`, `winnerSeat` and `winnerTeam` itself.
- `game_pass(room)` only works when the waiting die genuinely has no legal move, so a player cannot skip a bad turn.
- `game_rooms_guard_ludo` is a `before insert or update` trigger. A browser may not change a Ludo room's `state_json`, `status`, `winner_user_id` or `points_awarded`, and may not switch the room's game; a new Ludo board must arrive empty (four seats, sixteen tokens in the yard, no roll log, not finished). The RPCs mark their transaction with `set_config('mm.game_rpc','on',true)`, which is the only way through. `auth.uid()` is null for the service role and the SQL editor, so an operator can still repair a room.
- `game_finish(room, winner)` closes the room and pays +25 guild points / +10 XP in the same locked statement, once. For Ludo the claimed winner must own the seat the server recorded as `winnerSeat`, all four of that seat's tokens must be home, and at least eight server rolls must exist. A drawn Hand Cricket still closes the room and pays nobody; Ludo has no draw.
- `award_game_win` was hardened: it used to pay for any room a member could see, so a member could create an empty room and award themselves. It now requires a finished room with a winner, a claim by that winner, and refuses Ludo outright — those wins are paid by `game_finish`.
- The old hole — a member PATCHing `state_json` to a finished board — is closed for Ludo. Hand Cricket still reports its own innings, so its finish is client-written; giving cricket the same server-side ball ledger is the remaining step and is not pretended here.

### 31.2 Rules engines (pure, tested)

- `src/lib/games/handCricket.ts` — 18-ball innings, same number is out, target chase, draw. `playBall` is pure and ignores out-of-range picks.
- `src/lib/games/ludo.ts` — 15×15 geometry (52-cell loop, four start squares, home columns, yards), partner teams 0 & 2 vs 1 & 3, six-to-enter, exact roll to finish, capture on unsafe squares only, extra roll on a six, bot move choice (capture, then furthest).
- `tests/handCricket.test.ts` (7) and `tests/ludo.test.ts` (13) cover geometry, turns, capture, partner immunity, safe squares, home/overshoot, win detection and the bot.

### 31.3 UI

- Arena → Games now shows four cards: Mess Chess, Dice Duel, Hand Cricket, Mess Ludo. New rooms go through a member picker (`duo` two-vs-two with partner seats, or `squad` one seat each); an unpicked seat is a bot.
- `GameRoomBar` is the shared strip (room code, status, sync) for the two new games.
- Hand Cricket is pass-the-phone with a 1–6 keypad and a bot opponent when a seat is empty. Ludo renders the 15×15 board with token dots, move buttons for each legal token, a pass button when a roll has no move, and the server/local die label.
- All new copy has EN and BN entries; the Ludo board uses theme-aware tints with `dark:` variants.

### 31.4 Verification

- `npm run typecheck` — pass.
- `npm run lint` — pass (0 errors, the same 2 fast-refresh warnings).
- `bun test` — **123 pass / 0 fail across 14 files** (20 new tests).
- `npm run build` — pass.
- The migration was executed against a real Postgres engine (PGlite) with a stub schema and **35 checks passed**: direct board/status/winner PATCHes are refused, a fresh board cannot be pre-cooked, the die is server-only and turn-bound, yard entry needs a six, another seat's token and out-of-turn moves are refused, passing with a legal move is refused, capture/safe-square/partner rules hold, four tokens home records the win, only the winning seat can claim, the points pay once, a finish with no recorded seat or a token short is refused, the legacy award door refuses Ludo, and a drawn Hand Cricket still closes without paying.
- Verified in the demo build at 360 px in dark mode and Bangla: both cards open, a Hand Cricket innings scores and ends, a Ludo room rolls through the room state and a token moves.

### 31.5 Still open

- **Run migration 011** before deploying; without it Ludo rooms are refused (with the translated notice) and the die and board are local.
- **Hand Cricket** moves are still client-reported; only Ludo is server-ruled end to end.
- **Guest join by room code** is not built yet, so the "a mate who is not a user can play one game" acquisition loop is still missing.
- **Housie, charades and pool/carrom** were deliberately not built in this pass; pool/carrom needs live physics and was ruled out.

---

## 32. Account sheet, guild looks and mess-vs-mess (28 November 2026)

**`supabase/migrations/012_guild_looks_and_challenges.sql` is new and must be run** after 011. Until it is, the guild vote panel shows the translated “migration 012” note and the challenge lobby stays empty; the client keeps working.

### 32.1 Account sheet on every screen

- The phone header and the desktop rail now open `AccountSheet` from the avatar, and from the guild name/banner card. The sheet has two tabs: **You** (account name, per-mess name, photo link, avatar frames and sign out) and **Guild** (banner, emblem, points, rank and the look vote).
- A dedicated sign-out button also sits directly in the phone header, so logout no longer requires finding the desktop rail. Both paths call the same `signOut()`.
- The per-mess name and photo still go through `set_member_identity`; the account name goes through `profiles`. Nothing new is written by the browser.

### 32.2 Guild appearance by member vote

- `guild_look_polls` holds 2–4 `{banner, emblem}` options and a close time; `guild_look_votes` holds one row per member (`unique (poll_id, user_id)`). RLS only lets members read them; inserts go through the RPCs.
- `guild_look_open(options, closes_at)` — any active member may open a vote. Banner ids are checked against the five presets and the emblem is capped at eight characters.
- `guild_look_vote(poll, option)` — one vote per member; re-voting replaces the previous choice; closed/applied votes refuse.
- `guild_look_apply(poll)` — any active member may apply the result once the vote has closed and at least 60% of active members voted. The winning index is derived in SQL (most votes, lowest index on a tie), so the browser cannot choose the look. The function is `SECURITY DEFINER`, so a plain member carries out the verdict without holding the `messes` update policy. Managers keep an instant-change shortcut in Arena, labelled as such.

### 32.3 Mess-vs-mess challenges

- `mess_challenges` stores both mess ids, both rosters (`[{user_id, name}]`), a six-character challenge code and the room id. `create_mess_challenge(invite_code, 'ludo', team)` refuses a team that is not exactly two distinct **active members of the caller's own mess**; `accept_mess_challenge(challenge, team)` applies the same rule to the challenged mess. Neither side can borrow a player.
- Accepting creates a real 2v2 Ludo room with seats `[challenger1, opponent1, challenger2, opponent2]`, names in `state_json.rosters`, and a `mm.game_rpc` trusted mark so the 011 Ludo guard accepts the insert. `game_room_player()` lets both messes roll/move/pass, and `game_finish` pays the winner's own mess instead of the room owner's mess.
- Arena → Games lists incoming/outgoing challenges with both rosters, accepts with a two-mate picker, declines, and opens the shared room. Because a challenge room is outside both workspaces' `games` query, the open board re-reads `my_challenges()` every 2.5 seconds, which also brings in the other mess's move. Open room rows also show the tagged players for cricket/Ludo (`With …`).

### 32.4 Verification

- `npm run typecheck` — pass.
- `npm run lint` — pass (0 errors, the same 2 fast-refresh warnings).
- `bun test` — 123 pass / 0 fail across 14 files.
- `npm run build` — pass.
- Migration 012 was executed against a real Postgres engine (PGlite) with a stub schema and **17 checks passed**: the file applies cleanly, a ballot opens, a non-preset banner is refused, re-voting replaces the earlier choice, a below-quorum apply is refused, a closed quorate vote applies the leading look, a member with no mess cannot open a vote, a challenge stores its roster, both create and accept refuse a borrowed player, a team cannot challenge its own code, the accepted board seats are `[challenger1, opponent1, challenger2, opponent2]`, both messes — and only those two — can reach the room, `my_challenges()` returns the room to both sides, and a non-winner cannot claim it.

### 32.5 Still open

- **Run migration 012** before the guild vote and challenge lobby work on the live project.
- **Real two-device test** of a challenge (create on one mess, accept on the other, play a full 2v2) is not done here; the demo build shows the flow against a scripted rival.
- Challenge rooms are Ludo only. Hand Cricket still reports its own innings, so a cross-mess cricket room would not be server-ruled yet.

---

## 33. Google Play launch (29 November 2026)

**`supabase/migrations/013_play_launch.sql` is new and must be run before deploying this build.** Until it is, terms acceptance falls back to device-local storage, and Pro requests, reports, blocks and self-service deletion show the database's “function not found” message. Nothing sold or paid exists in the app.

### 33.1 The Play blockers that were removed

- **Payments.** The ৳199 price, the WhatsApp purchase CTA and the whole “arrange Pro on WhatsApp” path are gone from the app, the landing page and the legal copy. Pro is free during launch; the sheet records a single `pro_requests` row per member and the team grants the entitlement in SQL. There is no card field, checkout, external payment link or price anywhere in the product.
- **Account deletion.** The account sheet has **Delete account** with confirmation. `delete_my_account()` now leaves every mess (promoting the earliest active member when the caller was the sole admin), withdraws pending requests, clears blocks and push subscriptions, anonymises the profile, deletes sessions/refresh tokens/OAuth identities, scrubs the auth email/metadata and bans the identity, then ends the session. The profile row stays as a tombstone so settled months and moderation records retain amounts without the person's name. `/delete-account` is a public page with in-app steps plus email and WhatsApp request channels.
- **User content.** Every chat message has a report action (spam, abuse, harassment, other) and a **Block author** action; blocked authors are filtered out of chat and can be unblocked from the account sheet. Mess admins get a **Reports** queue in Mess Hub with Remove message / Dismiss. Terms acceptance is required before a signed-in account reaches the workspace.
- **Reviewer access.** The live sign-in card has **Explore the demo — no account needed**, which switches to the seeded demo backend, auto-signs in and shows a persistent demo banner with an exit link. Play Console App access points at this.
- **Legal and data.** `/privacy` and `/terms` are full pages (controller, data types, processors, retention, deletion, children, liability, governing law) in EN/BN, 14 px body, 44 px links, reachable unsigned-in. The SPA rewrite makes the native URLs work; the manifest uses 512/192/maskable PNG icons generated from the bowl glyph; `vercel.json` adds security headers and immutable asset caching.
- **Security.** Migration 013 revokes anon access to `guild_leaderboard`, revokes the legacy `join_mess`, and restricts `client_errors` inserts to the signed-in author with length limits. The telemetry client no longer persists or refreshes a second session, removing the refresh-token race.

### 33.2 Verification

- `npm run typecheck` — pass.
- `npm run lint` — pass (0 errors, the same 2 fast-refresh warnings).
- `bun test` — 123 pass / 0 fail.
- `npm run build` — pass.
- Browser walk of the demo: Pro sheet shows “Free during launch” with no price and records a request; account sheet shows Delete account; chat Report/Block hides the author's messages; the admin queue removes the reported message and empties; `/privacy` renders 8 sections at 360 px with 14 px body, 44 px links and no horizontal overflow; `/terms` and `/delete-account` render; the consent gate accepts through the pre-migration fallback; one-tap demo entry works from the Supabase sign-in screen.
- Migration 013 was executed twice against PGlite (PostgreSQL 16) with a Supabase-like stub schema, then exercised: terms acceptance, one-request Pro idempotency, message/member reports, self-report refusal, block/unblock, admin report removal, and account deletion (replacement admin, withdrawn request, removed push subscription, erased sessions/refresh tokens/identities, scrubbed email, infinite ban). All 30 checks passed; the migration is idempotent.
- Not verified: the `.aab`, Play Console declarations and a signed-in production run of 013 (the SQL has not been applied to the live project here). See [`PLAY_RELEASE.md`](PLAY_RELEASE.md).

---

## 34. Owner console — announcements, events and moderation (29 November 2026)

**`supabase/migrations/014_platform_admin.sql` is new and must be run after 013.** It only adds platform tables and owner-only RPCs; every client path degrades to an empty feed until it runs.

### 34.1 What the owner can do

- `#/admin` is a private owner console, linked from Hub → Account only when `is_platform_admin()` is true. It has tabs for announcements, events, messes, reports, early-access requests and platform owners.
- Announcements (`platform_announcements`) have a title, body, audience (`everyone` / `admins` / one mess), a pinned flag and a published flag. Published rows appear on the dashboard feed for the matching audience.
- Events (`platform_events`) have a title, start/end, description, location, optional mess scope and a published flag. Upcoming published rows appear on the dashboard.
- Cross-mess moderation: `admin_resolve_report()` can remove a reported message or dismiss the report across any mess; `admin_set_pro_request()` grants or declines early-access requests; `admin_set_platform_admin()` adds or removes another owner (with a self-removal guard).
- The console reads aggregate counts and metadata only. It never exposes mess books, meals, deposits or other financial rows.

### 34.2 Setup

1. Run `014_platform_admin.sql` after 013.
2. Seed the owner (the migration also seeds `nexabir@gmail.com` when that profile exists):

   ```sql
   insert into public.platform_admins (user_id, note)
   select id, 'owner' from public.profiles where email = 'you@example.com'
   on conflict (user_id) do nothing;
   ```

3. Optional Web Push: `send-push` now accepts `mode: 'announcement'` and authenticates the caller's admin JWT against `platform_admins`. Deploy the function and set `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT`; announcements still publish in-app without it.
4. The console is reachable at `/#/admin`; `/support` remains as the older read-only overview.

### 34.3 Verification

- `npm run typecheck` — pass. `npm run lint` — 0 errors, the same 2 fast-refresh warnings.
- `bun test` — 123 pass / 0 fail. `npm run build` — pass. `bun audit --audit-level=high` — clean (315 packages).
- Migration 014 was executed twice against PGlite with a Supabase-like stub schema (22/22 checks): owner seeding, announcement/event validation, Pro grant, owner add/remove and self-removal guard, member denial, cross-mess report removal and idempotency.
- The demo console renders at `/#/admin`; the Dashboard feed is wired to `workspace.announcements` / `workspace.events`.
- Not verified: 014 against the live project, a real owner sign-in, and actual Web Push delivery (no VAPID pair or deployed function here).


## 35. Technical, brand and UI/UX audit (4 December 2026)

**Run `015_ledger_integrity.sql` after 014.** Until then, any member can still credit themselves a deposit, approve their own bazar, or forge guild points with a direct API call.

**Fixed in this pass**
- Security (015): the deposit, bazar, meal, mess and profile write holes above. Owner seeding now uses the verified auth email.
- Bug (015): 006's `protect_pro_flag()` read `new.is_pro_mess` on profile updates, and `new.is_pro` on mess updates. In PGlite this made every signed-in profile rename and guild banner change fail with `record "new" has no field`. It now compares through jsonb. Check the live project's `client_errors` for this message.
- Data: the workspace reads money tables page by page (PostgREST stops at 1000 rows), so carried balances can't come from a truncated ledger, and read errors now throw instead of passing silently.
- Reliability: telemetry trims to the database limits (`max - 1` plus the ellipsis). The service worker falls back to `index.html` only for page navigations, and a notification click opens its target URL. If a deploy removes a lazily loaded chunk, the app reloads once instead of showing the error screen.
- Performance: Landing and Legal are lazy-loaded, so the entry bundle drops from 460 KB to 347 KB (123 KB to 94 KB gzipped).
- Phone UX (360 px): the header no longer cuts the mess name down to "Chittag…". The redundant sign-out button is gone (it is in the account sheet). The guide, avatar and language controls are 44 px. "pts" is localised. Switching tabs scrolls to the top instead of keeping the previous page's scroll.
- Brand: removed the rename-script artefacts ("Invite your messguild", Legal's "your messguild"). "Squad" became "Guild" in the kickers and the tour. Bangla now spells অ্যারেনা and নিষ্পত্তি one way each. There is one support email (`SUPPORT_EMAIL`). The maskable icon coin is ৳ again. The dark theme-color matches the dark body. The OG alt text describes the real image. The chat footer no longer mentions "Postgres trigger".
- Settlement: each month is now split between that month's own roster (`cycleRoster()` in `calc.ts`), not today's member list. A member counts for a month if they have a meal, deposit, approved bazar or approved settlement in it, or if they are still active and had joined (Dhaka calendar) by that month. A newcomer no longer shares an earlier month's utilities. A member who left keeps their bill for the months they were in, including the month they left, instead of their meals going unbilled and their utility share moving onto everyone else. Their member statement export now shows real figures instead of zeros. Five tests in `tests/calc.test.ts` cover this.
- `send-push` must be deployed with `--no-verify-jwt`, because the cron bearer is not a JWT.
- UI UX Pro Max skill updated to upstream `49ae512`, in `.claude/skills/` (Claude Code) and `.agents/skills/`.

**Still open (needs a product decision or a bigger change)**
- ~~`game_rooms.winner_user_id` is still client-written.~~ Since 016 it no longer decides points: chess is re-checked on the board, Ludo/cricket/thief winners come from server-run state, and a client may only name itself as the chess winner.
- Granted Pro never expires on the client (`is_pro_mess` ignores `pro_until`).
- Realtime subscribes to the 014 tables on the shared channel. It may fail before 014 runs (unverified).
- Before 013, report, block and Pro requests show a raw "function not found" message.
- 412 uses of `text-[9–11px]` sit below the 12 px floor. Some toasts are still English-only.
- Domain: resolved — invites, OG tags, game links and the PDF/print footer all use `VITE_PUBLIC_ORIGIN` (`messguild.pages.dev`). Confirm the `support@messguild.app` inbox exists or set `VITE_SUPPORT_EMAIL`.
- 015 is verified only against PGlite (real Postgres engine, Supabase stub schema). All 15 migrations apply in order, 015 can be re-run safely, and 14 behaviour checks pass. Run it on staging before production.

## 36. Today card and the guild streak (4 December 2026)

This is the first step of the "game-night shell, ledger-grade core" direction: daily logging is the habit to build, so it now comes first on Home.

- **`src/components/TodayCard.tsx`** sits at the top of the Dashboard for the live month and shows:
  - the **guild streak**;
  - who hasn't logged yet, with a WhatsApp **Nudge**;
  - **your meals for today**, with the same steppers, steps and limits as the Meals grid, plus a lock countdown in Dhaka time;
  - **your balance in words** ("You owe ৳…", "The mess owes you ৳…", "You are all square"), linking to settlement.
- **The guild streak** (`src/lib/streak.ts`, `messStreak`) counts consecutive days on which every active member who had joined by that day has a meal row. A 0-meal row counts, and "Not eating today? Log 0" creates one. The streak belongs to the whole mess, so the pressure to log comes from mates, not from the app. `lockCountdown` gives the minutes left before the mess's lock hour. Both are covered by `tests/streak.test.ts`.
- **Dashboard chrome:** the all-caps "Live cycle" label, the "mess · month · invite code" line and the header Settlement button are gone. The mess name and code are in the header and guild sheet, and Settle is in the dock and rail. An archived month shows a pill instead.
- **`Stepper`:** its buttons no longer shrink below 44 px in narrow grids.
- **Next steps in this direction:** Mess Wrapped month-end share cards, quests built from chores with XP and titles, "Duel for duty" (a game decides tomorrow's bazar), then campus leagues, plus a quiet mode for managers who only want the ledger.

---

## 37. Fair play, two-phone games and Mess Thief (4 December 2026)

- **Why:** the audit found that points could be farmed (a bot match or a lone phone paid +25), any member could move both chess sides, and a one-phone Hand Cricket showed the batter's number to the bowler. Dice Duel was a pass-and-play game with no real opponent, so it was removed.
- **What changed:** migration 016 (see §10 item 16), chess seats, server-run Hand Cricket, and Mess Thief (চোর-পুলিশ), a 5–7 player hidden-role game in which every member plays on their own phone. The Arena lobby leads with Mess Thief, then Chess, Cricket and Ludo, and shows the fair-play rule with the wins left today.
- **Feel:** haptics (`buzz`) and the `WinBurst` celebration in every game. Mess Thief has a tap-to-reveal role card (so a neighbour cannot glance at it), a police notebook, a night/day table, a story log, and a host "move on" button after 90 s.
- **Demo:** the other demo members play Mess Thief and the second cricket seat as bots, and keep playing to the end if the demo player is knocked out. Demo payouts follow the same two-humans and five-a-day rules.
- **Verified:** typecheck, lint, 143 tests, audit and build pass. The demo was played in the browser at 360 px and on desktop, in English and Bangla, light and dark: a full Mess Thief game, a two-phone cricket match, and the chess side lock. 016 was verified on PGlite only; run it on staging before production.

---

## 38. New-month reminder and phone fixes from the live check (4 December 2026)

- **New-month reminder (Home):** when the calendar month (Dhaka time) is newer than the mess's latest month, Home shows "{month} has started". A manager gets an "Open {month}" button that goes to `/hub?tab=settings&focus=months`. Hub opens that tab, scrolls to the months box and highlights it. Opening the new month closes the old one for new entries (`createCycle`). Members are asked to remind their manager. The Today card stays hidden until the month is open, because it only shows for the current open month.
- **Hub deep link:** `/hub?tab=board|roster|council|ledger|settings` opens that tab.
- **Month picker default:** Hub → Settings now suggests the newest month that has no book yet. Before, it suggested last month, which usually already existed.
- **Phone fixes found while signed in to the live project:**
  - In the open game rooms list, long names no longer push "Open" and "Play →" off a 360 px screen, and a duo Ludo player is named once.
  - "Sync rooms", the month "View" button, Privacy and Terms, "Leave this mess", "Request account deletion" and the avatar-frame choices are at least 44 px tall on phones.
  - The noticeboard send button has an accessible name ("Send message").
- **Live database (read-only check):** migrations 013, 014 and 016 are applied. 015 was not checked, because that needs a write.

---

## 39. Games that fit the PC screen, chess vs bot, a Ludo you can follow (4 December 2026)

- **Why:** on a PC the games opened in a narrow sheet and the board did not fit. Ludo bot turns were invisible or stalled, and chess had no bot.
- **Game window:** `Modal` has a `game` prop. On phones it is full screen with safe areas; from `sm` it is a large window (`min(94dvh, 980px)` tall, up to 1280 px wide) that does not close on a backdrop click. From `lg` the body does not scroll: the board takes the left column and a side panel the right. `useFitSquare` (`src/components/game/useFitSquare.ts`) sizes a board to the space it has (on phones, the width and the height left after the panel). Hand Cricket and Mess Thief sit in a centred column that scrolls by itself.
- **Chess** is rebuilt on `react-chessboard` (MIT) around chess.js. One `ChessTable` serves room games and the bot: drag or tap to move, legal-move dots, last move, check, promotion picker, captured pieces, move list, flip. Room games keep the seat lock, sync and checkmate payout from §37.
- **Chess vs bot** (`ChessBotGame`, Arena chess card → "Play vs bot"): Easy, Medium or Hard, play as White, Black or random, undo, new game. The bot (`src/lib/games/chessBot.ts`) is our own: negamax with alpha-beta, quiescence on captures, piece-square tables, and iterative deepening inside a time budget (about 0.25 s, 0.7 s and 1.5 s). Easier levels add noise but always play a mate. It thinks in a Web Worker (`chessBot.worker.ts`), so the board stays smooth, and falls back to the main thread. Games are saved per user in `localStorage` (`mm_chess_bot_v1:<user>`), and pay no points. GPL engines (Stockfish, chessground) were not used, to keep the app's licence clean.
- **Ludo** (`LudoGame` + `src/components/ludo/useLudoAnimation.ts`): rules, RPCs and payouts are unchanged (§31).
  - **Showing each action:** every action shows the state the server returned straight away. Before, each action waited for a full workspace refresh. The newer of that state and the room's state is chosen by `seq`.
  - **Pawn movement:** pawns hop one square at a time, and a captured pawn goes back to its yard after the hop.
  - **Bot turns:** a bot thinks for about 0.65 s, rolls, shows the die for 0.75 s, then moves or passes. The room's opener plays the bots. Any seated phone takes over if a bot turn sits for 6 s. A failed bot action refreshes and retries, and after four failures a "Continue" button appears.
  - **Automatic turns:** with no legal move, your turn passes by itself; with exactly one, the pawn moves by itself.
  - **On screen:** seat cards follow the board's corners and show how many pawns are home and who is thinking, and a "What just happened" log lists rolls, moves, cuts, pawns home and passes.
- **Verified:** typecheck, lint (0 errors), 148 tests, audit and build pass. In the demo: chess vs bot, and a Ludo game against three bots played by script for 45 s, at 360 and 375 px (no horizontal scroll) and at 1366×768 (window 1280×722, Ludo board 623 px, nothing scrolls). Not yet played on the live project with two phones.

---

## 40. Leftover game boards close by themselves (4 December 2026)

- **Why:** a board only ended when someone won, so the Games tab filled up with boards nobody would finish.
- **Lifetime** (`src/lib/games/rooms.ts`, mirrored by `game_tidy()` in migration 017):
  - A board nobody started closes after **2 hours** ("Closed: nobody started it").
  - A started board with no move closes after **24 hours**, **72 hours** for chess and **6 hours** for Mess Thief ("Closed: no move for too long").
  - A board that just ended stays in its group for an hour so the players see the result, then moves to Recent results.
- **Leave and close** (`game_leave`):
  - **Ludo:** your seats become bots; the last human leaving closes the board.
  - **Chess and cricket:** leaving a started game resigns it to the other player. Leaving one nobody has moved in just closes it.
  - **Mess Thief:** only its host can end it.
  - **Not seated:** the opener or a manager can close a board they are not playing on.
  - Every Leave asks for confirmation, and none of these pay points. Chess still pays only a real checkmate, and Ludo only all four pawns home.
- **Games tab:** "Your games", then "Other games in the mess" (collapsed), then "Recent results" (last 7 days, 5 at most). Rows use 14 px titles and show who is playing and the last move. A closed board opens with a line saying why it closed.
- **Before 017 runs:** nothing is deleted. The list hides quiet boards by the same rules, and Leave says the database update is needed. The demo applies the same rules locally.
- **Verified:** typecheck, lint (0 errors), 159 tests (new `tests/rooms.test.ts`), audit and build pass. Migration 017 was run twice on PGlite with a stub schema: 23 checks passed. Checked in the demo at 375 px and 1366×768: the groups, Leave on an unstarted cricket board, the closed notice and the automatic expiry.

---

## 41. Lobbies, invites and the game bell (4 December 2026)

- **Why:** the host used to seat mates without asking them, and there was no way to say "who wants to play?". Now a game is a request that mates accept.
- **Opening a game** (`LobbySetup` in `src/components/game/Lobby.tsx`):
  - Pick the table (Ludo: two or four players).
  - Pick who can join: **anyone in the mess** (the lobby is listed for everyone) or **invite only** (only invited mates, or anyone with the code).
  - Optionally tick mates to invite.
  - Ludo and cricket also have **Play bots now**, which opens and starts the lobby in one go.
- **The lobby** (`LobbyPanel`):
  - Seats fill live, and the host has a crown. Empty Ludo and cricket seats say "bot if empty".
  - It lists invited mates who have not answered yet, and closes after 30 minutes.
  - The code has Copy and Share buttons. Share uses the phone's share sheet with a `#/arena?join=CODE` link that opens the Arena and takes the seat.
  - Anyone seated can invite more mates.
  - The host has **Start**, which becomes "Start now (bots fill the rest)" when seats are free, and **Cancel lobby**. Others can leave.
  - When the host starts, every seated phone opens the board by itself.
- **Arena → Games:** a **Join a game** section lists lobbies you are in, invited to, or can join, and has a field to type a code.
- **The bell** (`src/components/InviteBell.tsx`, `src/lib/games/lobby.ts`):
  - Pending invites show as a count on a bell: always in the desktop sidebar, and in the phone header only while an invite is waiting, where it takes the theme button's place.
  - It opens a list with Join and "Not now".
  - A new invite also raises a device notification if the member allowed notifications. This only works while the app is open; see `notify.ts`.
  - The dialog is rendered at the page root, so the header's button styles do not leak into it.
- **Live updates:** `game_lobbies` and `game_invites` are on their own Realtime channel (`messguild-lobbies`), so a project without 018 keeps its normal live updates. Any change reloads the workspace, which now carries `lobbies` (open, plus recently started) and `invites`.
- **Demo:** a mate invites the demo player to a cricket match, so the bell has something to show. When you join, that mate starts the match. In lobbies you open, mates join cricket and Mess Thief games (they play those as bots) and leave Ludo and chess invites unanswered.
- **Before 018 runs:** `ws.lobbies` is null, and the game cards open the old seat pickers and create boards directly.
- **Verified:**
  - Typecheck, lint (0 errors), 159 tests, audit and build pass.
  - Migration 018 was run twice on PGlite: 26 checks passed.
  - In the demo (375 px and 1366×768): the bell, Join and the host starting the match, which opened the cricket board by itself; a Mess Thief lobby filling to 5/7 and starting; and Ludo "Play bots now" (623 px board).
  - Not yet tried with two real phones on the live project.

## 42. Mess-vs-mess challenge codes (4 December 2026)

- **Why:** to challenge another mess you had to type its own join code, so that code travelled outside the mess. Now a challenge has a code of its own.
- **Challenger** (Arena → Games → **Start challenge**, `ChallengeCreate` in `src/components/game/MessChallenge.tsx`):
  - Pick two mates and press **Create challenge code**.
  - The code (six characters) has Copy and Share. Share sends a `#/arena?challenge=CODE` link.
  - It works once and for 24 hours. The list shows the code, a countdown, and **Cancel challenge** for whoever opened it or a manager.
- **Rival** (**Enter rival code**, or the link, `ChallengeAccept`):
  - The code is looked up first, showing which mess is asking, their team and the time left.
  - Their own mess's code, a used, cancelled or expired code each get a plain message instead of the team picker.
  - Pick two mates and **Accept and open board**: the 2v2 Ludo board opens at once.
- **Both messes are told** (`src/components/ChallengeWatcher.tsx`, mounted in `Layout`):
  - `mess_challenges` is on the `messguild-lobbies` Realtime channel; a change fires the `mm:challenges-changed` window event (`src/lib/games/challenge.ts`) instead of reloading the workspace. The watcher also checks every minute while the app is visible.
  - A newly accepted challenge shows a banner at the top of every page with **Open board** (`#/arena?battle=ID`), and a device notification if allowed (app open only; see `notify.ts`). On a device's first run, battles already under way are remembered, not announced.
- **Expiry:** no cron job. The server refuses an expired code and reports it as expired; the client applies the same deadline on screen (`challengeStatus`).
- **Before 019 runs:** creating a code hits `MigrationError(19)` and the dialog switches back to the old "rival mess invite code" form with a note. Accepting a code says the update is needed. The old targeted challenges still list with Accept and Decline.
- **Demo:** a code you open is accepted by the demo's rival mess about 8 seconds later. The rival's own code is `RVAL42` (`DEMO_RIVAL_CODE` in `demo.ts`).
- **Verified:**
  - Typecheck, lint (0 errors), 164 tests, audit and build pass.
  - Migration 019 was run twice on PGlite after the 012 challenge section: 24 checks passed.
  - In the demo at 375 px: create a code, see it listed with countdown and Cancel, the rival accepts, the banner appears and Open board opens the 2v2 board; the `?challenge=rval42` link fills the code, shows the rival, and accepting opens the board. No horizontal scroll at 360 px; the dialog checked at 1366×768.
  - 018 and 019 were run on the live project by the user (4 Dec 2026). A signed-out read-only probe confirmed the new functions exist; it also showed 019 left them callable by `anon`, fixed by 020.
  - Not yet tried between two real messes on the live project.

## 43. Owner controls and instant pushes (4 December 2026)

- **Why:** before publishing, the owner console could remove a message but not stop a person, kept no record of what owners did, had no numbers, and reports could sit unseen. Pushes only reached people with the app open.
- **Owner console** (`#/admin`, `src/pages/Admin.tsx`, `src/components/admin/OwnerPanels.tsx`, `src/lib/admin.ts`):
  - **Overview** (new first tab): accounts, messes, active messes, chat messages, games, open reports, crashes, push devices; active suspensions with **Lift suspension**; crash reports grouped by message for 7 days.
  - **Audit log:** the last 100 owner actions as plain sentences with what changed.
  - **App switches:** chat, games and mess-vs-mess on/off for everyone, plus a notice (information or warning) shown at the top of the app. Owners are not blocked by the switches, so they can test.
  - **Suspend** on accounts (Owners tab), messes (Messes tab) and on a report's author (Reports tab): a reason the member sees, and 1, 7, 30 days or until lifted. Owners cannot be suspended until their owner access is removed; nobody can suspend themselves.
- **What members see** (`src/components/PlatformNotices.tsx`, in `Layout`): a red notice with the reason and end date when their account or mess is suspended ("Meals, bazar and settlement still work"), the owner's notice, and which features are paused. Owners also get a "N open reports waiting" bar with **Review**, plus a device notification when the count rises (checked every 3 minutes while the app is visible).
- **Instant pushes** (`send-push` `event` mode, `backend.notifyPush`): after a lobby invite, a challenge accept or a report, the app asks the function to push to the people involved, even when their app is closed. Best effort, never blocks the action, and does nothing until push is set up (see `supabase/functions/send-push/README.md`). Push text is English for now.
- **Already there, so not rebuilt:** meal lock hour (`messes.meal_lock_hour`, shown as "Locks in …"), guest and half meals, bKash/Nagad deposit records, the twice-daily reminder pushes, and Terms wording on suspension.
- **Live updates:** `app_settings` joins the `messguild-lobbies` channel and fires `mm:settings-changed` (`src/lib/platform.ts`).
- **Demo:** the console works on demo data; suspensions, switches and the audit log are kept in the demo state.
- **Verified:**
  - Typecheck, lint (0 errors), 166 tests, audit and build pass.
  - Migration 021 run twice on PGlite with a stub schema: 40 checks (suspension blocks chat/lobbies/challenges but not mates, lift and expiry, mess suspension blocks an accept, each switch, owner bypass, service role unaffected, audit rows and trimming, crash grouping, counts).
  - Demo at 375 px and 1366×768: Overview, suspending an account (appears in Audit log), App switches showing the notice and "Games are paused" on every page. No horizontal scroll.
  - Not verified: the `event` push path against a deployed function (no VAPID keys here), and 021 on the live project.
- **Owner to-do list:** `Documentation/OWNER_TODO.md` (local, not committed).

## 44. Moving the web host to Cloudflare Pages (4 December 2026)

The app is moving from Vercel to Cloudflare Pages at `https://messguild.pages.dev`
before push notifications and the Play package are set up, because both are tied to one
origin (push subscriptions, `assetlinks.json`, the TWA start URL).

- `src/lib/site.ts`: `publicOrigin()` reads `VITE_PUBLIC_ORIGIN` (no trailing slash) and falls
  back to the page's own origin; `publicHost()` is the same without `https://`.
- Users: the invite share text (`share.inviteText`, EN and BN, now with `{link}`), lobby and
  challenge links (`/#/arena?join=…`, `?challenge=…`), the settlement print footer and the PDF
  footer use it. Before, they used the Vercel address or the unowned `messguild.app`.
- `index.html` writes `__PUBLIC_ORIGIN__` in its og/twitter tags; a small plugin in
  `vite.config.ts` replaces it with `VITE_PUBLIC_ORIGIN` or the default
  `https://messguild.pages.dev`.
- `public/404.html`: a bilingual not-found page with a 44 px link home. Its presence makes
  Pages return a real 404 for missing files instead of index.html.
- The privacy page names Cloudflare as the web host (EN and BN).
- The cutover steps are in §12. `vercel.json` stays until the Pages address is verified.

