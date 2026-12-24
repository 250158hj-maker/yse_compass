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

  it("組んでいる間に同じ中身を頼まれても、組むのは 1 回", async () => {
    const render = vi.fn(async (t: BookletTeam) => Buffer.from(t.introduction ?? ""));
    const results = await Promise.all([renderPaper(team("う", 1), render), renderPaper(team("う", 1), render)]);
    expect(results[0]).toBe(results[1]);
    expect(render).toHaveBeenCalledTimes(1);
  });

  it("組むのに失敗した結果は残さず、次は組み直す", async () => {
    const render = vi.fn(async () => Buffer.from("え")).mockRejectedValueOnce(new Error("render failed"));
    await expect(renderPaper(team("え", 1), render)).rejects.toThrow("render failed");
    expect(await renderPaper(team("え", 1), render)).toBe(Buffer.from("え").toString("base64"));
    expect(render).toHaveBeenCalledTimes(2);
  });
});
