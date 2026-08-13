// api/webhook.js
//
// Paystack calls THIS endpoint directly, server-to-server, after it has
// already verified the payment on its own end. That's what makes this
// secure: nothing here trusts anything the customer's browser sent.
//
// Flow:
//   1. Paystack sends a POST here on every event (we only act on "charge.success").
//   2. We verify the request really came from Paystack using the signing secret.
//   3. We double-check the amount/currency match what the roadmap actually costs.
//   4. We email the PDF as an attachment straight from this server's filesystem —
//      the file is never hosted at any public URL, so there's nothing to guess or share.

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

// Vercel: turn off automatic body parsing so we can read the raw bytes.
// Paystack's signature is computed over the exact raw JSON string it sent —
// re-serializing a parsed object can produce different bytes and break verification.
module.exports.config = {
  api: {
    bodyParser: false,
  },
};

const EXPECTED_AMOUNT_KOBO = 15000 * 100; // ₦15,000 — keep in sync with the landing page price
const EXPECTED_CURRENCY = "NGN";

function getRawBody(req) {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", (chunk) => (data += chunk));
    req.on("end", () => resolve(data));
    req.on("error", reject);
  });
}

module.exports = async (req, res) => {
  if (req.method !== "POST") {
    return res.status(405).send("Method not allowed");
  }

  const rawBody = await getRawBody(req);

  // ---- 1. Verify this request actually came from Paystack ----
  const secret = process.env.PAYSTACK_SECRET_KEY;
  if (!secret) {
    console.error("PAYSTACK_SECRET_KEY is not set");
    return res.status(500).send("Server misconfigured");
  }
  const expectedSignature = crypto.createHmac("sha512", secret).update(rawBody).digest("hex");
  const signature = req.headers["x-paystack-signature"];

  if (!signature || expectedSignature !== signature) {
    console.warn("Webhook signature mismatch — rejecting");
    return res.status(401).send("Invalid signature");
  }

  const event = JSON.parse(rawBody);

  // ---- 2. Only act on successful charges ----
  if (event.event !== "charge.success") {
    return res.status(200).send("Ignored (not a charge.success event)");
  }

  const { amount, currency, customer, reference, status } = event.data;

  if (status !== "success") {
    return res.status(200).send("Ignored (status not success)");
  }

  // ---- 3. Defensive check on price ----
  // Note: with the Inline Popup flow on the landing page, the amount is set
  // client-side before Paystack is called. A tampered browser could in theory
  // request a lower amount, and Paystack would actually process that lower
  // charge — this check only stops us from delivering the product on a
  // mismatched amount, it can't make Paystack charge the "real" price.
  // For full protection, initialize the transaction from a server endpoint
  // instead of the browser (see README "Optional: harden pricing").
  if (amount !== EXPECTED_AMOUNT_KOBO || currency !== EXPECTED_CURRENCY) {
    console.warn(`Amount/currency mismatch on ${reference}: got ${amount} ${currency}`);
    return res.status(200).send("Ignored (amount mismatch)");
  }

  const email = customer.email;
  if (!email) {
    console.error(`No customer email on reference ${reference}`);
    return res.status(200).send("No email to deliver to");
  }

  // ---- 4. Deliver the product by email ----
  try {
    await sendRoadmapEmail(email, reference);
    return res.status(200).send("OK");
  } catch (err) {
    console.error("Failed to send roadmap email:", err);
    // Return 500 so Paystack retries the webhook automatically.
    return res.status(500).send("Email delivery failed");
  }
};

async function sendRoadmapEmail(toEmail, reference) {
  const pdfPath = path.join(process.cwd(), "assets", "The-Beginners-Roadmap-to-Ghostwriting.pdf");
  const pdfBuffer = fs.readFileSync(pdfPath);
  const pdfBase64 = pdfBuffer.toString("base64");

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: process.env.FROM_EMAIL || "onboarding@resend.dev",
      to: toEmail,
      subject: "You're in — The Beginner's Roadmap to Ghostwriting",
      html: `
        <div style="font-family:sans-serif; color:#2A2820; line-height:1.6;">
          <p>Thanks for your purchase — you're in.</p>
          <p>Your copy of <strong>The Beginner's Roadmap to Ghostwriting</strong> is attached to this email as a PDF.</p>
          <p style="color:#8C8579; font-size:13px;">Payment reference: ${reference}</p>
        </div>
      `,
      attachments: [
        {
          filename: "The-Beginners-Roadmap-to-Ghostwriting.pdf",
          content: pdfBase64,
        },
      ],
    }),
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Resend API error ${response.status}: ${text}`);
  }
}
