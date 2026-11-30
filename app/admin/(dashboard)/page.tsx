import Link from "next/link";
import { prisma } from "@/lib/db";
import { formatPrice } from "@/lib/format";
import { confirmedOrderWhere, orderStatus } from "@/lib/order-status";
import { isStripeConfigured } from "@/lib/settings";

export default async function AdminHomePage() {
  const [productCount, orderCount, toFulfill, totals, recentOrders, stripeReady] = await Promise.all([
    prisma.product.count({ where: { isActive: true } }),
    prisma.order.count({ where: confirmedOrderWhere }),
    prisma.order.count({ where: { ...confirmedOrderWhere, status: "PAID" } }),
    prisma.order.groupBy({
      by: ["currency"],
      where: confirmedOrderWhere,
      _sum: { totalCents: true },
      orderBy: { currency: "asc" },
    }),
    prisma.order.findMany({
      where: confirmedOrderWhere,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 5,
      select: {
        id: true, orderNumber: true, email: true, status: true,
        stripePaymentIntent: true, totalCents: true, currency: true,
      },
    }),
    isStripeConfigured(),
  ]);

  const stats = [
    { label: "Active products", value: productCount },
    { label: "Paid orders", value: orderCount },
    { label: "To fulfill", value: toFulfill },
  ];

  return (
    <div>
      <h1 className="font-display text-4xl">Overview</h1>

      {!stripeReady && (
        <div className="mt-6 border border-blood/50 bg-blood/10 p-4 text-sm">
          <p className="text-bone">
            Configure Stripe to accept payments.
          </p>
          <Link href="/admin/settings/stripe" className="mt-1 inline-block text-gold-bright underline underline-offset-4">
            Stripe settings
          </Link>
        </div>
      )}

      <div className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {stats.map((s) => (
          <div key={s.label} className="border border-line bg-ink p-6">
            <p className="text-sm text-stone">{s.label}</p>
            <p className="mt-2 font-display text-3xl text-gold-bright">{s.value}</p>
          </div>
        ))}
        <div className="border border-line bg-ink p-6">
          <p className="text-sm text-stone">Paid order value</p>
          <div className="mt-2 flex flex-wrap gap-x-3 font-display text-3xl text-gold-bright">
            {totals.length === 0 && <p>—</p>}
            {totals.map(({ currency, _sum }) => (
              <p key={currency}>{formatPrice(_sum.totalCents ?? 0, currency)}</p>
            ))}
          </div>
        </div>
      </div>

      <div className="mt-10">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-2xl">Recent paid orders</h2>
          <Link href="/admin/orders" className="text-sm text-gold-bright hover:underline">
            Manage orders
          </Link>
        </div>
        <div className="mt-4 overflow-x-auto border border-line">
          {recentOrders.length === 0 ? (
            <p className="p-6 text-sm text-stone">No paid orders yet.</p>
          ) : (
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-line text-stone">
                  <th scope="col" className="p-3 font-normal">Order</th>
                  <th scope="col" className="hidden p-3 font-normal sm:table-cell">Customer</th>
                  <th scope="col" className="p-3 font-normal">Status</th>
                  <th scope="col" className="p-3 text-right font-normal">Total</th>
                </tr>
              </thead>
              <tbody>
                {recentOrders.map((order) => {
                  const badge = orderStatus(order);
                  return (
                    <tr key={order.id} className="border-b border-line last:border-0">
                      <th scope="row" className="p-3 font-normal">
                        <Link href={`/admin/orders/${order.id}`} className="text-gold-bright hover:underline">
                          {order.orderNumber}
                        </Link>
                      </th>
                      <td className="hidden break-all p-3 sm:table-cell">{order.email || "—"}</td>
                      <td className="p-3">
                        <span className={`inline-block rounded border px-2 py-1 text-sm leading-tight ${badge.className}`}>
                          {badge.label}
                        </span>
                      </td>
                      <td className="whitespace-nowrap p-3 text-right tabular-nums">
                        {formatPrice(order.totalCents, order.currency)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
