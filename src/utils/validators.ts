/** Reject NaN/Infinity in addition to Mongoose's range checks. */
export const finiteNumber = {
  validator: (value: unknown): boolean => typeof value === "number" && Number.isFinite(value),
  message: "Must be a finite number",
};
