import { configureStripeOrderEvents } from "@/lib/actions/settings";
import { getSettings } from "@/lib/settings";
import { ORDER_WEBHOOK_EVENTS } from "@/lib/stripe-order-events";
import { StripeSettingsForm } from "@/components/admin/StripeSettingsForm";

function mask(value: string): string {
  if (!value) return "";
  return `${value.slice(0, 7)}${"•".repeat(Math.max(0, value.length - 11))}${value.slice(-4)}`;
}

const webhookNotices: Record<string, string> = {
  enabled: "The Stripe endpoint is subscribed to all order events.",
  missing: "Set the signing secret and check that Stripe has one enabled endpoint at the URL below.",
  failed: "Could not update this endpoint. Check its events and your API key permissions in Stripe.",
};

export default async function AdminStripeSettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ webhook?: string }>;
}) {
  const { webhook } = await searchParams;
  const message = Object.hasOwn(webhookNotices, webhook ?? "") ? webhookNotices[webhook!] : null;
  const settings = await getSettings([
    "stripe_publishable_key",
    "stripe_secret_key",
    "stripe_webhook_secret",
  ]);
  const siteUrl = process.env.SITE_URL || "https://your-site.com";
  const endpoint = new URL("/api/webhooks/stripe", siteUrl).href;

  return (
    <div className="max-w-2xl">
      <h1 className="font-display text-4xl">Stripe settings</h1>
      <p className="mt-2 text-sm text-stone">
        Manage your{" "}
        <a
          href="https://dashboard.stripe.com/apikeys"
          target="_blank"
          rel="noreferrer"
          className="text-gold-bright underline underline-offset-4"
        >
          Stripe API keys
        </a>
        .
      </p>

      <div className="mt-6 border border-line bg-ink p-4 text-sm">
        <h2 className="font-label text-sm tracking-wide text-gold-bright">Order webhook</h2>
        <p className="mt-2 text-stone">
          Configure this endpoint in Stripe to receive payment, expiration and refund updates.
        </p>
        <code className="mt-2 block break-all border border-line bg-void px-3 py-2 text-bone">
          {endpoint}
        </code>
        <ul className="mt-3 space-y-1 text-stone">
          {ORDER_WEBHOOK_EVENTS.map((event) => (
            <li key={event}><code className="break-all">{event}</code></li>
          ))}
        </ul>
        {message && <p role="status" className="mt-3 text-bone">{message}</p>}
        <form action={configureStripeOrderEvents} className="mt-4">
          <button
            type="submit"
            className="border border-gold px-4 py-2 font-label text-xs tracking-wider text-gold-bright hover:bg-void"
          >
            Enable order events
          </button>
        </form>
      </div>

      <StripeSettingsForm settings={{
        stripe_publishable_key: settings.stripe_publishable_key,
        stripe_secret_key: mask(settings.stripe_secret_key),
        stripe_webhook_secret: mask(settings.stripe_webhook_secret),
      }} />
    </div>
  );
}
