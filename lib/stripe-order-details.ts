import type Stripe from 'stripe';

type LinkedOrder = {
  id: string;
  stripeSessionId: string | null;
  stripePaymentIntent: string | null;
  totalCents: number;
  currency: string;
};

export type StripeCheckoutPaymentStatus = 'PENDING' | 'PAID' | 'ABANDONED' | 'PAYMENT_FAILED' | 'REFUNDED';

type ExistingDetails = {
  email: string;
  customerName: string;
  shippingAddress1: string;
  shippingAddress2: string | null;
  shippingCity: string;
  shippingState: string | null;
  shippingPostalCode: string;
  shippingCountry: string;
};

export function checkoutCustomerDetails(session: Stripe.Checkout.Session, existing: ExistingDetails) {
  const customer = session.customer_details;
  const shipping = session.collected_information?.shipping_details;
  const address = shipping?.address ?? customer?.address;

  return {
    email: customer?.email || existing.email,
    customerName: shipping?.name || customer?.name || existing.customerName,
    shippingAddress1: address?.line1 || existing.shippingAddress1,
    shippingAddress2: address?.line2 || existing.shippingAddress2,
    shippingCity: address?.city || existing.shippingCity,
    shippingState: address?.state || existing.shippingState,
    shippingPostalCode: address?.postal_code || existing.shippingPostalCode,
    shippingCountry: address?.country || existing.shippingCountry,
    stripePaymentIntent: checkoutPaymentIntentId(session),
  };
}

export function checkoutPaymentIntentId(session: Stripe.Checkout.Session) {
  return typeof session.payment_intent === 'string' ? session.payment_intent : session.payment_intent?.id;
}

export function verifyCheckoutSession(order: LinkedOrder, session: Stripe.Checkout.Session) {
  if (
    session.mode !== 'payment' ||
    session.client_reference_id !== order.id ||
    session.metadata?.orderId !== order.id ||
    (order.stripeSessionId && order.stripeSessionId !== session.id) ||
    (order.stripePaymentIntent && order.stripePaymentIntent !== checkoutPaymentIntentId(session)) ||
    // An unpaid session can expire before Stripe adds the shipping rate to its total.
    (session.payment_status === 'paid' &&
      (session.amount_total !== order.totalCents || session.currency !== order.currency.toLowerCase()))
  ) {
    throw new Error(`Stripe Checkout Session does not match order ${order.id}.`);
  }
}

export function checkoutPaymentStatus(session: Stripe.Checkout.Session, asyncFailed = false): StripeCheckoutPaymentStatus {
  const intent = typeof session.payment_intent === 'object' ? session.payment_intent : null;
  if (session.payment_status === 'paid') {
    const charge = intent?.latest_charge;
    if (
      !intent || intent.status !== 'succeeded' ||
      intent.amount_received !== session.amount_total ||
      intent.currency !== session.currency ||
      !charge || typeof charge === 'string' || !charge.captured
    ) {
      throw new Error('Stripe has not returned a matching captured payment.');
    }
    return charge.refunded ? 'REFUNDED' : 'PAID';
  }

  if (session.status === 'expired') return 'ABANDONED';
  if (
    session.status === 'complete' &&
    session.payment_status === 'unpaid' &&
    (asyncFailed || intent?.status === 'canceled' || (intent?.status === 'requires_payment_method' && intent.last_payment_error))
  ) {
    return 'PAYMENT_FAILED';
  }
  return 'PENDING';
}
