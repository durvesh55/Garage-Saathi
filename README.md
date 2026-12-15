# Garage Saathi

Billing and parts management for small Indian auto garages. "Garage Saathi" is a placeholder name.

**Status:** the API and web screens are built. The PDF bill and WhatsApp sending come next.

## Setup

You need Node.js 22 or newer.

```
npm install
cp .env.example .env
npm run db:seed
npm run build
npm start
```

Open http://localhost:3000. To use it from a phone on the same Wi-Fi, open `http://<your computer's IP address>:3000`. Database migrations are applied when it starts.

`db:seed` loads a demo garage and prints its sign-in details. Skip it to start empty, and use `npm run db:migrate` if you only want the tables. The seed refuses to run when `NODE_ENV=production`.

## Commands

| Command | What it does |
|---|---|
| `npm start` | Runs the server |
| `npm run build` | Builds the web screens into `web/dist`, which the server serves |
| `npm run dev` | Runs the server and restarts it when a file changes |
| `npm run dev:web` | Serves the screens with live reload on port 5173. Run it beside `npm run dev` |
| `npm test` | Runs all tests, on in-memory databases that never touch your data |
| `npm run db:migrate` | Creates or updates the tables |
| `npm run db:seed` | Loads demo data |

Settings are explained in `.env.example`.

## Units used by the API

Every number is a whole number, so amounts are never rounded by accident.

| Value | Unit | Example |
|---|---|---|
| Money | paise | ₹420.00 is `42000` |
| Quantity and stock | thousandths | 3.5 litres is `3500` |
| GST rate and percentage discount | basis points | 18% is `1800` |

## How bills work

- A **draft** can be edited or deleted and has no number.
- **Issuing** gives it the next number (such as `GS/26-27/0001`), locks it and reduces stock. Numbers restart on 1 April.
- **Payments** move it to `partially_paid`, then `paid`.
- **Cancelling** keeps the bill and its number, returns the stock and voids its payments. Cancelled bills are left out of totals and reports.
- A garage with no GSTIN in its settings charges no GST.

## Code layout

- `web/src/`: the screens, in Preact. `screens/` has one file per screen, with shared parts in `components/` and `lib/`
- `shared/`: money, GST, phone, GSTIN and date rules, for both the server and the browser
- `server/modules/`: one folder per feature, with `routes.js` for HTTP and validation and `service.js` for the rules
- `server/db/`: connection, migrations and seed
- `tests/unit/` and `tests/api/`

## Moving to PostgreSQL

The schema and queries avoid SQLite-only features, but have not been run on PostgreSQL yet. To try it, run `npm install pg` and set `DATABASE_URL=postgres://...`.
