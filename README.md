# TourGuide API

REST API for **TourGuide**, a marketplace where travellers book tours with local guides. Guides publish tours, tourists request and pay for bookings, and admins approve guides and moderate the platform.

**Frontend:** [TourGuide client](https://github.com/ImTanveerr/TourGuide) · **API docs:** `/api/docs` (Swagger UI, generated from the request validators) · **[Run it locally](#run-it-on-your-machine)**

## Tech stack

| Area | Choice |
|---|---|
| Runtime | Node.js, TypeScript (`strict`, `noImplicitAny`) |
| Framework | Express 5 |
| Database | PostgreSQL with Prisma ORM 7 (`@prisma/adapter-pg`) |
| Validation | Zod 4, also used to generate the OpenAPI document |
| Auth | JWT access tokens + rotating refresh tokens in an httpOnly cookie, bcrypt passwords, email OTP |
| Payments | Stripe Checkout + webhooks |
| Files | Cloudflare R2 (S3 API) |
| Email | Resend |
| Security | helmet, CORS allow-list, express-rate-limit |

## Features

- **Three roles:** tourist, guide and admin. Guides need admin approval before they can sign in.
- **Sign-up with email verification:** a 6-digit code (hashed, 10-minute expiry, 5 attempts, 3 resends per hour) stored in PostgreSQL.
- **Tours (listings):** drafts, publishing, images, categories, search, filters, sorting and pagination.
- **Bookings:** request → accept/decline → pay → complete, with a server-side state machine per role.
- **Payments:** Stripe Checkout; webhooks are verified and idempotent.
- **Reviews:** only after a completed booking; listing ratings are kept up to date in the same transaction.
- **Messaging** per booking, **notifications**, **wishlists**, guide **availability** and **badges**.
- **Analytics** for guides (earnings, monthly revenue) and admins (revenue, top guides, cities, categories).

## Architecture

```
src/
├── server.ts                 # starts the HTTP server
├── app.ts                    # middleware: helmet, CORS, rate limits, docs, routes, errors
└── app/
    ├── config/               # env (Zod-validated), Prisma client
    ├── docs/openapi.ts       # OpenAPI 3.1 document built from the Zod schemas
    ├── middlewares/          # checkAuth / optionalAuth, validateRequest, globalErrorHandler
    ├── helpers/              # Prisma / Zod error → HTTP response mapping
    ├── utils/                # QueryBuilder, tokens, OTP, email, catchAsync
    └── modules/<feature>/    # route → controller → service, plus validation and types
        admin, auth, availability, booking, guide, health, listing,
        message, notification, payment, review, upload, user, wishlist
```

Each module follows **route → validation → controller → service**. Controllers only translate HTTP; business rules and database access live in services.

## Engineering notes

These are the decisions I'd talk through in a review:

**Sessions.** The access token is a 15-minute JWT sent as a Bearer header. The refresh token is a random value kept in an `httpOnly`, path-scoped cookie (`/api/v1/auth`) so JavaScript can't read it, and only its SHA-256 hash is stored. Every refresh **rotates** the token; presenting an already-rotated token is treated as theft and revokes all of that user's sessions. Banned users and unapproved guides are rejected on every request, not just at login.

**Double booking.** Two tourists may request the same slot, but a guide can only *accept* one. Accepting takes a PostgreSQL advisory lock per guide (`pg_advisory_xact_lock`) inside a transaction and re-checks for overlapping confirmed tours using each tour's duration. Status changes are conditional updates (`WHERE status = <expected>`), so two simultaneous requests can't both succeed. The test suite fires two accepts at once and checks that exactly one wins.

**Payments.** Webhook handlers are idempotent: a payment is marked succeeded only if it isn't already, and a booking moves to `PAID` only from `ACCEPTED`, in one transaction. Retried or out-of-order Stripe events don't double-count.

**Authorization on list endpoints.** `QueryBuilder` turns query strings into Prisma filters from an allow-list of fields, caps page size at 100, and validates sort fields. Filters set by the service (for example "only my bookings") always override anything in the query string, so `?touristId=<someone else>` can't widen access. Public listing queries are forced to `ACTIVE`; drafts are visible only to their guide and admins.

**Errors.** One error handler maps Zod, Prisma (`P2002` → 409, `P2025` → 404, …), JWT and Multer errors to clean responses. Raw database messages never reach the client, and password hashes are omitted from every query by Prisma's global `omit`.

**Performance.** Composite indexes match the real query shapes (`[status, deletedAt, createdAt]` for the public tour list, `[guideId, date]` for overlap checks, `[userId, readAt]` for unread notifications…). Guide and admin dashboards use SQL aggregates (`GROUP BY`, `date_trunc`) instead of loading rows into memory, and the guide directory gets ratings for all guides in one query instead of one query per guide.

**Configuration.** Environment variables are validated with Zod at startup. In production the server refuses to start without a strong JWT secret and an explicit CORS origin.

## Run it on your machine

### 1. What you need

- **Node.js** 20.19 or newer (22 LTS recommended). Check with `node -v`.
- **pnpm** 9 or newer. Install it with `npm install -g pnpm`, or `corepack enable`.
- **Git**.
- **A PostgreSQL database.** Any of these works:
  - a local PostgreSQL install,
  - a free cloud database: [Prisma Postgres](https://www.prisma.io/postgres), [Neon](https://neon.tech) or [Supabase](https://supabase.com). Copy its connection string.

You don't need Stripe, Resend or Cloudflare accounts to try the API; those features switch themselves off when their keys are missing.

### 2. Clone and install

```bash
git clone https://github.com/ImTanveerr/TourGuide-server.git
cd TourGuide-server
pnpm install
```

`pnpm install` also generates the Prisma client. If pnpm says build scripts were ignored, run `pnpm approve-builds`, select `prisma` and `@prisma/engines`, then run `pnpm install` again.

### 3. Configure

```bash
cp .env.example .env
```

On Windows PowerShell use `Copy-Item .env.example .env`.

Open `.env` and set at least:

```env
DATABASE_URL="postgresql://USER:PASSWORD@HOST:5432/DATABASE"
JWT_ACCESS_SECRET=any-long-random-string-of-32-or-more-characters
FRONTEND_URL=http://localhost:3000
```

Generate a secret with:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

### 4. Create the tables and demo data

```bash
pnpm db:migrate   # creates all tables
pnpm seed         # optional: demo users, tours, bookings, payments and reviews
```

### 5. Start the server

```bash
pnpm dev
```

The API runs at **http://localhost:5000**:

- **Health check:** http://localhost:5000/health
- **Interactive API docs:** http://localhost:5000/api/docs

To use the website, run the [frontend](https://github.com/ImTanveerr/TourGuide) as well; its README explains how. Point it at `http://localhost:5000/api/v1`.

### 6. Sign in

Sign in with one of the [demo accounts](#demo-accounts) below, or create a new one.

When you sign up, the 6-digit verification code is printed in the terminal where `pnpm dev` runs, so you can verify without an email service.

### Optional services

| Feature | What to add to `.env` |
|---|---|
| Real verification emails | `RESEND_API_KEY` from [Resend](https://resend.com) |
| Payments | `STRIPE_SECRET_KEY` and `STRIPE_PUBLISHABLE_KEY` (test keys) from [Stripe](https://dashboard.stripe.com/test/apikeys) |
| Image uploads | the `R2_*` values from a Cloudflare R2 bucket |

To test payments locally, Stripe has to reach your machine. Install the [Stripe CLI](https://docs.stripe.com/stripe-cli) and run:

```bash
stripe listen --forward-to localhost:5000/api/v1/payments/webhook
```

Put the `whsec_...` secret it prints into `STRIPE_WEBHOOK_SECRET`, restart `pnpm dev`, and pay with the test card `4242 4242 4242 4242` (any future date, any CVC).

### Common problems

- **`Can't reach database server`:** check `DATABASE_URL`. Cloud databases usually need `?sslmode=require` at the end.
- **`EADDRINUSE` (port 5000 is busy):** set `PORT=5001` in `.env`, and update the frontend's API URL to match.
- **Sign-in from the website fails with a CORS error:** `FRONTEND_URL` must match the address the frontend runs on, including the port.
- **`Too many attempts`:** sign-in is rate-limited per IP. Wait 15 minutes, or raise `AUTH_RATE_LIMIT_MAX` in `.env` while developing.

### Demo accounts

Created by `pnpm seed`. The password for all of them is `Demo@1234`.

| Role | Email | Notes |
|---|---|---|
| Admin | `admin@tourguide.demo` | approves guides, sees platform analytics |
| Guide | `guide.sofia@tourguide.demo` | Lisbon & Porto |
| Guide | `guide.kenji@tourguide.demo` | Kyoto & Tokyo |
| Guide | `guide.youssef@tourguide.demo` | Marrakech; has a draft tour and pending requests |
| Guide | `guide.pending@tourguide.demo` | awaiting approval, so login is refused |
| Tourist | `tourist.maya@tourguide.demo` | completed, reviewed and paid bookings |
| Tourist | `tourist.alex@tourguide.demo` | accepted booking ready to pay, message thread |
| Tourist | `tourist.liam@tourguide.demo` | pending and cancelled bookings |

Re-running the seed deletes and recreates only `@tourguide.demo` accounts.

## Scripts

| Script | What it does |
|---|---|
| `pnpm dev` | start with auto-reload |
| `pnpm build` / `pnpm start` | compile to `dist/` and run it |
| `pnpm lint` / `pnpm typecheck` | ESLint / TypeScript checks |
| `pnpm db:migrate` | apply Prisma migrations |
| `pnpm seed` | load demo data |

## Environment variables

See [`.env.example`](.env.example) for the full, commented list. The important ones:

| Variable | Required | Purpose |
|---|---|---|
| `DATABASE_URL` | yes | PostgreSQL connection string |
| `JWT_ACCESS_SECRET` | in production | signs access tokens (32+ characters) |
| `FRONTEND_URL` | in production | allowed browser origins, comma-separated |
| `RESEND_API_KEY` | for email | sends verification codes |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | for payments | Stripe Checkout and webhook verification |
| `R2_*` | for uploads | Cloudflare R2 bucket |

## Deployment

`render-build.sh` installs dependencies, builds, and runs `prisma migrate deploy`; start the service with `pnpm start`. Set `NODE_ENV=production`, the variables above, and point the Stripe webhook at `/api/v1/payments/webhook`.

When the frontend and API are on different domains (for example Vercel and Render), the refresh cookie is sent cross-site with `SameSite=None; Secure`. Browsers that block third-party cookies (Safari by default) will then drop it, so users are signed out when the access token expires. Serving the API from a subdomain of the frontend's domain (for example `api.example.com` and `example.com`), or proxying `/api` through the frontend, makes the cookie first-party and avoids this.
