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

Open the app in the phone's browser and choose **Install app** or **Add to Home Screen**. Browsers only offer this over https (or on `localhost`).

## Working without internet

Open the app once with internet after installing or updating it. After that it opens without a connection.

| Without internet | What happens |
|---|---|
| Jobs, Bills and any screen you have opened before | Show the last saved copy, with a notice that it may be out of date |
| Customers and the price book | Can be searched (up to 5,000 of each) |
| New customers, vehicles, job cards and draft bills | Are saved on the phone and upload when the internet is back and the app is open |
| Issuing bills, payments, stock, photos, PDFs and WhatsApp | Need a connection |

Entries that have not uploaded are listed under **Waiting to upload**, from the notice at the top. If the server refuses one, such as a vehicle that someone else has added since, it stays there with the reason until you correct or delete it. An entry sent twice on a weak connection is saved once.

**This keeps customer and bill details on the phone**, so use a screen lock. Staff accounts and passwords are never kept. Signing out clears everything, and warns first if something has not uploaded. If a sign-in is ended from elsewhere, the copies are cleared the next time the phone is online. Saved copies stop being shown after 14 days.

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

While money is due, the message lists the ways to pay: your UPI ID (from Settings) and paying at the garage. The "vehicle is ready" message includes the same once the job's bill is issued. WhatsApp does not make UPI links tappable, so the **Pay with a UPI app** button is on the page the message links to.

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

## Front page pictures

The public front page shows real screenshots of the app, in light and dark, in `web/src/assets` (`home-wide`, `home-phone`, `jobs-phone`, each with a `-dark` copy). When the screens change, seed a fresh database with `npm run db:seed -- --history`, start the server, sign in as the demo owner, and take 1280x800 and 390x800 screenshots of Home and Jobs in both colour schemes. Save them as WebP under the same names, then rebuild with `npm run build`.

## Cash book, purchases and advances

**Cash book** (owners and managers) has three parts:

- **Day book:** money received and paid out on a day. Bill payments and advances appear by themselves; add expenses and other money by hand. Entries are voided, never deleted. **Send today's summary** opens WhatsApp with the day's totals.
- **Purchases:** parts bought. Saving one adds the stock and records what was paid. Cancelling takes the stock back.
- **Suppliers:** what is still owed to each one. Pay later with **Money out > Supplier payment**.

On a job card, **Take advance** records money before the bill. It goes onto the bill when the bill is issued, and shows on the estimate message.

## Photos and speaking

- A job card can hold up to 8 photos. The customer sees them on the estimate link before approving.
- **Speak** turns speech into text in Hindi, Marathi or English, for the complaint and for the AI helper note. It uses the browser's speech service (in Chrome, Google's), needs a connection, and is hidden on browsers without it.
- Photos are stored in the database. With many garages, move them to file storage.

## Front desk and customers

- **Counter sale** (Bills screen): a bill for someone who leaves no details. It has no WhatsApp
  send and is left out of reminders and the customer list.
- **Appointments** (from the Jobs screen): the garage gets a booking page link to share. Requests
  wait until someone accepts them. Visits can be up to 60 days ahead, and at most 50 requests can
  wait at once.
- **Live tracking** (job card): the customer sees the stage the work has reached. The tracking link
  and the estimate link use the same token. Sending it on WhatsApp needs `PUBLIC_BASE_URL`.
- **Ratings:** the bill link asks for 1 to 5 stars, once. See them under Reports, Feedback.
- **Wishes and offers** (Reminders screen): write one message and open it for each customer in
  WhatsApp. Nothing is sent automatically.
- **Purchase orders** (Cash book, Orders): send an order to a supplier on WhatsApp. "Received"
  records the purchase and adds the stock.
- **Staff salary** (Settings): set a monthly salary and record what was paid. Payments go into the
  cash book.
- **Reports:** stock, jobs, vehicles and feedback sit beside the money reports.

## Hindi

