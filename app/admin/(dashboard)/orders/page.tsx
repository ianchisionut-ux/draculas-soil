import Form from "next/form";
import Link from "next/link";
import { refreshPendingPayments } from "@/lib/actions/orders";
import { prisma } from "@/lib/db";
import { formatPrice } from "@/lib/format";
import type { Prisma } from "@/lib/generated/prisma/client";
import {
  confirmedOrderWhere,
  orderStatus,
  unpaidOrderWhere,
  unverifiedOrderWhere,
} from "@/lib/order-status";

const ORDERS_PATH = "/admin/orders";
const PAGE_SIZE = 25;

const filters = {
  paid: { label: "Paid", empty: "No confirmed payments yet.", where: confirmedOrderWhere },
  unpaid: { label: "Unpaid", empty: "No unpaid checkouts.", where: unpaidOrderWhere },
  review: { label: "Needs verification", empty: "No orders need verification.", where: unverifiedOrderWhere },
  closed: { label: "Closed", empty: "No cancelled or refunded orders.", where: { status: { in: ["CANCELLED", "REFUNDED"] } } },
  all: { label: "All", empty: "No orders yet.", where: {} },
} satisfies Record<string, { label: string; empty: string; where: Prisma.OrderWhereInput }>;

type FilterKey = keyof typeof filters;

