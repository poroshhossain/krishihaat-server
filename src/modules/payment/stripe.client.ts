import Stripe from "stripe";
import { requireConfigValue, type StripeConfig } from "../../config/env.js";

/** Minimal Stripe surface used by the payment service (injectable in tests). */
export interface StripeGateway {
  createCheckoutSession(params: Stripe.Checkout.SessionCreateParams): Promise<Stripe.Checkout.Session>;
  retrieveSession(id: string): Promise<Stripe.Checkout.Session>;
  constructEvent(payload: Buffer | string, signature: string, secret: string): Stripe.Event;
}

/** Stripe uses minor units; BDT is a two-decimal presentment currency (paisa). */
export const toMinorUnits = (amount: number): number => Math.round(amount * 100);

export const createStripeGateway = (config: StripeConfig): StripeGateway => {
  const client = new Stripe(requireConfigValue(config.secretKey, "STRIPE_SECRET_KEY"));

  return {
    createCheckoutSession(params) {
      return client.checkout.sessions.create(params);
    },
    retrieveSession(id) {
      return client.checkout.sessions.retrieve(id);
    },
    constructEvent(payload, signature, secret) {
      return client.webhooks.constructEvent(payload, signature, secret);
    },
  };
};
