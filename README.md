<div align="center">

# 📋 Lead Distribution Web App

**A customer submits a service request → the system automatically assigns it to exactly 3 providers.**
Fair rotation, monthly quotas, pending-lead handling, and a subscription webhook — all built in.

[![Live Demo](https://img.shields.io/badge/🌐_Live_Demo-Open_App-2ea44f?style=for-the-badge)](https://lead-distribution-dusky.vercel.app/)
[![Dashboard](https://img.shields.io/badge/📊_Admin_Dashboard-View-0969da?style=for-the-badge)](https://lead-distribution-dusky.vercel.app/dashboard)

![Next.js](https://img.shields.io/badge/Next.js-000000?style=flat&logo=nextdotjs&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=flat&logo=typescript&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-06B6D4?style=flat&logo=tailwindcss&logoColor=white)
![Prisma](https://img.shields.io/badge/Prisma-2D3748?style=flat&logo=prisma&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/Supabase_PostgreSQL-3FCF8E?style=flat&logo=supabase&logoColor=white)
![Vercel](https://img.shields.io/badge/Vercel-000000?style=flat&logo=vercel&logoColor=white)

</div>

---

## ✨ Features at a Glance

| Feature | What it does |
| --- | --- |
| 🎯 **Auto distribution** | Every lead goes to exactly **3 providers** by fixed rules |
| 🔄 **Fair rotation** | Rotation cursor saved in DB — survives restarts, never repeats unfairly |
| 📦 **Monthly quota** | Each provider gets **10 leads/month**; quota-full providers are skipped |
| 🚫 **Duplicate protection** | Same mobile + same service is rejected; different service is allowed |
| ⏳ **Pending leads** | Unassignable leads are saved with a reason + **Retry Assignment** button |
| 📊 **Live dashboard** | Admin panel auto-refreshes every **3 seconds** |
| 💳 **Subscription webhook** | ₹999 dummy payment with signature check + duplicate protection |
| 🧪 **Test controls** | Mark providers inactive / fill quota to test edge cases live |

---

## 🧑‍💼 Customer Form

The home page is a simple **"Request a Service"** form:

- **Full name**
- **Mobile number** (validated: exactly 10 digits)
- **City**
- **Service** — Service 1, Service 2, or Service 3
- **Description**

On submit, the lead is saved and distributed automatically. The customer only sees a simple confirmation:

> ✅ *"Your request has been received. A provider will contact you soon."*

Internal details — which providers got the lead, or whether it is pending — are **never shown to the customer**.

---

## 🎯 Distribution Rules

There are **3 services** and **8 providers**. Every assigned lead goes to exactly **3 providers**:

| Service | ⭐ Mandatory providers | 🔄 Remaining spots by rotation from |
| --- | --- | --- |
| **Service 1** | Provider 1 | Providers 2, 3, 4 |
| **Service 2** | Provider 5 | Providers 6, 7, 8 |
| **Service 3** | Providers 1 and 4 | Providers 2, 3, 5, 6, 7, 8 |

**Provider–service mapping (seed data):**

- Providers **1–4** → Service 1 and Service 3
- Providers **5–8** → Service 2 and Service 3

Rotation is **fair and persistent**: a cursor is stored in the database per service, so the next lead continues from where the previous one stopped — even after a server restart. Inactive or quota-full providers are never assigned.

---

## 📦 Quota

- Each provider has a monthly quota of **10 leads**.
- Every assignment increases that provider's used count by 1.
- Quota is tracked **per month** — a new month effectively resets usage.
- A provider at **10/10** is quota-full and is skipped in distribution.

---

## 🚫 Duplicate Rule

- ❌ Same mobile + **same service** → rejected, enforced by a unique constraint on `(mobile, serviceId)`:
  > *"A request for this service from this number already exists."*
- ✅ Same mobile + **different service** → allowed.

---

## ⏳ Pending Leads

If a lead cannot be assigned, it is **not lost** and the rules are **never silently broken**. It is saved as `PENDING` with the exact reason, for example when a mandatory provider is inactive or quota-full:

> ⚠️ *Mandatory provider(s) unavailable (inactive, quota full, or unmapped): 1*

- Pending leads appear in their own **"Pending Leads"** section on the dashboard, with customer details and reason.
- The customer still sees the normal success message — pending is an internal state.
- Each pending lead has a **Retry Assignment** button that runs the same distribution logic again:
  - ✅ Providers available → lead assigned, usage + rotation updated, reason cleared.
  - ⏳ Still unavailable → lead stays pending with the updated reason.
- Pending leads do **not** auto-assign when a provider becomes active again — the admin retries them.

---

## 📊 Dashboard (Admin Panel)

The dashboard is an **admin panel** showing:

- 👥 All **8 providers** — status (Active/Inactive), quota, used, left, progress bar, quota month
- ⏳ **Pending leads** with reasons and Retry Assignment buttons
- ✅ **Assigned leads** — customer name, mobile, city, service, assigned providers
- 🔍 **Search** by customer name or mobile number
- 🎛️ **Filter** by service
- 💳 **Subscription payments** with status
- 🧪 **Test controls** (below)

It **auto-refreshes every 3 seconds**, so new leads and quota changes appear without reloading.

---

## 💳 Subscription Payment & Webhook

Providers can buy a subscription to reset their quota. This is a **simulation** — no real money moves.

1. Each provider card has a **Subscribe** button with the dummy price **₹999** *(the assignment did not specify a price, so ₹999 is only a test value)*.
2. Clicking Subscribe creates a **pending payment**.
3. Two test buttons simulate the payment gateway webhook: **Payment Success** / **Payment Fail**.
4. The webhook **verifies a secret signature** before accepting the result — a wrong signature is rejected and quota does not change.
5. ✅ **Success** → payment marked `SUCCESS`, provider's used count resets to 0, full quota of 10 available again.
6. ❌ **Fail** → payment marked `FAILED`, quota unchanged.
7. 🛡️ **Duplicate protection** — the same webhook sent again is recognised as already processed. Quota is never reset twice for one payment, and a failed payment cannot later become a success.
8. Processed payments no longer show the Success/Fail buttons — only pending ones do.

---

## 🧪 Test Controls

So a reviewer can test edge cases without touching the database:

- **Mark Inactive / Mark Active** — see pending-lead behaviour when a mandatory provider is unavailable
- **Fill Quota (10/10)** — make a provider quota-full
- **Reset Quota** — bring usage back down

---

## 🗄️ Database Design

| Table | Purpose |
| --- | --- |
| `Service` | The 3 services, unique name |
| `Provider` | Active flag, monthly quota (default 10), quota month, used count |
| `ProviderService` | Which providers serve which services, unique per pair |
| `Lead` | Customer details, status (`ASSIGNED` / `PENDING`), pending reason; unique on `(mobile, serviceId)` |
| `Assignment` | Which providers got which lead, unique per pair, notification status fields |
| `Rotation` | One row per service storing the rotation cursor |
| `Payment` | Subscription payments per provider with amount and status |
| `PaymentEvent` | Processed webhook events with unique event key (duplicate protection) |
| `WebhookAttempt` | Record of webhook attempts |

> 🔒 Lead creation, provider selection, assignments, quota updates, and rotation updates all happen inside a **single database transaction** with rows locked in a consistent order — so concurrent leads cannot over-assign a provider or break the rotation.

---

## 🔌 API Routes

| Route | Purpose |
| --- | --- |
| `POST /api/leads` | Create and distribute a lead |
| `GET /api/dashboard` | Providers, leads, and payments for the dashboard |
| `POST /api/payments` | Create a pending subscription payment |
| Payment test-webhook route | Simulates the gateway webhook for success/fail testing |
| Webhook route | Verifies secret signature and processes payment results |

---

## 🚀 Running Locally

**1. Install dependencies**

```bash
npm install
```

**2. Create a `.env` file** *(values are never committed to the repo)*

```
DATABASE_URL=
WEBHOOK_SECRET=
TEST_TOOLS_SECRET=
```

**3. Create tables with Prisma, then seed** *(3 services, 8 providers, 16 mappings)*

```bash
npx tsx prisma/seed.ts
```

**4. Start the dev server**

```bash
npm run dev
```

**5. Open**

- 🏠 Customer form → http://localhost:3000
- 📊 Admin dashboard → http://localhost:3000/dashboard

---

## 🔮 Real-World Improvements

Things I would change for a production system:

- 🔐 **Dashboard behind login** — right now it is open so the reviewer can test it; in real use it would require admin login, because it shows customer names and mobile numbers.
- 👤 **Provider-specific view** — each provider logs in and sees only their own assigned leads, not every customer's details.
- ♻️ **Quota carry-forward** — currently a subscription resets used count to 0. Leftover quota should carry forward and add to the new quota instead of being lost, otherwise a provider pays for 10 but effectively gets fewer. A cleaner model is separate permanent subscription quota + monthly quota.
- 💳 **Real payment gateway** instead of the simulated webhook, keeping the same signature verification and duplicate protection.
- 📩 **Real provider notifications** (email / SMS / WhatsApp) on assignment, instead of simulated notification status.

---

<div align="center">

**Built with Next.js · TypeScript · Tailwind CSS · Prisma · Supabase PostgreSQL · Vercel**

🌐 [Live Demo](https://lead-distribution-dusky.vercel.app/) · 📊 [Admin Dashboard](https://lead-distribution-dusky.vercel.app/dashboard)

</div>
