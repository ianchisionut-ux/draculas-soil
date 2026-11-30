import { test } from 'node:test';
import assert from 'node:assert/strict';
import type Stripe from 'stripe';
import { checkoutCustomerDetails, checkoutPaymentStatus, verifyCheckoutSession } from './stripe-order-details';

test('uses Stripe shipping details and preserves existing values when fields are absent', () => {
  const existing = {
    email: 'old@example.com',
    customerName: 'Old Name',
    shippingAddress1: 'Old Street',
    shippingAddress2: null,
    shippingCity: 'Old City',
    shippingState: null,
    shippingPostalCode: '00000',
    shippingCountry: 'RO',
  };
  const session = {
    customer_details: { email: 'buyer@example.com', name: 'Billing Name', address: null },
    collected_information: {
      shipping_details: {
        name: 'Shipping Name',
        address: { line1: 'New Street', line2: null, city: 'Brasov', state: 'BV', postal_code: '500001', country: 'RO' },
      },
    },
    payment_intent: 'pi_123',
  } as unknown as Stripe.Checkout.Session;

  assert.deepEqual(checkoutCustomerDetails(session, existing), {
    email: 'buyer@example.com',
    customerName: 'Shipping Name',
    shippingAddress1: 'New Street',
    shippingAddress2: null,
    shippingCity: 'Brasov',
    shippingState: 'BV',
    shippingPostalCode: '500001',
    shippingCountry: 'RO',
    stripePaymentIntent: 'pi_123',
  });
});

const order = {
  id: 'order_1',
  stripeSessionId: 'cs_1',
  stripePaymentIntent: null,
  totalCents: 4000,
  currency: 'USD',
};
const session = {
  id: 'cs_1',
  mode: 'payment',
  client_reference_id: order.id,
  metadata: { orderId: order.id },
  amount_total: order.totalCents,
  currency: 'usd',
} as unknown as Stripe.Checkout.Session;

test('requires a captured payment and identifies full refunds', () => {
  const paidSession = {
    ...session,
    status: 'complete',
    payment_status: 'paid',
    payment_intent: {
      id: 'pi_1',
      status: 'succeeded',
      amount_received: 4000,
      currency: 'usd',
      latest_charge: { captured: true, refunded: false },
    },
  } as unknown as Stripe.Checkout.Session;
  verifyCheckoutSession(order, paidSession);
  assert.equal(checkoutPaymentStatus(paidSession), 'PAID');

  const intent = paidSession.payment_intent as Stripe.PaymentIntent;
  assert.equal(checkoutPaymentStatus({
    ...paidSession,
    payment_intent: { ...intent, latest_charge: { ...(intent.latest_charge as Stripe.Charge), refunded: true } },
  }), 'REFUNDED');
  assert.throws(() => checkoutPaymentStatus({
    ...paidSession,
    payment_intent: { ...intent, amount_received: 100 },
  }), /matching captured payment/);
});

test('keeps open and processing checkouts pending and identifies final unpaid attempts', () => {
  const unpaidSession = { ...session, payment_status: 'unpaid', payment_intent: null } as const;
  assert.equal(checkoutPaymentStatus({ ...unpaidSession, status: 'open' }), 'PENDING');
  assert.equal(checkoutPaymentStatus({ ...unpaidSession, status: 'complete' }), 'PENDING');
  assert.equal(checkoutPaymentStatus({ ...unpaidSession, status: 'complete' }, true), 'PAYMENT_FAILED');

  const expired = { ...unpaidSession, status: 'expired', amount_total: 3500 } as const;
  verifyCheckoutSession(order, expired);
  assert.equal(checkoutPaymentStatus(expired), 'ABANDONED');
});

test('rejects a paid session with mismatched order references, amount, currency, or intent', () => {
  const paidSession = { ...session, payment_status: 'paid', payment_intent: 'pi_1' } as const;
  const invalidSessions = [
    { ...paidSession, id: 'cs_2' },
    { ...paidSession, client_reference_id: 'order_2' },
    { ...paidSession, metadata: { orderId: 'order_2' } },
    { ...paidSession, amount_total: 500 },
    { ...paidSession, currency: 'eur' },
  ];
  for (const invalid of invalidSessions) {
    assert.throws(() => verifyCheckoutSession(order, invalid), /does not match order/);
  }
  assert.throws(() => verifyCheckoutSession({ ...order, stripePaymentIntent: 'pi_2' }, paidSession), /does not match order/);
});
