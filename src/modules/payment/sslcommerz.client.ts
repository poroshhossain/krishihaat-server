import { requireConfigValue, type SslCommerzConfig } from "../../config/env.js";
import { PaymentError } from "../../errors/AppError.js";

export interface CreateSessionInput {
  tranId: string;
  amount: number;
  buyerName: string;
  buyerEmail: string;
  buyerPhone?: string;
  deliveryAddress?: string;
  productName: string;
}

export interface SessionResponse {
  gatewayPageUrl: string;
  sessionKey: string;
}

export interface ValidationResponse {
  status: "VALID" | "VALIDATED" | "INVALID_TRANSACTION";
  tranId: string;
  valId: string;
  amount: number;
  currency: string;
  cardType?: string;
  riskLevel?: string;
}

export interface TransactionQueryResponse {
  status: string;
  tranId: string;
  amount: number;
  currency: string;
}

export interface SslCommerzClient {
  createSession(input: CreateSessionInput): Promise<SessionResponse>;
  validate(valId: string): Promise<ValidationResponse>;
  queryByTranId(tranId: string): Promise<TransactionQueryResponse>;
}

const asJson = (value: unknown): Record<string, unknown> => {
  if (value && typeof value === "object") return value as Record<string, unknown>;
  return {};
};

/** Thin HTTP client for the SSLCommerz v4 sandbox/live REST endpoints. */
export const createSslCommerzClient = (config: SslCommerzConfig): SslCommerzClient => {
  const credentials = () => ({
    store_id: requireConfigValue(config.storeId, "SSLCOMMERZ_STORE_ID"),
    store_passwd: requireConfigValue(config.storePassword, "SSLCOMMERZ_STORE_PASSWORD"),
  });
  const baseUrl = config.baseUrl.replace(/\/$/, "");

  return {
    async createSession(input) {
      const creds = credentials();
      const amount = input.amount.toFixed(2);
      const body = new URLSearchParams({
        ...creds,
        total_amount: amount,
        currency: "BDT",
        tran_id: input.tranId,
        success_url: config.successUrl,
        fail_url: config.failUrl,
        cancel_url: config.cancelUrl,
        ...(config.ipnUrl ? { ipn_url: config.ipnUrl } : {}),
        cus_name: input.buyerName,
        cus_email: input.buyerEmail,
        cus_phone: input.buyerPhone ?? " ",
        cus_add1: input.deliveryAddress ?? " ",
        cus_city: "Dhaka",
        cus_country: "Bangladesh",
        shipping_method: "NO",
        product_name: input.productName,
        product_category: "Agriculture",
        product_profile: "general",
        num_item: "1",
        item_name: input.productName,
        item_amount: amount,
        item_qty: "1",
      });

      const response = await fetch(`${baseUrl}/gwprocess/v4/api.php`, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body,
        signal: AbortSignal.timeout(15000),
      });
      const data = asJson(await response.json().catch(() => null));
      if (!response.ok || data.status !== "VALID" || !data.GatewayPageURL) {
        throw new PaymentError("SSLCommerz session creation failed", {
          gatewayStatus: data.status,
          reason: data.failedreason,
        });
      }
      return {
        gatewayPageUrl: String(data.GatewayPageURL),
        sessionKey: String(data.sessionkey ?? ""),
      };
    },

    async validate(valId) {
      const creds = credentials();
      const url = new URL(`${baseUrl}/validator/api/validationserverAPI.php`);
      url.searchParams.set("val_id", valId);
      url.searchParams.set("store_id", creds.store_id);
      url.searchParams.set("store_passwd", creds.store_passwd);
      url.searchParams.set("v", "1");
      url.searchParams.set("format", "json");

      const response = await fetch(url, {
        signal: AbortSignal.timeout(15000),
      });
      const data = asJson(await response.json().catch(() => null));
      const status = String(data.status ?? "INVALID_TRANSACTION");
      return {
        status:
          status === "VALID" || status === "VALIDATED" || status === "INVALID_TRANSACTION"
            ? status
            : "INVALID_TRANSACTION",
        tranId: String(data.tran_id ?? ""),
        valId: String(data.val_id ?? valId),
        amount: Number(data.amount ?? 0),
        currency: String(data.currency ?? ""),
        ...(data.card_type ? { cardType: String(data.card_type) } : {}),
        ...(data.risk_level !== undefined ? { riskLevel: String(data.risk_level) } : {}),
      };
    },

    async queryByTranId(tranId) {
      const creds = credentials();
      const url = new URL(`${baseUrl}/validator/api/merchantTransIDvalidationAPI.php`);
      url.searchParams.set("tran_id", tranId);
      url.searchParams.set("store_id", creds.store_id);
      url.searchParams.set("store_passwd", creds.store_passwd);
      url.searchParams.set("v", "1");
      url.searchParams.set("format", "json");

      const response = await fetch(url, { signal: AbortSignal.timeout(15000) });
      const data = asJson(await response.json().catch(() => null));
      return {
        status: String(data.status ?? ""),
        tranId: String(data.tran_id ?? tranId),
        amount: Number(data.amount ?? 0),
        currency: String(data.currency ?? ""),
      };
    },
  };
};
