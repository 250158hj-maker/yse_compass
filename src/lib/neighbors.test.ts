import { describe, expect, it } from "vitest";
import { neighbors } from "@/lib/neighbors";

describe("neighbors", () => {
  const items = ["a", "b", "c"];
  const at = (value: string) => neighbors(items, (x) => x === value);

  it("真ん中は、前と後ろがある", () => {
    expect(at("b")).toEqual({ index: 1, prev: "a", next: "c" });
  });

  it("先頭は前なし、末尾は後ろなし", () => {
    expect(at("a")).toEqual({ index: 0, prev: null, next: "b" });
    expect(at("c")).toEqual({ index: 2, prev: "b", next: null });
  });

  it("並びに無いときは、両方なし", () => {
    expect(at("z")).toEqual({ index: -1, prev: null, next: null });
    expect(neighbors([], () => true)).toEqual({ index: -1, prev: null, next: null });
  });
});
