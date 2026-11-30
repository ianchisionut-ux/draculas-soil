"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import { reconcileOrderPayment } from "@/lib/order-payments";
import { getStripeClient } from "@/lib/stripe";

const PAYMENT_NOTICES = {
  PENDING: "pending",
  PAID: "paid",
  ABANDONED: "abandoned",
  PAYMENT_FAILED: "payment-failed",
  REFUNDED: "refunded",
  UNCHANGED: "unchanged",
} as const;

async function requireAdmin() {
  const session = await auth();
  if (!session?.user) throw new Error("Unauthorized");
}

function revalidateOrders(orderId?: string) {
  revalidatePath("/admin");
  revalidatePath("/admin/orders");
  if (orderId) revalidatePath(`/admin/orders/${orderId}`);
}

export async function fulfillOrder(orderId: string) {
  await requireAdmin();

  const result = await prisma.order.updateMany({
    where: {
      id: orderId,
      status: "PAID",
      stripePaymentIntent: { not: null },
      NOT: { stripePaymentIntent: "" },
      shippingAddress1: { not: "" },
    },
    data: { status: "FULFILLED" },
  });
  revalidateOrders(orderId);
  const notice = result.count === 1 ? "fulfilled" : "update-failed";
  redirect(`/admin/orders/${encodeURIComponent(orderId)}?notice=${notice}`);
}

export async function refreshOrderPayment(orderId: string) {
  await requireAdmin();

  let notice: string;
  try {
    notice = PAYMENT_NOTICES[await reconcileOrderPayment(orderId)];
  } catch (error) {
    console.error("Could not check order payment:", error);
    notice = "check-failed";
  }
  revalidateOrders(orderId);
  redirect(`/admin/orders/${encodeURIComponent(orderId)}?notice=${notice}`);
}

export async function refreshPendingPayments() {
  await requireAdmin();

  const orders = await prisma.order.findMany({
    where: { status: "PENDING" },
    select: { id: true, stripeSessionId: true },
    orderBy: [{ updatedAt: "asc" }, { id: "asc" }],
    take: 20,
  });

  let stripe: Awaited<ReturnType<typeof getStripeClient>> | undefined;
  let errors = 0;
  for (const order of orders) {
    try {
      if (order.stripeSessionId) stripe ??= await getStripeClient();
      await reconcileOrderPayment(order.id, stripe);
    } catch (error) {
      console.error("Could not check pending payment:", error);
      errors++;
    }

    // Move checked sessions to the end of the queue if they still need reconciliation.
    await prisma.order.updateMany({
      where: { id: order.id, status: "PENDING" },
      data: { updatedAt: new Date() },
    });
  }

  revalidateOrders();
  const params = new URLSearchParams({
    filter: "unpaid",
    notice: "checked",
    checked: String(orders.length),
    errors: String(errors),
  });
  redirect(`/admin/orders?${params}`);
}
