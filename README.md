# Meeting App — Backend

REST API for the Meeting App: authentication, meetings & follow-ups, leads & clients,
reminders, documents, reports, subscription plans and Razorpay payments, plus an
admin panel API.

**Stack:** Node.js · Express · Mongoose (MongoDB) · JWT auth · Swagger docs

---

## Prerequisites
- Node.js 18+
- MongoDB 6+ (local or Atlas)

## Setup

```bash
cd backend
npm install
```

Create a `.env` file in `backend/`:

```env
PORT=5000
MONGO_URI=mongodb://127.0.0.1:27017/meeting_app
JWT_SECRET=change_me_to_a_long_random_string
JWT_EXPIRES_IN=7d

# Razorpay — get keys from https://dashboard.razorpay.com/app/keys (optional;
# without them payments run in demo mode)
RAZORPAY_KEY_ID=
RAZORPAY_KEY_SECRET=
RAZORPAY_WEBHOOK_SECRET=

# SMTP for OTP emails (optional). Leave blank to log OTPs to the server console.
SMTP_HOST=
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=
SMTP_PASS=
SMTP_FROM=no-reply@meetingapp.local
```

## Run

```bash
npm run dev     # nodemon (auto-reload)
# or
npm start       # node server.js
```

Server runs at `http://localhost:5000`.

## API docs (Swagger)

Interactive docs are served at:

```
http://localhost:5000/api/docs
```

Click **Authorize** and paste a JWT (from `POST /auth/login`) to try the secured endpoints.

---

## Conventions

- **Base path:** all routes are under `/api/v1`.
- **Response envelope:** every response is `{ data, meta, error }`.
  - Success → `{ data: <payload>, meta: {}, error: null }`
  - Error → `{ data: null, meta: {}, error: { message, details? } }`
- **Auth:** send `Authorization: Bearer <jwt>` for protected routes.

## Main route groups

| Prefix | What it covers |
| --- | --- |
| `/auth` | register, login, admin login, me, profile, change/forgot password, OTP |
| `/users` | FCM device tokens, user lookups |
| `/meetings` | create / list / update / cancel, today's meetings |
| `/leads` | leads CRUD, activity (call/email/follow-up/convert), stats, **source & priority options** |
| `/lead-options` | `/source` and `/priority` each have their own GET + POST |
| `/clients` | clients CRUD + per-client meeting history |
| `/follow-ups` | dedicated follow-up endpoints + outcome logs |
| `/locations` | saved venues for offline meetings |
| `/documents` | MoM / agenda / brief documents |
| `/reminders` | reminders + snooze (cron dispatches them) |
| `/reports` | daily / weekly / action-items / no-shows |
| `/notifications` | in-app notifications |
| `/plans` | subscription plans (admin) + `GET /plans/public` |
| `/payments` | Razorpay order / verify / webhook |
| `/admin` | platform stats, users, meetings, organization |

## Project structure

```
backend/
  server.js              # app entry + Swagger spec
  src/
    config/db.js         # Mongo connection
    middleware/          # auth, upload, error handler
    models/              # User, Meeting, Lead, Client, Plan, Payment, …
    controllers/         # request handlers
    routes/              # route definitions
    services/            # reminder scheduler (node-cron)
    utils/               # response helpers, subscription, otp, mailer
  scripts/               # reset-password, fix-roles
```

## Notes
- **Payments:** if Razorpay keys are not set, the app runs in **demo mode** —
  plans activate instantly without real money.
- **Email OTP:** if SMTP is not configured, OTPs are logged to the server console.
- **Reminders:** a `node-cron` job checks every minute and dispatches due reminders
  as in-app notifications.
- `.env` is gitignored — keep your secrets out of version control.
