# PixelMart — Multi-Vendor Digital Product Marketplace (Server)

**PixelMart Server** is the Express.js + TypeScript + MongoDB REST API powering the PixelMart digital asset marketplace. It handles catalog search, Better Auth authentication with Google OAuth, role-based access control, Stripe Checkout payments, verified-purchase reviews, coupon validation, MongoDB aggregation analytics, secure digital downloads, and Gemini AI recommendations. It runs locally as a Node server and ships as a Vercel Serverless Function.

## 🌐 Live Links & Repositories
- **Live API URL:** `https://pixelmart-server.vercel.app` *(verify in your Vercel dashboard after deployment)*
- **Server Repository:** `https://github.com/Najmul-420/pixelmart-server`
- **Client Repository:** `https://github.com/Najmul-420/pixelmart-client`
- **Health Check:** `GET /api/health`

---

## ✨ Key Features

### 🔐 Authentication & RBAC
- **Better Auth** with the MongoDB adapter (email/password + Google OAuth), persistent sessions, and `verifyToken` / `checkActiveUser` / `verifySeller` / `verifyBuyer` / `verifyAdmin` middlewares.
- The last active admin can never be blocked or demoted.

### 🛍️ Catalog & Discovery
- `GET /api/products` — approved products only, with keyword search (`name`, `description`, `tags`), filters (`category`, `minPrice`, `maxPrice`, `rating`, `fileType`), sorting (`price_asc`, `price_desc`, `recent`, `best_selling`), and pagination `{ data, meta }`.
- Featured, trending, and newest product endpoints plus category and featured-creator listings.

### 💳 Orders, Stripe Checkout & Secure Downloads
- Stripe Checkout Session creation and webhook verification before an order is marked `paid`.
- Server-side coupon validation and order totals (10% platform commission, 90% seller net earnings).
- `GET /api/orders/download/:productId` verifies a paid order for the requesting buyer before releasing the digital file.

### ⭐ Reviews, Coupons & Seller Verification
- Verified buyers only: create, update, and delete their own product reviews; sellers cannot self-review.
- Admin coupon management embedded in the categories collection with expiry and usage limits.
- Seller applications plus a verification-request workflow with admin approval.

### 📊 Aggregation Analytics
- `/api/analytics/{buyer,seller,admin}` built with MongoDB aggregation pipelines (`$match`, `$group`, `$unwind`, `$lookup`) for revenue/sales charts, category distribution, and role-specific dashboards — no hardcoded numbers.

### 🤖 AI Asset Finder
- `POST /api/ai/recommend` uses Google Gemini to match natural-language queries against approved products, with graceful rule-based fallback when no API key is configured.

### ☁️ Vercel Serverless Ready
- `api/index.ts` exports the Express app as the default handler, caches `connectDB()` + `ensureAdminUser()` per cold start, and retries after transient failures.
- `vercel.json` routes every path (`/(.*)`) to `/api/index.ts`.

---

## 🗄️ Database Schema (MongoDB)
Six domain collections: `user`, `products`, `orders`, `reviews`, `sellerApplications`, `categories` (coupons are embedded as `kind: "coupon"` documents). Indexes cover the product text search, status/category/price filters, order transaction lookups, reviews, seller applications, and unique category/coupon keys.

---

## 📦 Key NPM Packages Used
- **Runtime:** `express`, `mongodb`, `better-auth`, `cors`, `dotenv`, `jsonwebtoken`, `stripe`, `@google/generative-ai`
- **Tooling:** `typescript`, `tsx`, `nodemon`, `@types/node`, `@types/express`, `@types/cors`, `@types/jsonwebtoken`

---

## ⚙️ Local Setup & Environment Variables

1. Clone and install:
   ```bash
   git clone https://github.com/Najmul-420/pixelmart-server.git
   cd pixelmart-server
   npm install
   ```
2. Copy `.env.example` to `.env` and fill in real values (`MONGODB_URI`, `BETTER_AUTH_SECRET`, optional Google OAuth, Stripe, Gemini, and admin credentials).
3. Seed demo data (optional) and start the dev server:
   ```bash
   npm run seed
   npm run dev
   ```
4. Production build:
   ```bash
   npm run build
   npm start
   ```

### Environment Variables
| Variable | Purpose |
| --- | --- |
| `PORT`, `NODE_ENV` | Local server port and mode |
| `MONGODB_URI`, `DB_NAME` | MongoDB Atlas/local connection and database name |
| `CLIENT_URL` | Allowed CORS origin for the client |
| `BETTER_AUTH_URL`, `BETTER_AUTH_SECRET` | Better Auth base URL and signing secret (32+ chars) |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Optional Google OAuth login |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | Stripe Checkout and webhook verification |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | Gemini AI recommendations |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Admin account bootstrapped at startup |

> `.env` is gitignored; only `.env.example` is committed.

---

## ☁️ Deployment (Vercel)
1. Import the repository in Vercel (root directory = `pixelmart-server`).
2. Add the environment variables above in **Project Settings → Environment Variables**.
3. Deploy — `vercel.json` builds `api/index.ts` with `@vercel/node` and rewrites all routes to it.
4. Point the Stripe webhook at `https://<your-api-domain>/api/payments/webhook`.

## 📚 API Overview
- `/api/auth/*` — Better Auth handler
- `/api/users`, `/api/sellers`, `/api/products`, `/api/orders`, `/api/payments`, `/api/reviews`, `/api/analytics`, `/api/ai`, `/api/categories`, `/api/coupons`
- `/api/health` — database health check
