import { describe, expect, it } from "vitest";
import { descriptionKey } from "../src/descriptions";

describe("descriptionKey", () => {
  it("ignores accents, case and extra spaces", () => {
    expect(descriptionKey("  Pão   Francês ")).toBe(descriptionKey("pao frances"));
    expect(descriptionKey("Pão")).not.toBe(descriptionKey("Pães"));
  });
});
