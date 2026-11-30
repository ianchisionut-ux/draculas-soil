import type { Order, OrderStatus, Prisma } from "@/lib/generated/prisma/client";

const paidStatuses: OrderStatus[] = ["PAID", "FULFILLED"];

export const confirmedOrderWhere: Prisma.OrderWhereInput = {
  status: { in: paidStatuses },
  stripePaymentIntent: { not: null },
  NOT: { stripePaymentIntent: "" },
};

export const unpaidOrderWhere: Prisma.OrderWhereInput = {
  status: { in: ["PENDING", "ABANDONED", "PAYMENT_FAILED"] },
};

export const unverifiedOrderWhere: Prisma.OrderWhereInput = {
  status: { in: paidStatuses },
  OR: [{ stripePaymentIntent: null }, { stripePaymentIntent: "" }],
};

const neutral = "border-line bg-ink text-stone";
const warning = "border-amber-800/70 bg-amber-950/40 text-amber-200";

const statuses = {
  PENDING: { label: "Awaiting payment", className: warning },
  ABANDONED: { label: "Abandoned · unpaid", className: neutral },
  PAYMENT_FAILED: { label: "Payment failed", className: "border-rose-900 bg-rose-950/40 text-rose-200" },
  PAID: { label: "Paid", className: "border-emerald-800 bg-emerald-950/40 text-emerald-200" },
  FULFILLED: { label: "Fulfilled", className: "border-teal-800 bg-teal-950/40 text-teal-200" },
  CANCELLED: { label: "Cancelled", className: neutral },
  REFUNDED: { label: "Refunded", className: neutral },
} satisfies Record<OrderStatus, { label: string; className: string }>;

export function orderStatus(order: Pick<Order, "status" | "stripePaymentIntent">) {
  if (paidStatuses.includes(order.status) && !order.stripePaymentIntent) {
    return { label: "Needs verification", className: warning };
  }
  return statuses[order.status];
}
