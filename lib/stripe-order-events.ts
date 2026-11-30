import type Stripe from "stripe";

export const ORDER_WEBHOOK_EVENTS = [
  "checkout.session.completed",
  "checkout.session.expired",
  "checkout.session.async_payment_succeeded",
  "checkout.session.async_payment_failed",
  "charge.refunded",
] as const satisfies ReadonlyArray<Stripe.WebhookEndpointUpdateParams.EnabledEvent>;
