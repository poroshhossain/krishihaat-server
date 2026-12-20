import type { ListBatchesQuery } from "./batch.validation.js";

export type QueryFilter = Record<string, unknown>;
export type QuerySort = Record<string, 1 | -1>;

export interface BuiltQuery {
  filter: QueryFilter;
  sort: QuerySort;
  page: number;
  limit: number;
  skip: number;
}

/** Generic pagination maths, reusable by other list endpoints. */
export const paginate = (page: number, limit: number) => ({
  page,
  limit,
  skip: (page - 1) * limit,
});

const escapeRegex = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const SORT_MAP: Record<ListBatchesQuery["sort"], QuerySort> = {
  "price-asc": { pricePerKg: 1 },
  "price-desc": { pricePerKg: -1 },
  "harvest-asc": { harvestDate: 1 },
  latest: { createdAt: -1 },
};

/**
 * Reusable server-side query builder: validated params become a MongoDB
 * filter, sort clause and skip/limit. No JavaScript-side filtering occurs.
 * Public batches are always restricted to status "open".
 */
export const buildBatchQuery = (input: ListBatchesQuery): BuiltQuery => {
  const filter: QueryFilter = { status: "open" };

  if (input.search) {
    const pattern = new RegExp(escapeRegex(input.search), "i");
    filter.$or = [{ title: pattern }, { cropName: pattern }];
  }
  if (input.category) filter.category = input.category;
  if (input.district) filter.district = input.district;
  if (input.inStock === true) filter.availableKg = { $gt: 0 };

  const sort: QuerySort = {
    ...SORT_MAP[input.sort],
    _id: 1, // stable tie-breaker for deterministic pagination
  };

  return { filter, sort, ...paginate(input.page, input.limit) };
};
