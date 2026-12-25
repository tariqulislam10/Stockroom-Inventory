<img width="1896" height="915" alt="Screenshot 2026-12-22 183738" src="https://github.com/user-attachments/assets/930a4c05-8b58-441f-8e91-e4ec4b3de0de" />

# Live Website
https://stockroom-inventory-web.vercel.app

# Stockroom Inventory

A responsive inventory and sales management app for small teams. Stockroom combines a React web client with an Express API, PostgreSQL, and Prisma.

## Features

- JWT sign-in with `ADMIN`, `USER`, and `VENDOR` roles
- Admin, vendor, and read-only user access rules
- Dashboard metrics, sales activity, stock levels, and low-stock alerts
- Product and category management
- Admin-only customer management; customer selection remains available during checkout
- Stock-in and stock-out records
- Sales checkout with line items, payment, and stock movement recorded in a transaction
- Payment ledger
- CSV, Excel, and PDF sales reports
- Admin team and role management, including enabling and disabling accounts
- Search suggestions across available records; use arrow keys and Enter to select, or press Ctrl+K (⌘K on macOS) to focus search
- Light and dark themes; the selected theme is saved in browser storage
- Responsive layouts for desktop, tablet, and mobile

## Technology

### Client

- React 18 and Vite 6
- Tailwind CSS 4 with the official Vite plugin
- Lucide React icons
- Small custom CSS styles for charts, report illustrations, and component details

### API and data

- Node.js and Express 4
- PostgreSQL and Prisma ORM 6.19.3
- Zod validation, bcrypt password hashing, JWT access tokens, Helmet, CORS, and rate limiting
- ExcelJS and PDFKit report generation

## Project structure

```text
stockroom/
├── client/
│   ├── src/
│   │   ├── api.js                 # API requests and bearer token
│   │   ├── App.jsx                # Screens, search, theme, and interactions
│   │   ├── main.jsx               # React entry point
│   │   └── styles.css             # Tailwind import, tokens, and custom visuals
│   ├── .env.example               # Optional API URL override
│   ├── index.html
│   ├── package.json
│   └── vite.config.js             # React and Tailwind Vite plugins
├── server/
│   ├── prisma/
│   │   ├── migrations/            # Existing PostgreSQL migrations
│   │   ├── schema.prisma
│   │   └── seed.js                # Development demo accounts and records
│   ├── src/
│   │   ├── middleware/auth.js     # JWT authentication and role checks
│   │   ├── routes/api.js          # Auth, inventory, sales, and reports API
│   │   ├── db.js                  # Prisma client
│   │   └── index.js               # Express app and middleware
│   ├── .env.example
│   └── package.json
├── .env.example                    # Vercel variable reference (no real secrets)
├── .gitignore
├── vercel.json                    # Vite client and Express API services
├── package-lock.json
└── package.json
```

## Requirements

- Node.js 20 or later
- npm 10 or later
- PostgreSQL 14 or later

## Local setup

1. Create a PostgreSQL database named `inventory_db` (or update `DATABASE_URL` to your database name).
2. From the project root, install dependencies:

   ```powershell
   npm install
   ```

3. Copy `server/.env.example` to `server/.env`. Set `DATABASE_URL` to your PostgreSQL username, password, host, port, and database. Set `JWT_SECRET` to a unique random secret of at least 32 characters. For example, generate one with:

   ```powershell
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```

   Keep `server/.env` private and out of version control. If your PostgreSQL password contains URL-reserved characters, URL-encode them in `DATABASE_URL`.

4. Generate Prisma Client, apply the existing migration, and load development sample data:

   ```powershell
   npm run db:generate -w server
   npm run db:migrate -w server
   npm run db:seed -w server
   ```

5. Start the API and client from the project root:

   ```powershell
   npm run dev
   ```

