# Ghostwriting Roadmap — Paystack Delivery Webhook

This is what makes delivery of the roadmap actually secure. Instead of the
landing page linking straight to a PDF (which anyone with the link could open
without paying), Paystack calls this webhook *after it has verified the
payment on its own servers*, and this webhook emails the PDF as an
attachment. The file itself is never hosted at any public URL.

## What you need before you start

- A free [Vercel](https://vercel.com) account (or Netlify — see note at the bottom).
- A free [Resend](https://resend.com) account, for sending the email.
- Your Paystack **Secret Key** (Dashboard → Settings → API Keys & Webhooks).
  This is different from the Public Key already in the landing page — the
  secret key must never appear in the landing page or any browser code.

## Deploy in 5 steps

1. **Push this folder to a GitHub repo** (or use the Vercel CLI directly —
   run `npx vercel` from inside this folder and follow the prompts; either
   works).

2. **Import the repo into Vercel** (New Project → select the repo → Deploy).
   No build settings needed — it's a single serverless function.

3. **Add environment variables** in Vercel: Project → Settings →
   Environment Variables. Add the three from `.env.example`:
   - `PAYSTACK_SECRET_KEY`
   - `RESEND_API_KEY`
   - `FROM_EMAIL`

   Redeploy after adding them (Vercel doesn't pick up new env vars on an
   existing deployment automatically).

4. **Copy your deployed function's URL.** It will look like:
   `https://your-project-name.vercel.app/api/webhook`

5. **Register it with Paystack.** Dashboard → Settings → API Keys &
   Webhooks → Webhook URL → paste the URL from step 4 → Save.

## Test it

1. Keep Paystack in **test mode** and use a [Paystack test
   card](https://paystack.com/docs/payments/test-payments/) on the landing
   page checkout.
2. Complete a test payment.
3. Check the inbox of the email you used — you should get the roadmap PDF
   within a few seconds.
4. Check Vercel → your project → Logs if nothing arrives; the log will show
   exactly which step failed (bad signature, amount mismatch, Resend error).

Once that works, switch the landing page's `PAYSTACK_PUBLIC_KEY` to your
`pk_live_...` key and this webhook's `PAYSTACK_SECRET_KEY` to your
`sk_live_...` key, and you're live.

## Optional: harden pricing

Right now the checkout amount (₦15,000) is set in the browser, in the
landing page's JavaScript, before Paystack is called. This webhook checks
that the amount Paystack confirms matches ₦15,000 before sending the PDF —
but a tampered browser could still get Paystack to *process* a lower
charge, since Paystack trusts the amount it's given at that point.

If you want to close that gap completely, the standard fix is to move the
"start a transaction" call to a small server endpoint of your own (using
Paystack's Transaction Initialize API with the amount hardcoded
server-side), and have the landing page redirect to the `authorization_url`
that returns, instead of setting the amount in the browser. Happy to build
that next if you want it — it's a similar-sized piece of work to this one.

## Using Netlify instead of Vercel

The handler in `api/webhook.js` uses Vercel's request/response conventions.
On Netlify you'd move the same logic into `netlify/functions/webhook.js`
and adjust the raw-body handling to Netlify's format (`event.body`,
`event.isBase64Encoded`). Say the word if you'd rather have a Netlify
version and I'll adapt it.
