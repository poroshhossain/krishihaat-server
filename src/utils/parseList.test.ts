import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseList } from "./parseList.js";

describe("parseList", () => {
  it("returns an empty array for missing or blank input", () => {
    assert.deepEqual(parseList(undefined), []);
    assert.deepEqual(parseList("   "), []);
  });

  it("splits, trims and drops empty entries", () => {
    assert.deepEqual(parseList("a, b ,,c"), ["a", "b", "c"]);
  });
});
