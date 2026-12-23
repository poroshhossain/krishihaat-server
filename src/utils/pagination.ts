import { z } from "zod";

export const paginationSchema = z
  .object({
    page: z.coerce.number().int().positive().default(1),
    limit: z.coerce.number().int().positive().max(50).default(9),
  })
  .strict();

export type PaginationQuery = z.infer<typeof paginationSchema>;

export const paginate = (input: PaginationQuery) => ({
  page: input.page,
  limit: input.limit,
  skip: (input.page - 1) * input.limit,
});

/** Uniform paginated response shape for "my" and operator-owned lists. */
export const pageResponse = <T>(
  key: string,
  items: T[],
  total: number,
  page: number,
  limit: number,
) => ({
  [key]: items,
  total,
  page,
  totalPages: Math.ceil(total / limit),
});
