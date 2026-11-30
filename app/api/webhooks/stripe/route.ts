import { NextRequest, NextResponse } from "next/server";
import Stripe from "stripe";
import { reconcileStripeEvent } from "@/lib/order-payments";
import { getSetting } from "@/lib/settings";
import { getStripeClient } from "@/lib/stripe";

export async function POST(req: NextRequest) {
  const signature = req.headers.get("stripe-signature");
  if (!signature) {
    return NextResponse.json({ error: "Missing Stripe signature." }, { status: 400 });
  }

  const webhookSecret = await getSetting("stripe_webhook_secret");
  if (!webhookSecret) {
    return NextResponse.json({ error: "Webhook not configured." }, { status: 503 });
  }

  const stripe = await getStripeClient();
  let event: Stripe.Event;
  try {
    event = await stripe.webhooks.constructEventAsync(
      await req.text(),
      signature,
      webhookSecret,
      undefined,
      Stripe.createSubtleCryptoProvider(),
    );
  } catch {
    return NextResponse.json({ error: "Invalid signature." }, { status: 400 });
  }

  try {
    await reconcileStripeEvent(stripe, event);
  } catch (error) {
    console.error("Stripe webhook processing failed:", event.id, error);
    return NextResponse.json({ error: "Webhook processing failed." }, { status: 500 });
  }

  return NextResponse.json({ received: true });
}
