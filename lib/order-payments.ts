import type Stripe from "stripe";
import { prisma } from "@/lib/db";
import { sendAdminOrderNotification, sendOrderConfirmationEmail } from "@/lib/email";
import type { Order, OrderItem, Prisma } from "@/lib/generated/prisma/client";
import { getStripeClient } from "@/lib/stripe";
import {
  checkoutCustomerDetails,
  checkoutPaymentIntentId,
  checkoutPaymentStatus,
  type StripeCheckoutPaymentStatus,
  verifyCheckoutSession,
} from "@/lib/stripe-order-details";

type OrderWithItems = Order & { items: OrderItem[] };
type PaymentResult = StripeCheckoutPaymentStatus | "UNCHANGED";
type PaymentOptions = { notify?: boolean; asyncFailed?: boolean };

const unconfirmedStatuses = ["PENDING", "ABANDONED", "PAYMENT_FAILED"] as const;
const confirmedStatuses = ["PAID", "FULFILLED"] as const;
const legacySessionGraceMs = 60 * 60 * 1000;

function retrieveSession(stripe: Stripe, sessionId: string) {
  return stripe.checkout.sessions.retrieve(sessionId, { expand: ["payment_intent.latest_charge"] });
}

async function deliverPaidNotifications(orderId: string) {
  const order = await prisma.order.findFirst({
    where: {
      id: orderId,
      status: { in: [...confirmedStatuses] },
      stripePaymentIntent: { not: null },
      paymentNotificationsQueuedAt: { not: null },
      OR: [{ customerConfirmationSentAt: null }, { adminNotificationSentAt: null }],
    },
    include: { items: true },
  });
  if (!order) return;

  // Persist success independently for each recipient so a failure in one never
  // resends an email already recorded for the other.
  const results = await Promise.allSettled([
    (async () => {
      if (!order.customerConfirmationSentAt && await sendOrderConfirmationEmail(order)) {
        await prisma.order.updateMany({
          where: { id: order.id, customerConfirmationSentAt: null },
          data: { customerConfirmationSentAt: new Date() },
        });
      }
    })(),
    (async () => {
      if (!order.adminNotificationSentAt && await sendAdminOrderNotification(order)) {
        await prisma.order.updateMany({
          where: { id: order.id, adminNotificationSentAt: null },
          data: { adminNotificationSentAt: new Date() },
        });
      }
    })(),
  ]);
  const errors = results.flatMap((result) => result.status === "rejected" ? [result.reason] : []);
  if (errors.length) throw new AggregateError(errors, "Paid order notification delivery failed.");
}

async function applyStripePayment(
  order: OrderWithItems,
  session: Stripe.Checkout.Session,
  options: PaymentOptions = {},
): Promise<PaymentResult> {
  verifyCheckoutSession(order, session);
  const paymentStatus = checkoutPaymentStatus(session, options.asyncFailed);
  const sessionLink: Prisma.OrderWhereInput = {
    id: order.id,
    OR: [{ stripeSessionId: null }, { stripeSessionId: session.id }],
  };

  if (paymentStatus === "PENDING") return order.status === "PENDING" ? "PENDING" : "UNCHANGED";
  if (paymentStatus === "ABANDONED" || paymentStatus === "PAYMENT_FAILED") {
    const changed = await prisma.order.updateMany({
      where: { ...sessionLink, status: "PENDING", stripePaymentIntent: order.stripePaymentIntent },
      data: { status: paymentStatus, stripeSessionId: session.id },
    });
    return changed.count ? paymentStatus : "UNCHANGED";
  }

  const intentId = checkoutPaymentIntentId(session)!;
  const paymentLink: Prisma.OrderWhereInput = {
    ...sessionLink,
    AND: [{ OR: [{ stripePaymentIntent: null }, { stripePaymentIntent: intentId }] }],
  };
  const paymentDetails = {
    ...checkoutCustomerDetails(session, order),
    stripeSessionId: session.id,
    stripePaymentIntent: intentId,
  };

  if (paymentStatus === "REFUNDED") {
    await prisma.order.updateMany({
      where: { ...paymentLink, status: { not: "REFUNDED" } },
      data: { ...paymentDetails, status: "REFUNDED" },
    });
    return "REFUNDED";
  }

  const notify = options.notify !== false;
  const confirmed = await prisma.$transaction(async (tx) => {
    const newlyPaid = await tx.order.updateMany({
      where: { ...paymentLink, status: { in: [...unconfirmedStatuses] } },
      data: {
        ...paymentDetails,
        status: "PAID",
        paymentNotificationsQueuedAt: notify ? new Date() : null,
      },
    });
    if (!newlyPaid.count) {
      // Refresh a verified legacy or already processed payment without
      // touching fulfillment, inventory, or its notification history.
      const existing = await tx.order.updateMany({
        where: { ...paymentLink, status: { in: [...confirmedStatuses] } },
        data: paymentDetails,
      });
      return existing.count > 0;
    }

    // A consistent product order avoids opposite lock order for overlapping carts.
    const items = [...order.items].sort((a, b) => a.productId.localeCompare(b.productId));
    for (const item of items) {
      await tx.product.updateMany({
        where: { id: item.productId, trackStock: true },
        data: { stock: { decrement: item.quantity } },
      });
    }
    return true;
  });

  if (!confirmed) return "UNCHANGED";
  if (notify) await deliverPaidNotifications(order.id);
  return "PAID";
}

