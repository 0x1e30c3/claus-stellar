import { Claus } from "claus-sdk";

const claus = new Claus({
  apiKey: process.env.CLAUS_API_KEY!,
  baseUrl: process.env.CLAUS_BASE_URL,
});

export async function POST(request: Request) {
  const body = (await request.json()) as {
    amount?: string;
    reference?: string;
  };

  const reference = body.reference ?? `order_${Date.now()}`;
  const checkout = await claus.createCheckout(
    {
      amount: body.amount ?? "25.00",
      reference,
      // return_url: "https://yourapp.com/thanks",
    },
    { idempotencyKey: reference },
  );

  return Response.json(checkout, { status: 201 });
}
