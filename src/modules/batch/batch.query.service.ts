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

/**
 * Reusable query builder: turns validated query params into a MongoDB filter,
 * sort clause and pagination. No request/response objects are used here.
 */
export const buildBatchQuery = (input: ListBatchesQuery): BuiltQuery => {
  const filter: QueryFilter = {};

  if (input.search) {
    const pattern = new RegExp(escapeRegex(input.search), "i");
    filter.$or = [
      { title: pattern },
      { cropName: pattern },
      { description: pattern },
      { district: pattern },
    ];
  }
  if (input.cropId) filter.cropId = input.cropId;
  if (input.category) filter.category = input.category;
  if (input.district) filter.district = input.district;
  if (input.status) filter.status = input.status;

  if (input.harvestFrom || input.harvestTo) {
    filter.harvestDate = {
      ...(input.harvestFrom ? { $gte: input.harvestFrom } : {}),
      ...(input.harvestTo ? { $lte: input.harvestTo } : {}),
    };
  }
  if (input.minPrice !== undefined || input.maxPrice !== undefined) {
    filter.pricePerKg = {
      ...(input.minPrice !== undefined ? { $gte: input.minPrice } : {}),
      ...(input.maxPrice !== undefined ? { $lte: input.maxPrice } : {}),
    };
  }

  const sort: QuerySort = {
    [input.sortBy]: input.order === "asc" ? 1 : -1,
    _id: 1,
  };

  return { filter, sort, ...paginate(input.page, input.limit) };
};