6. Open [http://localhost:5173](http://localhost:5173). The API listens on port `4000` by default.

The browser uses the relative `/api` URL. During local development, the Vite proxy in `client/vite.config.js` forwards `/api` requests to `http://127.0.0.1:4000`, so the browser and API use one origin. Copy `client/.env.example` to `client/.env` only if you need to override `VITE_API_URL`. `PORT`, `CLIENT_ORIGIN`, and `JWT_EXPIRES_IN` are optional server settings.

## Development accounts

The seed script creates these local demo accounts with the development password shown below. Change or remove these accounts before deploying publicly.

| Role   | Email                  | Password       |
| ------ | ---------------------- | -------------- |
| Admin  | `admin@stockroom.dev`  | `stockroom123` |
| Vendor | `vendor@stockroom.dev` | `stockroom123` |

Admins can add users from **Team & access**. Users have read-only access. Vendors can manage their own products and categories, record stock movements, and create sales. Customer create, edit, and delete actions are restricted to Admins.

## Role access

| Feature                                                                         | Admin | User      | Vendor                                                           |
| ------------------------------------------------------------------------------- | ----- | --------- | ---------------------------------------------------------------- |
| Dashboard, products, categories, stock, sales, payments, reports, notifications | Yes   | Read-only | Yes, scoped to vendor-owned inventory and sales where applicable |
| Create/edit/delete products and categories                                      | Yes   | No        | Yes, for owned records                                           |
| Create stock movements and sales                                                | Yes   | No        | Yes                                                              |
| Manage customers                                                                | Yes   | No        | No                                                               |
| Manage team members and roles                                                   | Yes   | No        | No                                                               |

## API overview

Except for health, registration, and login, API routes require `Authorization: Bearer <token>`.

| Method                   | Endpoint                  | Access                    | Description                                          |
| ------------------------ | ------------------------- | ------------------------- | ---------------------------------------------------- |
| GET                      | `/api/health`             | Public                    | API health check                                     |
| POST                     | `/api/auth/register`      | Public                    | Create a regular User account                        |
| POST                     | `/api/auth/login`         | Public                    | Verify credentials and return an access token        |
| GET                      | `/api/auth/me`            | Signed in                 | Return the current account                           |
| POST                     | `/api/auth/logout`        | Signed in                 | Client discards the stateless token                  |
| GET                      | `/api/dashboard`          | Signed in                 | Dashboard metrics and recent activity                |
| GET, POST, PATCH, DELETE | `/api/products`           | Read; Admin/Vendor write  | Product catalog                                      |
| GET, POST, PATCH, DELETE | `/api/categories`         | Read; Admin/Vendor write  | Product categories                                   |
| GET                      | `/api/customers`          | Signed in                 | Customer records used in sales                       |
| POST, PATCH, DELETE      | `/api/customers`          | Admin                     | Customer management                                  |
| GET, POST                | `/api/sales`              | Read; Admin/Vendor create | Sales and checkout                                   |
| GET, POST                | `/api/stock`              | Read; Admin/Vendor create | Stock movement history and adjustments               |
| GET                      | `/api/payments`           | Signed in                 | Payment ledger                                       |
| GET                      | `/api/notifications`      | Signed in                 | Current low-stock alerts                             |
| GET                      | `/api/reports/sales.csv`  | Signed in                 | CSV sales report                                     |
| GET                      | `/api/reports/sales.xlsx` | Signed in                 | Excel sales report                                   |
| GET                      | `/api/reports/sales.pdf`  | Signed in                 | PDF sales report                                     |
| GET, POST, PATCH         | `/api/users`              | Admin                     | List users, add accounts, and update roles or status |

Request bodies are validated with Zod. Registration only creates `USER` accounts; a client cannot choose an elevated role. Passwords are bcrypt-hashed. Access tokens use HS256 and expire after `JWT_EXPIRES_IN` (default `8h`). Logout is stateless: the client deletes its token, which remains valid until expiry. The API returns a JSON `{ "error": "..." }` response for request failures.

## Database

Prisma models are in `server/prisma/schema.prisma`; migrations are in `server/prisma/migrations/`.

- `User` stores identity, password hash, role, and active status.
- `Product` and `Category` records have an owner.
- `StockMovement` records inventory adjustments and their actor.
- `Sale` and `SaleItem` represent checkout transactions.
- `Payment` stores the payment method and amount for a sale.
- `Customer` stores optional contact details.
- `Notification` stores user notifications; low-stock alerts are currently derived from reorder thresholds.

No authentication or UI changes require destructive database changes. Keep the committed migrations intact; use the existing migration workflow when setting up a database.

## Build and deployment

Create the production client bundle:

```powershell
npm run build
```

Run the API with `npm run start -w server`. `vercel.json` configures two services in one Vercel project:

- `client` builds the Vite app into `client/dist` and serves SPA routes from `index.html`.
- `server` builds Prisma Client and runs the Express API.
- `/api/*` requests go to the server; other requests go to the client.

No service binding is needed because the browser calls the public `/api` route directly and the API does not call another service. Vercel Services is currently in beta.

### Deploy on Vercel

1. Push the project to GitHub and import it into Vercel as one project. Keep the project root at the repository root; do not set the root directory to `client` or `server` because `vercel.json` defines both services.
2. Create or connect a hosted PostgreSQL database. A database running on your computer (`localhost`) cannot be reached by Vercel.
3. Add these project environment variables in Vercel for Production and Preview as needed:
   - `DATABASE_URL`: the hosted PostgreSQL connection string.
   - `JWT_SECRET`: a unique random secret with at least 32 characters. Generate one locally with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` and enter it directly in Vercel.
   - `JWT_EXPIRES_IN`: optional; defaults to `8h`.
4. Leave `VITE_API_URL` unset for Vercel. The deployed client uses same-origin `/api` requests, which Vercel routes to the Express service.
5. Deploy. Vercel builds the Vite client and generates Prisma Client for the server. It does not automatically run database migrations.
6. Apply the existing migrations once the production `DATABASE_URL` is configured. For example, create or update `server/.env` locally with that URL, then run:

```powershell
npm run db:deploy -w server
```

This uses `prisma migrate deploy` and preserves the committed migration history. Do not use `prisma migrate dev` against production. Keep `server/.env` private. Use HTTPS and replace or remove the seeded demo credentials before public deployment. To run both Vercel services locally, install the Vercel CLI and run `vercel dev` from the repository root.

The migration command creates the schema but does not create accounts. For an initial production Admin and Vendor, set a private `SEED_PASSWORD` of at least 12 characters in the production environment and run `npm run db:seed -w server` once with the production database URL. Remove `SEED_PASSWORD` from Vercel after seeding. The seed script refuses to use the public development password in production.

## Current limitations

- Logout removes the token from browser storage; server-side token revocation and refresh-token rotation are not implemented.
- Low-stock notifications are calculated from product thresholds rather than persisted as notification records.
- The project does not yet include automated API or component tests.
