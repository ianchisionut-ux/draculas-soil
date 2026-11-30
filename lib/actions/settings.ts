"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type Stripe from "stripe";
import bcrypt from "bcryptjs";
import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import { getSetting, setSettings } from "@/lib/settings";
import { getStripeClient } from "@/lib/stripe";
import { ORDER_WEBHOOK_EVENTS } from "@/lib/stripe-order-events";

export type ActionState = { error?: string; success?: string } | null;

async function requireAdminSession() {
  const session = await auth();
  if (!session?.user?.email) throw new Error("Unauthorized");
  return session.user.email as string;
}

export async function updateSiteSettings(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    await requireAdminSession();

    const money = (key: string): string => {
      const value = Number(formData.get(key));
      if (!Number.isFinite(value) || value < 0 || !Number.isSafeInteger(Math.round(value * 100))) {
        throw new Error("Shipping amounts must be valid non-negative numbers.");
      }
      return String(Math.round(value * 100));
    };

    await setSettings({
      site_name: String(formData.get("site_name") || ""),
      site_tagline: String(formData.get("site_tagline") || ""),
      contact_email: String(formData.get("contact_email") || ""),
      support_phone: String(formData.get("support_phone") || ""),
      currency: String(formData.get("currency") || "usd"),
      shipping_flat_cents: money("shipping_us"),
      free_shipping_threshold_cents: money("free_shipping_threshold"),
      shipping_world_cents: money("shipping_world"),
      seo_default_title: String(formData.get("seo_default_title") || ""),
      seo_default_description: String(formData.get("seo_default_description") || ""),
      og_image_url: String(formData.get("og_image_url") || ""),
      google_site_verification: String(formData.get("google_site_verification") || ""),
      story_title: String(formData.get("story_title") || ""),
      story_text: String(formData.get("story_text") || ""),
    });

    revalidatePath("/admin/settings");
    revalidatePath("/");
    return { success: "Settings saved." };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Something went wrong." };
  }
}

export async function updateStripeSettings(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    await requireAdminSession();

    const publishable = String(formData.get("stripe_publishable_key") || "").trim();
    const secret = String(formData.get("stripe_secret_key") || "").trim();
    const webhookSecret = String(formData.get("stripe_webhook_secret") || "").trim();

    const values: Record<string, string> = { stripe_publishable_key: publishable };
    // Only overwrite secret fields if the admin actually typed something new,
    // so re-saving the form doesn't blank out a key left masked/untouched.
    if (secret) values.stripe_secret_key = secret;
    if (webhookSecret) values.stripe_webhook_secret = webhookSecret;

    await setSettings(values);
    revalidatePath("/admin/settings/stripe");
    revalidatePath("/admin");
    return { success: "Stripe settings saved." };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Something went wrong." };
  }
}

async function enableStripeOrderEvents() {
  const siteUrl = process.env.SITE_URL;
  if (!siteUrl || !(await getSetting("stripe_webhook_secret"))) return "missing";
  const url = new URL("/api/webhooks/stripe", siteUrl).href;
  const stripe = await getStripeClient();

  const endpoints: Stripe.WebhookEndpoint[] = [];
  for await (const endpoint of stripe.webhookEndpoints.list({ limit: 100 })) {
    if (endpoint.url === url) endpoints.push(endpoint);
  }
  const [endpoint] = endpoints;
  if (!endpoint || endpoints.length !== 1 || endpoint.status !== "enabled") return "missing";

  if (!endpoint.enabled_events.includes("*")) {
    const missing = ORDER_WEBHOOK_EVENTS.filter((event) => !endpoint.enabled_events.includes(event));
    if (missing.length) {
      const enabledEvents = endpoint.enabled_events as Stripe.WebhookEndpointUpdateParams.EnabledEvent[];
      await stripe.webhookEndpoints.update(endpoint.id, {
        enabled_events: [...enabledEvents, ...missing],
      });
    }
  }
  return "enabled";
}

export async function configureStripeOrderEvents() {
  await requireAdminSession();

  let result: string;
  try {
    result = await enableStripeOrderEvents();
  } catch (error) {
    console.error("Could not configure Stripe order events:", error instanceof Error ? error.name : error);
    result = "failed";
  }
  redirect(`/admin/settings/stripe?webhook=${result}`);
}

export async function updateEmailSettings(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    await requireAdminSession();

    const apiKey = String(formData.get("resend_api_key") || "").trim();
    const emailFrom = String(formData.get("email_from") || "").trim();
    const enabled = formData.get("order_emails_enabled") === "on";

    const values: Record<string, string> = {
      email_from: emailFrom,
      order_emails_enabled: enabled ? "true" : "false",
    };
    // Only overwrite the API key if the admin actually typed a new one.
    if (apiKey) values.resend_api_key = apiKey;

    await setSettings(values);
    revalidatePath("/admin/settings/email");
    return { success: "Email settings saved." };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Something went wrong." };
  }
}

export async function changeAdminPassword(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const email = await requireAdminSession();

    const currentPassword = String(formData.get("currentPassword") || "");
    const newPassword = String(formData.get("newPassword") || "");
    const confirmPassword = String(formData.get("confirmPassword") || "");

    if (newPassword.length < 8) {
      return { error: "New password must be at least 8 characters." };
    }
    if (newPassword !== confirmPassword) {
      return { error: "New passwords do not match." };
    }

    const admin = await prisma.admin.findUnique({ where: { email } });
    if (!admin) return { error: "Account not found." };

    const valid = await bcrypt.compare(currentPassword, admin.passwordHash);
    if (!valid) return { error: "Current password is incorrect." };

    const passwordHash = await bcrypt.hash(newPassword, 12);
    await prisma.admin.update({ where: { id: admin.id }, data: { passwordHash } });

    return { success: "Password changed successfully." };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Something went wrong." };
  }
}