export default async function AdminOrdersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const rawFilter = params.filter === "pending" ? "unpaid" : params.filter;
  const filter: FilterKey = typeof rawFilter === "string" && Object.hasOwn(filters, rawFilter)
    ? rawFilter as FilterKey
    : "paid";
  const search = typeof params.q === "string" ? params.q.trim().slice(0, 120) : "";
  const requestedPage = typeof params.page === "string" ? Number(params.page) : 1;

  const selection = filters[filter];
  const where: Prisma.OrderWhereInput = search
    ? {
        AND: [
          selection.where,
          {
            OR: [
              { orderNumber: { contains: search, mode: "insensitive" } },
              { email: { contains: search, mode: "insensitive" } },
              { customerName: { contains: search, mode: "insensitive" } },
            ],
          },
        ],
      }
    : selection.where;

  const count = await prisma.order.count({ where });
  const pageCount = Math.max(1, Math.ceil(count / PAGE_SIZE));
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0
    ? Math.min(requestedPage, pageCount)
    : 1;
  const orders = await prisma.order.findMany({
    where,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    skip: (page - 1) * PAGE_SIZE,
    take: PAGE_SIZE,
    select: {
      id: true, orderNumber: true, createdAt: true, email: true, customerName: true,
      status: true, stripePaymentIntent: true, totalCents: true, currency: true,
    },
  });
  const checked = typeof params.checked === "string" && /^\d+$/.test(params.checked) ? params.checked : "0";
  const errors = typeof params.errors === "string" && /^[1-9]\d*$/.test(params.errors) ? params.errors : null;

  return (
    <div className="min-w-0">
      <h1 className="font-display text-4xl">Orders</h1>
      <nav aria-label="Order filters" className="mt-6 flex flex-wrap gap-2">
        {Object.entries(filters).map(([key, option]) => (
          <Link
            key={key}
            href={{ pathname: ORDERS_PATH, query: { filter: key, q: search || undefined } }}
            aria-current={filter === key ? "page" : undefined}
            className={`border px-3 py-2 text-sm ${
              filter === key ? "border-gold bg-ink text-gold-bright" : "border-line text-stone hover:text-bone"
            }`}
          >
            {option.label}
          </Link>
        ))}
      </nav>

      <div className="mt-6 flex flex-wrap items-end justify-between gap-4">
        <Form action={ORDERS_PATH} className="w-full max-w-md" prefetch={false}>
          <input type="hidden" name="filter" value={filter} />
          <label htmlFor="order-search" className="block text-sm text-stone">Find an order</label>
          <div className="mt-1 flex items-center gap-2">
            <input
              id="order-search"
              key={search}
              name="q"
              type="search"
              maxLength={120}
              defaultValue={search}
              placeholder="Order number, name or email"
              className="min-w-0 flex-1 border border-line bg-ink px-3 py-2 text-base text-bone placeholder:text-stone"
            />
            <button type="submit" className="border border-line px-3 py-2 text-sm text-bone hover:border-gold">
              Search
            </button>
            {search && (
              <Link href={{ pathname: ORDERS_PATH, query: { filter } }} className="text-sm text-gold-bright hover:underline">
                Clear
              </Link>
            )}
          </div>
        </Form>

        {filter === "unpaid" && (
          <form action={refreshPendingPayments}>
            <button type="submit" className="border border-gold px-3 py-2 text-sm text-gold-bright hover:bg-ink">
              Check pending payments
            </button>
          </form>
        )}
      </div>

      {params.notice === "checked" && (
        <p role="status" className="mt-4 border border-line bg-ink p-3 text-sm text-bone">
          Reviewed {checked} {checked === "1" ? "checkout" : "checkouts"}.
          {errors && ` Could not verify ${errors} ${errors === "1" ? "checkout" : "checkouts"}.`}
        </p>
      )}
      {params.notice === "check-failed" && (
        <p role="alert" className="mt-4 border border-blood bg-ink p-3 text-sm text-bone">
          The payment check could not be completed. Please try again.
        </p>
      )}

      <div className="mt-6 overflow-x-auto border border-line">
        {orders.length === 0 ? (
          <p className="p-6 text-sm text-stone">
            {search ? "No orders match your search in this view." : selection.empty}
          </p>
        ) : (
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-line text-stone">
                <th scope="col" className="p-3 font-normal">Order</th>
                <th scope="col" className="hidden p-3 font-normal sm:table-cell">Date</th>
                <th scope="col" className="hidden p-3 font-normal lg:table-cell">Customer</th>
                <th scope="col" className="p-3 font-normal">Status</th>
                <th scope="col" className="p-3 text-right font-normal">Total</th>
              </tr>
            </thead>
            <tbody>
              {orders.map((order) => {
                const badge = orderStatus(order);
                const date = order.createdAt.toLocaleDateString("en-US", { dateStyle: "medium" });
                return (
                  <tr key={order.id} className="border-b border-line last:border-0">
                    <th scope="row" className="p-3 align-top font-normal">
                      <Link href={`${ORDERS_PATH}/${order.id}`} className="text-gold-bright hover:underline">
                        {order.orderNumber}
                      </Link>
                      <p className="mt-1 text-stone sm:hidden">{date}</p>
                      <p className="mt-1 break-all text-stone lg:hidden">{order.customerName || order.email}</p>
                    </th>
                    <td className="hidden p-3 align-top sm:table-cell">{date}</td>
                    <td className="hidden p-3 align-top lg:table-cell">
                      {order.customerName && <p>{order.customerName}</p>}
                      <p className="break-all text-stone">{order.email || "—"}</p>
                    </td>
                    <td className="p-3 align-top">
                      <span className={`inline-block rounded border px-2 py-1 text-sm leading-tight ${badge.className}`}>
                        {badge.label}
                      </span>
                    </td>
                    <td className="whitespace-nowrap p-3 text-right align-top tabular-nums">
                      {formatPrice(order.totalCents, order.currency)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {pageCount > 1 && (
        <nav aria-label="Order pages" className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm">
          <p className="text-stone">Page {page} of {pageCount} · {count} orders</p>
          <div className="flex gap-4">
            {page > 1 && (
              <Link
                href={{ pathname: ORDERS_PATH, query: { filter, q: search || undefined, page: page - 1 } }}
                className="text-gold-bright hover:underline"
              >
                Previous
              </Link>
            )}
            {page < pageCount && (
              <Link
                href={{ pathname: ORDERS_PATH, query: { filter, q: search || undefined, page: page + 1 } }}
                className="text-gold-bright hover:underline"
              >
                Next
              </Link>
            )}
          </div>
        </nav>
      )}
    </div>
  );
}
