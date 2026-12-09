---
sources:
  - app/commissions/page.tsx
  - app/api/commissions/route.ts
features:
  - commissions-estimator
permissions:
  - "all retail roles"
  - "December 2026 comp plan"
verified: 2026-12-09
---
# Commissions Estimator

## What is the Commissions Estimator?
A calculator that lets you estimate your daily and monthly commissions based on the current compensation plan. Enter your sales numbers and see your estimated payout.

## Who can use it?
All retail roles can access the Commissions Estimator from the More menu.

## How do I use it?
1. Go to **Commissions Estimator** from the More menu.
2. Use the **Daily Entry** tab to enter your sales numbers for each day.
3. Switch to the **Monthly Summary** tab to see your full monthly commission breakdown.

## Current Comp Plan (December 2026 — payout 12/30)

### Voice Bucket Rate (matrix)
Your **Bucket** = Voice + HSI + Promo10 activations. BTS and MiM do NOT count toward bucket.
Your **Accessory Revenue** determines which revenue tier you're in.
The intersection of your bucket tier and revenue tier determines your **voice activation rate**.

| Accessory Revenue | 0–49 Acts | 50–74 Acts | 75+ Acts |
|---|---|---|---|
| Under $750 | $3 | $4 | $5 |
| $750–$1,499 | $4 | $5 | $6 |
| $1,500–$2,999 | $5 | $7 | $8 |
| $3,000+ | $6 | $8 | $9 |

**Important:** Bucket rate applies to VOICE ACTIVATIONS ONLY (New + BYOD + Reactivations).

### Base Pay ($3 flat)
- **$3** per BTS
- **$3** per Promo10
- **$3** per Upgrade

Base pay is flat — not affected by bucket rate or accessory revenue.

### Features ($1 flat)
- **$1** per Complete Protection
- **$1** per HD Video

### Spiffs
- **$5** per HSI
- **$30** per MiM line ($15 spiff + $15 upfront)
- **-$100** if no MiM sold for the month

### Key Details
- BUCKET = Voice + HSI + Promo10
- ALL voice activations pay at the bucket rate you land in
- BTS and MiM do NOT count toward your bucket
- Bucket payout applies to voice activations only

## Revenue Inputs
The estimator has two revenue fields:
- **Total Revenue** — For tracking purposes only.
- **Accessory Revenue** — Drives your voice bucket rate tier.

## Is this my actual pay?
No. The estimator gives you an approximate estimate based on the compensation plan loaded into the app. Your actual commissions are calculated by payroll. Use this as a guide to track your daily performance.

The calculator is hardcoded to the **December 2026 comp plan**. It does not auto-update when the comp plan changes — it requires a code update.
