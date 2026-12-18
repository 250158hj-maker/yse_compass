import { describe, expect, it, vi } from "vitest";
import type { BookletTeam } from "@/lib/pdf/summary-booklet";
import { renderPaper } from "./paper-cache";

const team = (introduction: string, pixel: number) =>
  ({ introduction, images: [{ x: 0, y: 0, width: 1, height: 1, data: new Uint8Array([pixel]) }] }) as unknown as BookletTeam;

describe("renderPaper", () => {
  it("同じ中身は組み直さず、本文か画像が変われば組み直す", async () => {
    const render = vi.fn(async (t: BookletTeam) => Buffer.from(t.introduction ?? ""));
    await renderPaper(team("あ", 1), render);
    expect(await renderPaper(team("あ", 1), render)).toBe(Buffer.from("あ").toString("base64"));
    expect(render).toHaveBeenCalledTimes(1);
    await renderPaper(team("い", 1), render);
    await renderPaper(team("あ", 2), render);
    expect(render).toHaveBeenCalledTimes(3);
  });
});
