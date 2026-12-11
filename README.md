# NOVA — Contemporary Luxury Fashion E-Commerce Platform

NOVA is a full-stack fashion retail platform built around a minimalist gallery-white storefront, variant-level inventory tracking (size, color, SKU), server-side pricing and coupon validation, transactional checkout with a clearly labelled **TEST-MODE** payment simulator, hardened customer authentication (registration, email verification, password reset, session security, and RBAC), and a role-protected administrative console.

---

## Runtime Environment Inspection & Architecture Decision

During environment inspection in Google AI Studio Build Mode:
- **Available runtime**: Node.js `v22.23.5` (with built-in `node:sqlite`, `node:crypto`, `node:test`), `npm`, Express, Vite, React 19, Tailwind CSS v4, and `tsx`.
- **Python constraint**: `python3` (`3.11.2`) is present with stdlib `sqlite3`, **but `pip3`, `flask`, `sqlalchemy`, `alembic`, and `pytest` are not installed** in this container.

Per project architecture requirements:
1. **Compatible Runnable Preview (`/server.ts`, `/server/*`, `/src/*`)**: Runs directly on port `3000` with Express, `node:sqlite` relational persistence, `scrypt` password hashing, `HttpOnly` sessions with sliding/remember-me lifetimes, DB-backed rate limiting, CSRF protection, RBAC, and the React + Tailwind frontend.
2. **Production Python Flask + PostgreSQL Service (`/flask_backend/` + `/Dockerfile` + `/render.yaml`)**: Modular Flask + SQLAlchemy + Alembic + Gunicorn backend configured to serve the built Vite SPA (`dist/`), normalize `DATABASE_URL` (`postgres://` and `postgresql://` → `postgresql+psycopg2://`), trust HTTPS reverse proxies via Werkzeug `ProxyFix`, initialize schema tables and additive auth columns on startup if missing, dispatch transactional auth emails via SMTP when configured, and seed initial catalogue data only when the database is empty.

---

## Project Directory Tree

```text
.
├── .env.example
├── .gitignore
├── Dockerfile                      # Multi-stage Node 22 + Python 3.11 + Gunicorn container
├── Procfile                        # PaaS web process entrypoint for Gunicorn
├── render.yaml                     # Render Blueprint (Web Service + managed PostgreSQL)
├── README.md
├── index.html
├── metadata.json
├── package.json
├── server.ts                       # Express + Vite runtime entry point (port 3000)
├── server/                         # Runnable preview backend modules
│   ├── db.ts                       # SQLite schema (22 tables) & additive upgrade + transaction helper
│   ├── domain.ts                   # Pure pricing, coupon, stock, & order transition logic
│   ├── domain.test.ts              # Unit tests (node:test)
│   ├── api.test.ts                 # End-to-end API & auth integration tests (node:test)
│   ├── email.ts                    # Transactional email service (SMTP / non-prod dev outbox)
│   ├── payment.ts                  # Modular TEST-MODE payment gateway
│   ├── security.ts                 # scrypt, constant-time compare, DB rate-limit, HttpOnly cookies, CSRF, RBAC
│   ├── seed.ts                     # Fashion catalog, variants, coupons, & sample orders
│   └── routes/
│       ├── auth.ts
│       ├── catalog.ts
│       ├── cart.ts
│       ├── orders.ts
│       └── admin.ts
├── src/                            # Storefront & Admin UI (React + TypeScript + Tailwind v4)
│   ├── api.ts
│   ├── types.ts
│   ├── index.css
│   ├── App.tsx
│   ├── assets/images/              # Generated studio fashion photography
│   ├── utils/
│   │   ├── validation.ts           # Password strength, email, name, & shipping validation
│   │   └── validation.test.ts      # Validation unit tests (node:test)
│   ├── context/StoreContext.tsx
│   ├── components/
│   │   ├── ui/                     # Reusable Alert, Button, EmptyState, FormField, LoadingSkeleton, Modal
│   │   ├── CartDrawer.tsx
│   │   ├── Footer.tsx
│   │   ├── Navbar.tsx
│   │   ├── NovaSelect.tsx
│   │   ├── ProductCard.tsx
│   │   └── ToastContainer.tsx
│   └── pages/
│       ├── AccountPage.tsx
│       ├── AdminDashboardPage.tsx
│       ├── AuthPages.tsx
│       ├── CartPage.tsx
│       ├── CheckoutPage.tsx
│       ├── HomePage.tsx
│       ├── NotFoundPage.tsx
│       ├── ProductDetailPage.tsx
│       ├── ShopPage.tsx
│       └── WishlistPage.tsx
└── flask_backend/                  # Production Python Flask + SQLAlchemy backend
    ├── requirements.txt
    ├── config.py
    ├── run.py
    ├── wsgi.py
    ├── app/
    │   ├── __init__.py             # App factory, ProxyFix, auto-init DB, dist/ SPA serving
    │   ├── extensions.py
    │   ├── models.py
    │   ├── security.py
    │   ├── seed.py
    │   ├── services/
    │   │   ├── email.py            # SMTP transactional email + non-prod preview outbox
    │   │   ├── payment.py
    │   │   └── pricing.py
    │   └── routes/
    │       ├── admin.py
    │       ├── auth.py
    │       ├── cart.py
    │       ├── catalog.py
    │       └── orders.py
    ├── migrations/
    │   ├── alembic.ini
    │   ├── env.py
    │   └── versions/
    │       ├── 0001_initial_nova_schema.py
    │       └── 0002_auth_overhaul_security.py
    └── tests/
        └── test_nova_flask.py
```

