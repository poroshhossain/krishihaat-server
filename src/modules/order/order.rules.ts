export type OrderableBatch = {
  status: string;
  harvestDate: Date;
  availableKg: number;
  reservedKg?: number;
  minOrderKg: number;
  pricePerKg: number;
  deliveryCharge: number;
};

export type OrderValidation =
  | { ok: true; subtotal: number; total: number }
  | { ok: false; message: string };

/** Stock that can still be reserved by a new pending order. */
export const availableForOrder = (batch: OrderableBatch): number =>
  Math.max(0, batch.availableKg - (batch.reservedKg ?? 0));

export const calculateOrderAmount = (
  quantityKg: number,
  pricePerKg: number,
  deliveryCharge: number,
): { subtotal: number; total: number } => {
  const subtotal = Math.round(quantityKg * pricePerKg * 100) / 100;
  const total = Math.round((subtotal + deliveryCharge) * 100) / 100;
  return { subtotal, total };
};

/** Pure validation shared by the order route and its tests. */
export const validateOrderRequest = (
  batch: OrderableBatch,
  quantityKg: number,
  now = Date.now(),
): OrderValidation => {
  if (!Number.isInteger(quantityKg) || quantityKg <= 0) {
    return { ok: false, message: "Quantity must be a whole number greater than zero" };
  }
  if (batch.status !== "open") {
    return { ok: false, message: "Batch is not open for orders" };
  }
  if (new Date(batch.harvestDate).getTime() <= now) {
    return { ok: false, message: "Harvest date has passed" };
  }
  const available = availableForOrder(batch);
  if (available <= 0) {
    return { ok: false, message: "Batch is sold out" };
  }
  if (quantityKg < batch.minOrderKg) {
    return { ok: false, message: `Minimum order is ${batch.minOrderKg} kg` };
  }
  if (quantityKg > available) {
    return { ok: false, message: `Only ${available} kg are available` };
  }
  return { ok: true, ...calculateOrderAmount(quantityKg, batch.pricePerKg, batch.deliveryCharge) };
};
