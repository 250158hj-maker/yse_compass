import { createHash } from "node:crypto";
import { renderSummaryPreview, type BookletTeam } from "@/lib/pdf/summary-booklet";

// 同じ中身の紙面は組み直さない（発表詳細は、いいね・コメントのたびに読み込み直すため）。
// 鍵は紙面の中身そのもの（本文・画像が変われば組み直す）。見られる人かどうかは、呼ぶ側が毎回、データの関数で確かめる。
// 組み終わる前の結果（Promise）を持つ。起動直後に同じ紙面への依頼が重なっても、組むのを 1 回にするため（#513）。
const MAX = 20;
const cache = new Map<string, Promise<string>>();

export async function renderPaper(team: BookletTeam, render: (team: BookletTeam) => Promise<Buffer> = renderSummaryPreview): Promise<string> {
  const hash = createHash("sha256").update(JSON.stringify(team, (key, value) => (key === "data" ? undefined : value)));
  for (const image of team.images) hash.update(image.data);
  const key = hash.digest("hex");
  const data =
    cache.get(key) ??
    render(team).then(
      (pdf) => pdf.toString("base64"),
      (e) => {
        cache.delete(key);
        throw e;
      },
    );
  cache.delete(key);
  cache.set(key, data);
  if (cache.size > MAX) cache.delete(cache.keys().next().value!);
  return data;
}
