import Image from "next/image";
import Link from "next/link";
import { ClearPaidCart } from "@/components/site/ClearPaidCart";
import { getCheckoutReceipt } from "@/lib/order-payments";

export const dynamic = "force-dynamic";

const checkoutMessages = {
  PAID: {
    title: "Order confirmed",
    description: "Thank you! You'll receive a confirmation email with your order details.",
  },
  PENDING: {
    title: "Payment pending",
    description: "Your payment is awaiting confirmation. We'll email you when it goes through.",
  },
  ABANDONED: {
    title: "Checkout expired",
    description: "This checkout expired before payment. Your cart is still saved.",
  },
  PAYMENT_FAILED: {
    title: "Payment unsuccessful",
    description: "Your payment didn't go through. Return to your cart to try again.",
  },
  REFUNDED: {
    title: "Payment refunded",
    description: "This payment was refunded. Contact us if you have any questions.",
  },
  UNKNOWN: {
    title: "Payment status unavailable",
    description: "If you've already paid, check your email or contact us before trying again.",
  },
};

export default async function CheckoutSuccessPage({
  searchParams,
}: {
  searchParams: Promise<{ order?: string | string[]; session_id?: string | string[] }>;
}) {
  const { order, session_id: sessionId } = await searchParams;
  let receipt: Awaited<ReturnType<typeof getCheckoutReceipt>> = null;
  if (
    typeof order === "string" && /^DS-\d{6}$/.test(order) &&
    typeof sessionId === "string" && /^cs_[a-zA-Z0-9_]{1,180}$/.test(sessionId)
  ) {
    try {
      receipt = await getCheckoutReceipt(sessionId, order);
    } catch (error) {
      console.error("Could not verify checkout receipt:", error);
    }
  }

  const status = receipt?.status ?? "UNKNOWN";
  const { title, description } = checkoutMessages[status];
  const canRetry = status === "ABANDONED" || status === "PAYMENT_FAILED";

  return (
    <div className="mx-auto max-w-xl px-6 py-24 text-center">
      {receipt?.status === "PAID" && (
        <>
          <ClearPaidCart orderNumber={receipt.orderNumber} />
          <Image
            src="/images/wax-seal.png"
            alt=""
            width={96}
            height={96}
            className="mx-auto mb-6 h-24 w-24 object-contain"
          />
        </>
      )}
      <h1 className="font-display text-4xl">{title}</h1>
      {receipt && (
        <p className="mt-2 font-label text-sm tracking-wide text-gold-bright">
          #{receipt.orderNumber}
        </p>
      )}
      <p className="mt-4 text-stone">{description}</p>
      <Link
        href={canRetry ? "/cart" : "/"}
        className="mt-8 inline-block bg-blood px-8 py-3 font-label text-xs tracking-[0.15em] text-bone hover:bg-blood-bright"
      >
        {canRetry ? "BACK TO CART" : "BACK TO HOME"}
      </Link>
    </div>
  );
}