export async function reconcileOrderPayment(
  orderId: string,
  stripe?: Stripe,
  options: Pick<PaymentOptions, "notify"> = {},
): Promise<PaymentResult> {
  const order = await prisma.order.findUnique({ where: { id: orderId }, include: { items: true } });
  if (!order) return "UNCHANGED";
  if (!order.stripeSessionId) {
    if (order.status !== "PENDING" || order.stripePaymentIntent) return "UNCHANGED";
    if (Date.now() - order.createdAt.getTime() < legacySessionGraceMs) return "PENDING";
    const changed = await prisma.order.updateMany({
      where: { id: order.id, status: "PENDING", stripeSessionId: null, stripePaymentIntent: null },
      data: { status: "ABANDONED" },
    });
    return changed.count ? "ABANDONED" : "UNCHANGED";
  }

  const session = await retrieveSession(stripe ?? await getStripeClient(), order.stripeSessionId);
  return applyStripePayment(order, session, options);
}

export async function reconcileStripeEvent(stripe: Stripe, event: Stripe.Event) {
  switch (event.type) {
    case "charge.refunded": {
      const charge = event.data.object;
      const intentId = typeof charge.payment_intent === "string" ? charge.payment_intent : charge.payment_intent?.id;
      if (!charge.refunded || !intentId) return;
      const order = await prisma.order.findFirst({
        where: { stripePaymentIntent: intentId, stripeSessionId: { not: null } },
        include: { items: true },
      });
      if (!order?.stripeSessionId) return;
      const session = await retrieveSession(stripe, order.stripeSessionId);
      if (checkoutPaymentStatus(session) !== "REFUNDED") {
        throw new Error("Stripe has not returned the full refund yet.");
      }
      await applyStripePayment(order, session, { notify: false });
      return;
    }
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded":
    case "checkout.session.async_payment_failed":
    case "checkout.session.expired": {
      const snapshot = event.data.object;
      const metadataOrderId = snapshot.metadata?.orderId;
      const order = await prisma.order.findUnique({
        where: { stripeSessionId: snapshot.id },
        include: { items: true },
      }) ?? (metadataOrderId
        ? await prisma.order.findFirst({
            where: { id: metadataOrderId, stripeSessionId: null },
            include: { items: true },
          })
        : null);
      if (!order) return;
      const session = await retrieveSession(stripe, snapshot.id);
      if (
        (event.type === "checkout.session.async_payment_succeeded" || snapshot.payment_status === "paid") &&
        session.payment_status !== "paid"
      ) {
        throw new Error("Stripe has not returned the completed payment yet.");
      }
      await applyStripePayment(order, session, { asyncFailed: event.type === "checkout.session.async_payment_failed" });
    }
  }
}

export async function getCheckoutReceipt(sessionId: string, orderNumber: string) {
  const order = await prisma.order.findUnique({
    where: { stripeSessionId: sessionId, orderNumber },
    include: { items: true },
  });
  if (!order) return null;
  if (order.status === "REFUNDED") return { status: "REFUNDED" as const, orderNumber };

  const stripe = await getStripeClient();
  const session = await retrieveSession(stripe, sessionId);
  verifyCheckoutSession(order, session);
  const status = checkoutPaymentStatus(session);

  // The webhook can arrive after the customer's redirect. Apply the same
  // verified payment here if confirmation or notification delivery is outstanding.
  const confirming = order.status !== "PAID" && order.status !== "FULFILLED";
  const notificationsPending = order.paymentNotificationsQueuedAt &&
    (!order.customerConfirmationSentAt || !order.adminNotificationSentAt);
  if (status === "REFUNDED" || (status === "PAID" && (confirming || !order.stripePaymentIntent || notificationsPending))) {
    try {
      await applyStripePayment(order, session);
    } catch (error) {
      console.error("Could not reconcile checkout after redirect:", order.id, error);
    }
  }
  return { status, orderNumber };
}
