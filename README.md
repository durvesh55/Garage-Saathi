# Garage Saathi

Job cards, GST billing and parts management for small Indian auto garages. "Garage Saathi" is a placeholder name.

**Not built or not proven yet:** payments are never confirmed automatically, the WhatsApp Cloud sender cannot send, and the Tally file has not been tried in Tally.

## Setup

You need Node.js 22 or newer.

```
npm install
cp .env.example .env
npm run db:seed
npm run build
npm start
```

Open http://localhost:3000. To use it from a phone on the same Wi-Fi, open `http://<your computer's IP address>:3000`. Database migrations are applied when it starts. Signed-out visitors see the front page; signed-in staff can open it at `/#/welcome`. Its pictures are in `web/src/assets`.

`db:seed` loads a demo garage and prints its sign-in details. Add `-- --history` for six weeks of sample bills, which fills the charts. Skip the seed to start empty, and use `npm run db:migrate` if you only want the tables. The seed refuses to run when `NODE_ENV=production`.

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
| `npm run reset-link -- <email>` | Prints a password reset link |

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

## Job cards and estimates

1. Make a **job card** when the vehicle comes in, with the complaint and any parts and labour.
2. **Send estimate** opens WhatsApp with a link. The customer approves or declines without signing in, or staff record the answer.
3. Move the job along the board: waiting, in progress, ready, delivered.
4. **Make bill** turns the job into a draft bill, which is then issued as usual. Stock is reduced when the bill is issued, not before.

Changing the parts, quantities or prices cancels an earlier approval, so nobody is held to a price they did not see. Technicians can work on jobs, but only owners and managers can send estimates or record answers.

The estimate link needs `PUBLIC_BASE_URL`. Without it the message asks the customer to reply YES.

## UPI payments

Add your UPI ID in Settings. Unpaid bills then show a QR code for the exact balance, on screen, on the PDF and on the page customers open. **Scan one yourself first**, because the app cannot check who owns a UPI ID.

The app does not know when money arrives. Staff check their account and press **Record payment**. Confirming payments automatically needs an account with a payment gateway such as Razorpay.

## Branches

Owners can add branches and switch between them from the garage name at the top. Each branch has its own bills, bill numbers, customers, staff and stock. Every owner of one branch can open all of them. Managers and technicians stay in their own branch.

## Installing it on a phone

Open the app in the phone's browser and choose **Install app** or **Add to Home Screen**. Browsers only offer this over https (or on `localhost`). The app still needs a connection to work: no garage data is kept on the phone.

## Accounting

Reports has a sales register, HSN summary, GST summary and payments list, each with a CSV download.

**File for Tally** downloads sales and receipts with the ledgers they need. It has not been tried in Tally yet, so import it into a test company and check it with your accountant before using your real books. Ledger names are set in `server/modules/reports/tally.js`.

## AI helper

Staff type a sentence such as "oil and filter badla, aage ke brake pad naye" and get lines to check. Prices come only from your price book or from the sentence itself.

It is off by default. Turning it on sends the sentence and your price book's item names to Anthropic, and never customer details. Each request is billed to your Anthropic account, and each branch is limited to 40 requests in 15 minutes.

1. Set `AI_HELPER=true` in `.env`.
2. On your own computer, sign in with `ant auth login` (a Claude Console account). On a hosted server, set `ANTHROPIC_API_KEY` in `.env` instead.
3. Restart.

It uses Claude Opus 5.5. If that model declines a request, Anthropic automatically retries it on another Claude model.

## PDF bills and WhatsApp

An issued bill has a **View PDF** button and a **Send on WhatsApp** button. The second opens WhatsApp with the customer and message filled in, and staff press send.

WhatsApp links can only carry text, so the bill goes as a link to a page with the PDF and the UPI code. That link only works if customers can reach the app:

1. Host the app at an https address.
2. Set `PUBLIC_BASE_URL` in `.env` to that address, then restart.

Until then, messages contain the bill details without a link. Anyone who has a bill's link can open that bill, so treat the links as private.

PDFs can show English, Hindi and Marathi. Other Indian scripts need another Noto font added in `server/pdf/text.js`.

### Switching the WhatsApp provider

Set `WHATSAPP_PROVIDER` in `.env` and restart.

| Value | What happens |
|---|---|
| `link` (default) | Opens WhatsApp with the message ready. Needs no account |
| `cloud` | For the WhatsApp Business Cloud API. It reads the `WHATSAPP_CLOUD_*` settings but **cannot send yet**. `server/whatsapp/cloudSender.js` explains what is left |

## Forgotten passwords

**Forgot password?** on the sign-in screen emails a link that works once, for 60 minutes. To turn it on, set `SMTP_URL`, `MAIL_FROM` and `PUBLIC_BASE_URL` in `.env`.

Without email, whoever runs the server can make a link and pass it on:

```
npm run reset-link -- owner@example.com
```

Anyone with the link can take over that account, so check who is asking first. Owners can also set a new password for staff under Settings.

## Going live

Set `NODE_ENV=production` and serve the app over https, because sign-in cookies are then sent only over https. If it sits behind a proxy, set `TRUST_PROXY=1`. Back up the database file in `data/` regularly.

## Code layout

- `web/src/`: the screens, in Preact. `screens/` has one file per screen, with shared parts in `components/` and `lib/`
- `shared/`: money, GST, phone, GSTIN and date rules, for both the server and the browser
- `server/modules/`: one folder per feature, with `routes.js` for HTTP and validation and `service.js` for the rules
- `server/pdf/`: the PDF bill and its fonts (Noto Sans, under the licence in `fonts/OFL.txt`)
- `server/whatsapp/`: the message text and the two senders
- `server/db/`: connection, migrations and seed
- `tests/unit/` and `tests/api/`

## Moving to PostgreSQL

The schema and queries avoid SQLite-only features, but have not been run on PostgreSQL yet. To try it, run `npm install pg` and set `DATABASE_URL=postgres://...`.