---

## Prerequisites & Environment Variables

Copy `.env.example` to `.env` before customizing configuration:

| Variable | Purpose | Default |
|---|---|---|
| `DATABASE_URL` | SQLite or PostgreSQL URI for Flask/SQLAlchemy (`postgres://` auto-normalized) | `sqlite:///flask_backend/instance/nova.db` |
| `FLASK_CONFIG` | Flask config class | `config.DevelopmentConfig` (`config.ProductionConfig` in WSGI/Docker) |
| `FLASK_SECRET_KEY` | Flask session signing key | *(generated by Render / random fallback in dev)* |
| `SESSION_COOKIE_SECURE` | Require HTTPS on session & guest-cart cookies | `true` in `ProductionConfig` |
| `SESSION_COOKIE_SAMESITE` | Cookie `SameSite` policy (`Lax` for custom domain, `None` for cross-site iframes) | `Lax` |
| `CORS_ALLOWED_ORIGINS` | Comma-separated origins allowed for cross-origin API calls | *(empty — same-origin only)* |
| `AUTO_INIT_DB` | Auto-create missing tables, apply additive columns, & seed empty DB on Flask startup | `1` |
| `NOVA_ADMIN_EMAIL` | Optional pre-configured administrator email | `admin@nova-atelier.com` |
| `NOVA_ADMIN_PASSCODE` | Optional administrator password (constant-time server verification) | *(unset — uses first-run claim UI)* |
| `NOVA_SQLITE_PATH` | SQLite file path for Express preview | `data/nova.db` |
| `SESSION_TTL_HOURS` | Default server session expiration duration | `24` |
| `REMEMBER_ME_TTL_DAYS` | Extended session lifetime when Remember Me is selected | `30` |
| `MAIL_PROVIDER` | Outgoing mail mode (`dev_preview` or `smtp`) | `dev_preview` |
| `MAIL_FROM` | Sender address for verification & password-reset emails | `no-reply@nova-atelier.com` |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_USE_TLS` | Production SMTP credentials for password reset & verification emails | *(unset)* |
| `APP_BASE_URL` | Canonical public URL used in emailed reset & verification links | `http://localhost:3000` |

---

## Running the Development Preview (Node/Express + Vite)

```bash
npm install
npm run dev
```

The storefront and `/api/*` endpoints run together on `http://localhost:3000`.

### Running Automated Tests (Preview & Validation)

```bash
npx --yes tsx --test src/utils/validation.test.ts server/domain.test.ts server/api.test.ts
```

### Seed Data & Administrator Creation

On first boot, empty databases are populated with 4 categories, 3 collections, 8 fashion products, 30+ size/color variants with independent stock levels, 3 coupon codes (`NOVA15`, `ATELIER50`, `WELCOME10`), and a verified sample customer (`claire.dubois@example.com` / `NovaDemo2026!`) with 2 historical sample orders flagged `is_sample_data = 1`.

**Creating an Administrator:**
1. Either set `NOVA_ADMIN_EMAIL` and `NOVA_ADMIN_PASSCODE` in your hosting environment secrets, **or**
2. Open `/login` on a fresh database and use the **Claim Initial Administrator** form. Once one administrator account exists, the bootstrap route permanently locks (`409 Conflict`).

---

## Exporting to GitHub & Deploying to Production (PostgreSQL + Flask + React SPA)

### Step 1: Push Your Codebase to GitHub

```bash
git init
git add .
git commit -m "NOVA 2.0 release"
git branch -M main
git remote add origin https://github.com/<your-username>/nova-atelier.git
git push -u origin main
```

### Step 2A: Deploy on Render (One-Click Blueprint via `render.yaml`)

