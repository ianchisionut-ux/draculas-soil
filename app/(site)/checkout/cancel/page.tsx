import Link from "next/link";

export const dynamic = "force-dynamic";

export default function CheckoutCancelPage() {
  return (
    <div className="mx-auto max-w-xl px-6 py-24 text-center">
      <h1 className="font-display text-4xl">Checkout paused</h1>
      <p className="mt-4 text-stone">
        Your cart is saved. You can return to it whenever you&apos;re ready to check out.
      </p>
      <Link
        href="/cart"
        className="mt-8 inline-block bg-blood px-8 py-3 font-label text-xs tracking-[0.15em] text-bone hover:bg-blood-bright"
      >
        BACK TO CART
      </Link>
    </div>
  );
}
