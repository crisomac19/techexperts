// Netlify Function core for POST /api/stripe-webhook.
// deps: { stripe, endpointSecret, recordEvent(id) -> true if new / false if seen, handle(event) }
export async function handleStripeWebhook(req, deps) {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  const signature = req.headers.get("stripe-signature");
  if (!signature) return new Response("Missing signature", { status: 400 });

  // The RAW body: never req.json() first, any re-serialisation breaks the signature.
  const rawBody = await req.text();
  let event;
  try {
    event = deps.stripe.webhooks.constructEvent(rawBody, signature, deps.endpointSecret);
  } catch {
    return new Response("Bad signature", { status: 400 }); // no details back to the caller
  }

  // Stripe may deliver the same event more than once: record the id first, act only if new.
  if (!(await deps.recordEvent(event.id))) return Response.json({ received: true, duplicate: true });

  await deps.handle(event); // keep this fast; slow work goes to a background function
  return Response.json({ received: true });
}
