import Stripe from "stripe";
import { env, isConfigured } from "./env.js";

let stripeClient: Stripe | null = null;

export function isStripeConfigured(): boolean {
  return isConfigured(env.stripeSecretKey);
}

/** Lazily instantiates Stripe so the server can boot without payment keys. */
export function getStripe(): Stripe {
  if (!isStripeConfigured()) {
    throw new Error(
      "Stripe is not configured. Add a valid STRIPE_SECRET_KEY to pixelmart-server/.env"
    );
  }
  if (!stripeClient) {
    stripeClient = new Stripe(env.stripeSecretKey);
  }
  return stripeClient;
}

export function isStripeWebhookConfigured(): boolean {
  return isConfigured(env.stripeWebhookSecret);
}