1. Sign in to [Render](https://render.com) and choose **New + → Blueprint**.
2. Connect your `nova-atelier` GitHub repository. Render automatically detects `render.yaml`, which provisions:
   - A managed PostgreSQL database (`nova-db`) linked via `DATABASE_URL`.
   - A Dockerized single-service web app (`nova-atelier`) built from `Dockerfile` (builds the Vite React bundle into `dist/`, installs `flask_backend/requirements.txt`, and serves both UI and `/api/*` via Gunicorn).
3. Configure `MAIL_PROVIDER=smtp` and your `SMTP_*` / `APP_BASE_URL` secrets in Render for live verification and password-reset emails.
4. Once deployed, verify `/api/health` returns `{"status": "ok", "runtime": "python-flask", "database": "postgresql"}`.

### Local Flask Setup & Migrations

```bash
npm install && npm run build
cd flask_backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt

# Alembic migration upgrade
export FLASK_APP=run.py
flask db upgrade

# Run Pytest integration suite
pytest -v

# Start local Flask server (serves built dist/ + /api/*)
python run.py
```

---

## REST API Endpoint Reference

### Authentication, Verification & Recovery
- `GET /api/auth/me` — Current authenticated user (`emailVerified`, `role`) & CSRF token
- `GET /api/auth/admin-bootstrap-status` — Check whether an admin account is configured
- `POST /api/auth/admin-bootstrap` — One-time initial administrator claim
- `POST /api/auth/register` — Customer registration (password complexity, confirmation, terms acceptance, duplicate-email `409`, verification email issuance, guest cart merge)
- `POST /api/auth/login` — Session login with DB-backed sliding-window rate limiting (`429` + `Retry-After`), session regeneration, and `rememberMe` (`30d` vs `24h`)
- `POST /api/auth/logout` — Revoke server session & clear cookie
- `POST /api/auth/logout-all` — Invalidate all other sessions for the signed-in user
- `POST /api/auth/change-password` — Verify current password, update hash, invalidate all sessions, and issue a fresh regenerated session + CSRF token
- `POST /api/auth/forgot-password` — Revoke prior unused tokens & issue single-use 20-minute SHA-256 reset token
- `GET /api/auth/reset-password/validate` — Pre-flight reset token validation
- `POST /api/auth/reset-password` — Single-use password reset with confirmation & full multi-device session revocation
- `POST /api/auth/verify-email` & `POST /api/auth/resend-verification` — Email verification and rate-limited re-dispatch
- `PATCH /api/auth/profile` — Update client profile
- `GET/POST/DELETE /api/auth/addresses`, `PATCH /api/auth/addresses/:id/default` — Saved delivery addresses & default selection

### Catalogue & Reviews
- `GET /api/categories` & `GET /api/collections` — Active taxonomy
- `GET /api/products` — Search, category, collection, size, color, sale, new-arrival filters, sorting & pagination
- `GET /api/products/:slug` — Product gallery, variant stock matrix, reviews & related items
- `POST /api/products/:slug/reviews` — Submit review (authenticated)

### Bag, Wishlist & Checkout
- `GET /api/cart`, `POST /api/cart/items`, `PATCH/DELETE /api/cart/items/:itemId` — Persistent cart with stock validation
- `POST /api/coupons/validate` — Server-side coupon calculation
- `GET/POST/DELETE /api/wishlist` — Authenticated wishlist management
- `POST /api/checkout` — Transactional checkout, stock deduction, `TEST-MODE` payment simulation & historical snapshots
- `GET /api/orders`, `GET /api/orders/:orderNumber`, `POST /api/orders/:orderNumber/cancel` — Order history & stock-restoring cancellation

### Administration (`staff` / `admin` RBAC)
- `GET /api/admin/overview` — Real DB metrics separating Live Storefront vs Sample Seed activity
- `GET/PATCH /api/admin/orders`, `/api/admin/orders/:id/status` — Order fulfillment & cancellation restock
- `GET/POST/PATCH/DELETE /api/admin/products`, `/variants`, `/images`, `/uploads/image` — Catalog, imagery, & SKU stock management
- `POST /api/admin/categories`, `/collections` — Taxonomy creation
- `GET/POST/PATCH /api/admin/coupons` — Discount management
- `GET/PATCH /api/admin/reviews` — Review moderation
- `GET /api/admin/customers`, `POST /api/admin/staff`, `PATCH /api/admin/users/:id/role` — Customer overview (`admin` required for staff provisioning & role updates)
- `GET /api/admin/reports/sales`, `/api/admin/reports/inventory`, `GET /api/admin/audit-logs` — Financial, movement & audit logs (`admin` required for audit logs)