The **हिंदी** button (top bar, "More" on phones, and customer pages) switches the screens to Hindi.
The choice is kept on that device. The words are in `web/src/lib/hindi.js`, keyed by the English
text; a phrase missing there shows in English. Estimates, bills and reminders sent to customers,
and PDFs, stay in English. Have a Hindi speaker at the garage check the wording.

## Reminders

Open **Reminders** (owners and managers). It has two lists:

- **Service due.** Set "Next service due" on a bill, in the editor or later with **Set date** on the bill page. The vehicle appears 14 days before that date and stays until it has a newer bill. **Not needed** removes it.
- **Unpaid bills.** Bills that still have money due after 3 days, oldest first. Recording the payment removes them.

**Remind** opens WhatsApp with the message ready, like bills do, and the list then shows when the customer was last reminded. Nothing is sent by itself. The two timings are `UPCOMING_DAYS` and `UNPAID_AFTER_DAYS` in `server/modules/reminders/service.js`. `npm run db:seed -- --history` adds sample customers for both lists.

## Forgotten passwords

**Forgot password?** on the sign-in screen emails a link that works once, for 60 minutes. To turn it on, set `SMTP_URL`, `MAIL_FROM` and `PUBLIC_BASE_URL` in `.env`.

Without email, whoever runs the server can make a link and pass it on:

```
npm run reset-link -- owner@example.com
```

Anyone with the link can take over that account, so check who is asking first. Owners can also set a new password for staff under Settings.

## Signing in with a WhatsApp code

