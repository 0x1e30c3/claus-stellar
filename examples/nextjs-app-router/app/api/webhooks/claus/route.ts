import { Claus, constructEvent } from "claus-sdk";

const claus = new Claus({
  apiKey: process.env.CLAUS_API_KEY!,
  baseUrl: process.env.CLAUS_BASE_URL,
});

export async function POST(request: Request) {
  const raw = await request.text(); // raw body required for signature verification
  const signature = request.headers.get("claus-signature");

  let event;
  try {
    event = await constructEvent(process.env.CLAUS_WEBHOOK_SECRET!, raw, signature);
  } catch {
    return new Response("bad signature", { status: 400 });
  }

  // Webhooks are at-least-once: dedupe by event.data.id / your reference.
  if (event.type === "checkout.paid") {
    const checkout = await claus.getCheckout(event.data.id); // source of truth
    // fulfill(checkout.reference)
    console.log("paid", checkout.reference, checkout.id);
  }

  return Response.json({ received: true });
}
