import { describe, expect, it } from "vitest";
import { isLeavingClick } from "@/lib/leave-guard";

const click = { button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false };
const link = { href: "https://example.test/announcements", target: "", download: false };
const here = "https://example.test/announcements/1/teams/1/summary";

describe("isLeavingClick", () => {
  it("同じタブで別の画面へ移るクリックは、離れる", () => {
    expect(isLeavingClick(click, link, here)).toBe(true);
  });

  it.each([
    ["別タブで開くリンク", click, { ...link, target: "_blank" }],
    ["ダウンロード", click, { ...link, download: true }],
    ["Ctrl を押しながら", { ...click, ctrlKey: true }, link],
    ["⌘ を押しながら", { ...click, metaKey: true }, link],
    ["Shift を押しながら", { ...click, shiftKey: true }, link],
    ["左以外のボタン", { ...click, button: 1 }, link],
    ["同じ画面の中の移動", click, { ...link, href: `${here}#summary` }],
  ])("%sは、離れない", (_name, e, a) => {
    expect(isLeavingClick(e, a, here)).toBe(false);
  });
});