People can sign in, or choose a new password, with a code sent to them on WhatsApp. The codes come from your own [OpenWA-OTP](https://github.com/UmangSattawan/OpenWA-OTP) server, a separate program you run next to this one:

1. Run OpenWA-OTP and open its console. Under **Auth**, link a spare WhatsApp number; its free mode uses WhatsApp Web unofficially, and the number can get banned. Under **Apps**, create an app and copy its key.
2. Set `OTP_SERVICE_URL` (the OpenWA-OTP address), `OTP_APP` (the app's slug) and `OTP_API_KEY` in `.env`, then restart. The key stays on this server and never reaches a browser.
3. Each person then opens **Your WhatsApp number** (in **More** on a phone, or the send icon at the top on a computer) and adds their number, confirming it with a code.

The sign-in screen then shows **Sign in with a WhatsApp code**, and **Forgot password?** offers a WhatsApp code too. Codes only go to numbers confirmed this way, wrong codes count towards the same 15-minute lock as wrong passwords, and the reply never shows whether a number has an account. Leave the three settings empty to turn it off.

## Showing a demo on Vercel

The repository is ready to deploy on Vercel for a demo. `vercel.json` publishes `web/dist` and runs the API from `api/index.js` as one function with a demo garage.

1. In Vercel choose **Add New > Project**, import this repository, and leave the settings as they are.
2. After the first deploy, open the address Vercel gives you. The sign-in page has a **Use the demo owner login** button.
3. Optional settings under **Settings > Environment Variables**: `PUBLIC_BASE_URL` (your own domain, otherwise the Vercel address is used for WhatsApp links) and `ALLOW_SIGNUP=false` to stop strangers registering.

Vercel functions have no permanent disk, so the demo garage is rebuilt in a temporary database whenever the function starts cold. That happens after a quiet spell, and the first page after it takes a few seconds. **Anything added during a demo is lost then**, and the app shows a banner saying so. Don't use this for a garage's real bills. For real use, run it on a host with a disk, as described under Going live.

## Security

What the app does to protect garages' data, and what to know when running it.

- **Roles are checked on the server** for every request, and every record is filtered by garage. A test tries each route with another garage's IDs.
- **Prices, totals and payments are worked out on the server.** The browser cannot send its own totals, statuses or garage ID, and odd quantities, prices and discounts are refused.
- **Sign-in:** passwords need 10 characters and are not stored in plain text. Five wrong passwords in a row lock that account for 15 minutes, and Settings lists recent sign-ins, wrong passwords and locks for the owner. Sign-ups, sign-ins and reset emails are rate limited per visitor.
- **Limits:** each signed-in person is limited to 300 requests a minute, and reports, exports and PDFs to 30. Reports cover at most 400 days. The customer links `/b/...` and `/api/public/...` share one limit per visitor.
- **Requests from other websites** are refused for anything that changes data. Cookies are `HttpOnly` and `SameSite=Lax`, and `Secure` in production.
- **Customer links** (bills and estimates) are long random tokens. Set `PUBLIC_LINK_DAYS` to make them expire, for example 180. Sending the message again gives the customer a new working link.
- **Headers:** the server sends a strict Content Security Policy and other protective headers. On Vercel, `vercel.json` sends the same for the pages.

Limits to know about:

- Rate limits are counted in each server's memory, so they are per server. Running several servers needs a shared store such as Redis.
- Registering with an email that is already taken says so. Hiding that needs email confirmation.
- Demo mode (`DEMO_MODE=true`, used for the Vercel demo) loads accounts with a public password. The app refuses it with `DATABASE_URL`, in production, and on PostgreSQL.
- Run `npm audit` now and then, and keep packages up to date.

## Going live

Set `NODE_ENV=production` and serve the app over https, because sign-in cookies are then sent only over https. If it sits behind a proxy, set `TRUST_PROXY=1`. Back up the database regularly (see below).

## Code layout

- `web/src/`: the screens, in Preact. `screens/` has one file per screen, with shared parts in `components/` and `lib/`
- `shared/`: money, GST, phone, GSTIN and date rules, for both the server and the browser
- `server/modules/`: one folder per feature, with `routes.js` for HTTP and validation and `service.js` for the rules
- `server/pdf/`: the PDF bill and its fonts (Noto Sans, under the licence in `fonts/OFL.txt`)
- `server/whatsapp/`: the message text and the two senders
- `server/db/`: connection, migrations and seed
- `tests/unit/` and `tests/api/`

## Putting it online (Vercel and PostgreSQL)

1. Create a PostgreSQL database (for example at neon.tech), in a region near India. Copy its
   connection address. It contains the password, so never commit it.
2. In the Vercel project, under Settings, Environment Variables, add for Production:
   `DATABASE_URL` (that address, ending `?sslmode=require`) and `NODE_ENV=production`. Set the
   function region close to the database.
3. Redeploy. Demo mode switches off by itself and the tables are created on the first visit.
4. Open the site and register the garage. Then add `ALLOW_SIGNUP=false` and redeploy, so that
   strangers cannot create garages.
5. On each phone: open the site, then **Install app** (Android, Chrome) or Share,
   **Add to Home Screen** (iPhone, Safari).

For **Forgot password?** emails, also add `SMTP_URL` and `MAIL_FROM` for Production **together**, then
redeploy. The site will not start with only `SMTP_URL`. With Gmail, turn on 2-Step Verification, make an app
password at myaccount.google.com/apppasswords, and use it without its spaces:
`smtps://you%40gmail.com:apppassword@smtp.gmail.com:465` (`%40` stands for the @ in your address).
`PUBLIC_BASE_URL` is only needed if you use your own domain.

To move what is already on this computer instead of starting empty, do this before step 4, and do
not register: `npm run db:copy -- data/garage.sqlite "postgres://..."`.

Vercel's free plan is for non-commercial use, so a garage that relies on the app needs a paid plan
or another Node host.

## Backups and PostgreSQL

`npm run db:copy -- <from> <to>` copies everything between two databases, each a SQLite file or a
`postgres://` address. The destination must be empty. Sign-ins and reset links are not copied.

- Back up: `npm run db:copy -- "postgres://..." data/backup/2026-12-31.sqlite`
- Restore: the same command the other way round, into a new, empty database.

Keep a copy somewhere other than this computer, and try a restore once. The tests run on SQLite.
To run them on PostgreSQL, set `TEST_DATABASE_URL` to a throwaway server: each test file creates
its own database there.
