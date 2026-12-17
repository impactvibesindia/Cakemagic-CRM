# Cake Magic CRM

A CRM for a cake shop, built only with **MongoDB, Express, React and Node**.

- `server/` - Express API on MongoDB (mongoose). Passwords, sessions and `.env` loading use Node's built-in modules, so the only packages are `express` and `mongoose`.
- `client/` - React screens with plain CSS. Charts and icons are drawn in SVG by hand: no UI kit, chart library or icon pack. Vite is only the tool that builds the React files.

## Run it

Needs Node 22+ and MongoDB (local `mongodb://127.0.0.1:27017` by default).

```bash
npm run install:all        # installs server and client packages
cp server/.env.example server/.env   # then set AUTH_SECRET and ADMIN_PASSWORD
npm run seed               # first admin login + starter cake menu
npm run demo               # optional: sample leads, customers and orders
npm run dev                # API on :5010, screens on http://localhost:5190
```

`npm run demo:clear` removes only the sample data.

There is no sign-up page. The admin adds everyone else under **Team**.

## What's inside

| Screen | What it does |
| --- | --- |
| Sign in | Split screen: a gold line drawing of a cake that draws itself on a dark brand panel, and a clean sign-in form. Signing in widens the brand panel across the screen before the workspace opens. |
| Dashboard | Orders due today, month sales, new leads, balance to collect, lead sources (donut), pipeline by stage, top flavours, today's orders, follow-ups due, next 7 days against daily capacity, upcoming birthdays and anniversaries with a WhatsApp wish button. |
| Leads | Source filter (Instagram, Facebook, WhatsApp, Website, Walk-in, Phone, Referral) with counts, a drag-and-drop pipeline (New → Contacted → Tasting → Quoted → Won / Lost) and a list view. Each lead holds the cake they want, budget, event date, follow-up date, owner, the conversation and quick WhatsApp / call / profile links. **Create order** turns a lead into a customer and an order in one step. |
| Lead sources | Where leads come from and how to connect each channel (see below). |
| Orders | Kitchen board (New → Accepted → Preparing → Ready → Delivered), month calendar with daily capacity, and a filterable list. Orders hold several cakes (flavour, weight, shape, tiers, eggless, message on the cake), pickup or delivery, advance and part payments, a WhatsApp status message and a printable kitchen ticket. New website orders wait in the **New** column with **Accept** / **Reject**; the sidebar shows how many are waiting and a pop-up appears when one arrives (checked every 30 seconds). |
| Customers | Order count, total spent, last order, birthdays, anniversaries, eggless preference, favourite flavour, tags and full history. |
| Cake menu | Items with photo link, flavours, price per kg / piece / box or several sizes, and eggless extra. Prices fill in automatically on orders. |
| Website (admin) | Controls the customer website: **Products** (show/hide, bestseller, click-to-edit prices, sizes and MRP), **Product types** (add, rename, reorder, hide, remove with items moved), **Cake options** (the flavours, cake types, categories, weights and shapes customers pick for a cake: switch off, add, extra price per kg), **Offers** (coupon codes: % off with a cap, ₹ off, free delivery, minimum order, dates, usage limit) **Storefront** (orders open/closed, delivery fee, free delivery above, minimum order, hours needed to bake, announcement, banner, opening hours, map / WhatsApp / Instagram / Facebook links, mobile login on or off) and **Customer logins** (who signed up on the website, their order count, block / unblock). |
| Team / Settings | Staff accounts, bakery details, WhatsApp number, daily capacity, your password. |

## Getting leads from Instagram, Facebook and WhatsApp

Everything lives on the **Lead sources** page.

1. **Enquiry form links (works straight away).** A public form at `/enquiry`. Each channel has its own link (`/enquiry?src=instagram`, `?src=facebook`, `?src=whatsapp`, …). Put them in the Instagram bio, the Facebook Page button, the WhatsApp Business auto-reply and on the website. Every enquiry lands in Leads tagged with the channel it came from.
2. **WhatsApp click-to-chat.** A `wa.me` link to the bakery's number with the first message typed in, for Instagram, Facebook and ads.
3. **Meta connection (automatic).** One webhook, `/api/meta/webhook`, turns these into leads within seconds:
   - Instagram DMs
   - Messenger chats
   - WhatsApp chats
   - Facebook and Instagram lead-ad forms

   Every event is checked against the app secret before it is saved. Setup steps are on the page. Meta only delivers to a public `https` address, and the app needs Meta's App Review before it receives messages from customers outside your team.
4. **API for other tools.** For Zapier, Make, a chatbot or a website server:

   ```
   POST /api/capture/lead
   X-Capture-Key: <key from Lead sources>
   Content-Type: application/json

   { "source": "instagram", "name": "Isha", "handle": "isha.bakes", "message": "1.5kg red velvet for Saturday?" }
   ```

If the same phone number, email, handle or chat already has an open lead, a new message is added to that lead instead of creating a duplicate, and its follow-up moves to today.

## Customer website

The website in `../Website` reads its menu from `GET /api/public/store` and places orders with
`POST /api/public/orders`. Every price, coupon and delivery fee is worked out again on the server,
so the website cannot change what a customer pays. Website orders appear on the Orders board as **New** with
source **Website**. When you move an order (Accepted → Preparing → Ready → Delivered) the customer
sees it on the website's tracking page and under My account.

### Customer login (mobile number + OTP)

Customers log in on the website with their mobile number and a 6-digit code sent by SMS. A number
logging in for the first time is asked for a name, which creates the account (linked to the CRM
customer with the same number). With login switched on (Website › Storefront), every online order
comes from a verified number; switch it off to let anyone order with a name and phone number.

Pick the SMS service with `OTP_PROVIDER` in `server/.env` (details in `.env.example`):

- `console`: **testing only.** No SMS is sent; the code is printed in the API terminal and shown on
  the login screen. It refuses to run when `NODE_ENV=production`.
- `fast2sms`: Fast2SMS OTP API. Set `FAST2SMS_API_KEY` and `FAST2SMS_OTP_ID`.
- `http`: any other SMS service (MSG91, 2Factor, your own gateway) that sends with a web link.
  Set `OTP_HTTP_URL` with `{phone}`, `{phone91}` and `{otp}` in it, and if needed
  `OTP_HTTP_METHOD`, `OTP_HTTP_HEADERS`, `OTP_HTTP_BODY` and `OTP_HTTP_OK`.

SMS in India needs a DLT-registered OTP template; the SMS provider helps you set it up. Codes last
5 minutes, can be resent after 30 seconds, allow 5 wrong tries, and only a hash of each code is kept.

For a website on another address, set `WEBSITE_ORIGINS` in `server/.env` (comma separated).

## MongoDB Atlas

Keep the database name in the address, or everything lands in a database called `test`:

```
MONGODB_URI=mongodb+srv://USER:PASSWORD@cluster0.xxxxx.mongodb.net/cakemagic_crm?retryWrites=true&w=majority&appName=Cluster0
```

If the API cannot connect, it prints a hint. The usual causes:
- **IP not allowed**: Atlas > Network Access > add this computer's IP address. Home and mobile IPs change often.
- **Wrong username or password**: Atlas > Database Access. URL-encode special characters in the password.
- **Empty database**: run `npm run seed` once against Atlas to create the admin login and starter menu.

## Production

```bash
npm run build    # builds client/dist
npm start        # the API also serves the built screens (and /enquiry) on PORT
```

Set `NODE_ENV=production` (secure cookies), a fresh `AUTH_SECRET`, your `MONGODB_URI`, and `TRUST_PROXY=1` behind a proxy. The enquiry links and the Meta webhook need this public address.
