import Link from "next/link";
import { notFound } from "next/navigation";
import { CertificateCard } from "@/components/admin/CertificateCard";
import { fulfillOrder, refreshOrderPayment } from "@/lib/actions/orders";
import { certificateEligible } from "@/lib/certificate-access";
import { prisma } from "@/lib/db";
import { formatPrice } from "@/lib/format";
import { orderStatus } from "@/lib/order-status";

const notices: Record<string, string> = {
  fulfilled: "Order marked fulfilled.",
  paid: "Stripe confirmed the payment.",
  pending: "Stripe has yet to confirm payment.",
  abandoned: "The checkout was closed without payment.",
  "payment-failed": "Stripe reported that the payment failed.",
  refunded: "Stripe confirmed a full refund.",
  unchanged: "The payment check found no change.",
  "check-failed": "The payment check could not be completed. Please try again.",
  "update-failed": "The order could not be marked fulfilled. Check its current status before trying again.",
};

export default async function OrderDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ id }, { notice }] = await Promise.all([params, searchParams]);
  const order = await prisma.order.findUnique({
    where: { id },
    include: { items: true },
  });
  if (!order) notFound();

  const badge = orderStatus(order);
  const completeStatus = certificateEligible(order.status);
  const needsVerification = completeStatus && !order.stripePaymentIntent;
  const hasShippingAddress = Boolean(order.shippingAddress1);
  const paidAwaitingFulfillment = order.status === "PAID" && Boolean(order.stripePaymentIntent);
  const canFulfill = paidAwaitingFulfillment && hasShippingAddress;
  const canCheckPayment = order.status === "PENDING" || Boolean(order.stripeSessionId);
  const message = typeof notice === "string" && Object.hasOwn(notices, notice) ? notices[notice] : null;
  const isError = notice === "check-failed" || notice === "update-failed";
  const stripeDashboard = order.stripeSessionId?.startsWith("cs_test_")
    ? "https://dashboard.stripe.com/test"
    : "https://dashboard.stripe.com";

  return (
    <div className="max-w-3xl">
      <Link href="/admin/orders" className="text-sm text-gold-bright hover:underline">
        Back to orders
      </Link>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <h1 className="font-display text-4xl">Order {order.orderNumber}</h1>
        <span className={`inline-block rounded border px-2.5 py-1 text-sm ${badge.className}`}>
          {badge.label}
        </span>
      </div>
      <p className="mt-1 text-sm text-stone">
        Created {order.createdAt.toLocaleDateString("en-US", { dateStyle: "medium" })}
      </p>

      {message && (
        <p role={isError ? "alert" : "status"} className={`mt-5 border bg-ink p-3 text-sm ${isError ? "border-blood" : "border-line"}`}>
          {message}
        </p>
      )}

      <section aria-labelledby="payment-and-fulfillment" className="mt-6 border border-line bg-ink p-4 sm:p-5">
        <h2 id="payment-and-fulfillment" className="font-display text-2xl">Payment and fulfillment</h2>
        {needsVerification && (
          <p className="mt-2 text-sm text-stone">This record has no Stripe payment confirmation. Verify the payment before shipping.</p>
        )}
        {canFulfill && (
          <p className="mt-2 text-sm text-stone">Stripe confirmed payment. Mark the order fulfilled after dispatch.</p>
        )}
        {paidAwaitingFulfillment && !hasShippingAddress && (
          <p className="mt-2 text-sm text-stone">Stripe confirmed payment. Check the payment to recover the missing shipping address before fulfillment.</p>
        )}
        {order.status === "PENDING" && !order.stripeSessionId && (
          <p className="mt-2 text-sm text-stone">No Stripe Checkout session was recorded for this order.</p>
        )}
        {(canCheckPayment || canFulfill || order.stripePaymentIntent) && (
          <div className="mt-4 flex flex-wrap items-center gap-3">
            {canFulfill && (
              <form action={fulfillOrder.bind(null, order.id)}>
                <button type="submit" className="bg-blood px-4 py-2 text-sm text-bone hover:bg-blood-bright">
                  Mark fulfilled
                </button>
              </form>
            )}
            {canCheckPayment && (
              <form action={refreshOrderPayment.bind(null, order.id)}>
                <button type="submit" className="border border-gold px-4 py-2 text-sm text-gold-bright hover:bg-void">
                  Check payment
                </button>
              </form>
            )}
            {order.stripePaymentIntent && (
              <a
                href={`${stripeDashboard}/payments/${encodeURIComponent(order.stripePaymentIntent)}`}
                target="_blank"
                rel="noreferrer"
                className="px-1 py-2 text-sm text-gold-bright hover:underline"
              >
                Open in Stripe
              </a>
            )}
          </div>
        )}
      </section>

      <section aria-label="Customer and delivery" className="mt-6 grid grid-cols-1 gap-5 text-base sm:grid-cols-2">
        <div>
          <h2 className="text-sm text-stone">Customer</h2>
          {order.customerName || order.email ? (
            <div className="mt-1">
              {order.customerName && <p>{order.customerName}</p>}
              {order.email && <p className="break-all">{order.email}</p>}
            </div>
          ) : (
            <p className="mt-1">No customer details</p>
          )}
        </div>
        <div>
          <h2 className="text-sm text-stone">Shipping address</h2>
          {hasShippingAddress ? (
            <div className="mt-1">
              <p>{order.shippingAddress1}</p>
              {order.shippingAddress2 && <p>{order.shippingAddress2}</p>}
              <p>{[order.shippingCity, order.shippingState, order.shippingPostalCode].filter(Boolean).join(", ")}</p>
              <p>{order.shippingCountry}</p>
            </div>
          ) : (
            <div className="mt-1">
              <p>No shipping address</p>
              {order.shippingCountry && <p className="text-sm text-stone">Destination {order.shippingCountry}</p>}
            </div>
          )}
        </div>
      </section>

      <section aria-label="Order items" className="mt-8 overflow-x-auto border border-line">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-line text-stone">
              <th scope="col" className="p-3 font-normal">Product</th>
              <th scope="col" className="p-3 font-normal">Quantity</th>
              <th scope="col" className="p-3 text-right font-normal">Unit price</th>
            </tr>
          </thead>
          <tbody>
            {order.items.map((item) => (
              <tr key={item.id} className="border-b border-line last:border-0">
                <th scope="row" className="p-3 font-normal">{item.nameSnapshot}</th>
                <td className="p-3">{item.quantity}</td>
                <td className="whitespace-nowrap p-3 text-right tabular-nums">
                  {formatPrice(item.priceCents, order.currency)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <dl className="ml-auto mt-4 max-w-64 space-y-1 text-sm tabular-nums">
        <div className="flex items-center justify-between gap-4 text-stone">
          <dt>Subtotal</dt>
          <dd>{formatPrice(order.subtotalCents, order.currency)}</dd>
        </div>
        <div className="flex items-center justify-between gap-4 text-stone">
          <dt>Shipping</dt>
          <dd>{formatPrice(order.shippingCents, order.currency)}</dd>
        </div>
        <div className="flex items-center justify-between gap-4 border-t border-line pt-2 text-base text-gold-bright">
          <dt>Order total</dt>
          <dd>{formatPrice(order.totalCents, order.currency)}</dd>
        </div>
      </dl>

      {completeStatus && <CertificateCard order={order} />}
    </div>
  );
}
