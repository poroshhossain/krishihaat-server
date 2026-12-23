import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildBatchQuery, paginate } from "./batch.query.service.js";
import { listBatchesQuerySchema } from "./batch.validation.js";

describe("buildBatchQuery", () => {
  it("applies defaults and always restricts to open batches", () => {
    const built = buildBatchQuery(listBatchesQuerySchema.parse({}));
    assert.deepEqual(built.filter, { status: "open" });
    assert.deepEqual(built.sort, { harvestDate: 1, _id: 1 });
    assert.equal(built.page, 1);
    assert.equal(built.limit, 9);
    assert.equal(built.skip, 0);
  });

  it("builds search on title and crop name only", () => {
    const built = buildBatchQuery(
      listBatchesQuerySchema.parse({ search: "mango", category: "Fruit", district: "Rajshahi" }),
    );
    const or = built.filter.$or as Array<Record<string, RegExp>>;
    assert.equal(or.length, 2);
    assert.ok(or[0].title instanceof RegExp);
    assert.ok(or[1].cropName instanceof RegExp);
    assert.equal(built.filter.category, "Fruit");
    assert.equal(built.filter.district, "Rajshahi");
  });

  it("escapes regex metacharacters from search", () => {
    const built = buildBatchQuery(listBatchesQuerySchema.parse({ search: "a.*b" }));
    const or = built.filter.$or as Array<Record<string, RegExp>>;
    assert.ok(or[0].title.source.includes("\\.\\*"));
  });

  it("maps every supported sort option", () => {
    for (const [sort, expected] of [
      ["price-asc", { pricePerKg: 1, _id: 1 }],
      ["price-desc", { pricePerKg: -1, _id: 1 }],
      ["harvest-asc", { harvestDate: 1, _id: 1 }],
      ["latest", { createdAt: -1, _id: 1 }],
    ] as const) {
      const built = buildBatchQuery(listBatchesQuerySchema.parse({ sort }));
      assert.deepEqual(built.sort, expected);
    }
  });

  it("filters out sold-out batches when inStock is requested", () => {
    const built = buildBatchQuery(listBatchesQuerySchema.parse({ inStock: "true" }));
    assert.deepEqual(built.filter.availableKg, { $gt: 0 });
  });

  it("computes skip from page and limit", () => {
    const built = buildBatchQuery(
      listBatchesQuerySchema.parse({ page: 3, limit: 9, sort: "price-desc" }),
    );
    assert.equal(built.skip, 18);
    assert.equal(built.page, 3);
    assert.equal(built.limit, 9);
  });

  it("rejects invalid page/limit before building a query", () => {
    assert.throws(() => listBatchesQuerySchema.parse({ page: 0 }));
    assert.throws(() => listBatchesQuerySchema.parse({ limit: 0 }));
    assert.throws(() => listBatchesQuerySchema.parse({ limit: 51 }));
    assert.throws(() => listBatchesQuerySchema.parse({ sort: "title-asc" }));
  });
});

describe("paginate", () => {
  it("returns skip, page and limit", () => {
    assert.deepEqual(paginate(1, 9), { page: 1, limit: 9, skip: 0 });
    assert.deepEqual(paginate(4, 9), { page: 4, limit: 9, skip: 27 });
  });
});
