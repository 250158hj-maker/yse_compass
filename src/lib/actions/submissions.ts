"use server";

import { auth } from "@/auth";
import { isId } from "@/lib/ids";
import { prisma } from "@/lib/prisma";
import { getSubmissionMatrix } from "@/lib/data/submission-matrix";
import { getPresentationDetail } from "@/lib/data/presentation-detail";
import { listOccasionPresentations } from "@/lib/data/presentation-list";
import { getOwnSummary, getSummaryImages, previewSummary, saveSummary, type SummaryInput } from "@/lib/data/summaries";
import { SubmissionError, listTeamSubmissions, submitMaterial, type SubmissionErrorCode } from "@/lib/data/submissions";
import type { Actor } from "@/lib/data/years";

// 対応: docs/requirements.md §3-3（概要の入力）・§3-4（提出）・§3-5（発表詳細）。規則と認可の本体は lib/data/ の submissions.ts・submission-matrix.ts・presentation-detail.ts・summaries.ts にある（一次防衛線）。ここは、サインイン済みのロールを
// 取り出して渡し、SubmissionError を画面が扱える結果に直すだけの薄い層。
// ロールはサインイン時にトークンへ載せた値で、解除の即時性は保証しない（H-30）。

export type SubmissionActionResult<T> = { ok: true; data: T } | { ok: false; code: SubmissionErrorCode | "unauthenticated" };

// 引数の形だけを確かめる（Server Action は画面の型を通らずに直接呼べるため）。値の規則はデータ層が確かめる。ロールの判定はここに足さない。
async function run<T>(valid: boolean, fn: (actor: Actor) => Promise<T>): Promise<SubmissionActionResult<T>> {
  const session = await auth();
  if (!session?.user) return { ok: false, code: "unauthenticated" };
  if (!valid) return { ok: false, code: "invalid_input" };
  try {
    return { ok: true, data: await fn({ userId: session.user.id, role: session.user.role }) };
  } catch (e) {
    if (e instanceof SubmissionError) return { ok: false, code: e.code };
    throw e;
  }
}

export async function submitMaterialAction(teamId: number, slotId: number, url: string) {
  return run(isId(teamId) && isId(slotId) && typeof url === "string", (actor) => submitMaterial(prisma, actor, teamId, slotId, url));
}

export async function listTeamSubmissionsAction(teamId: number, occasionId: number) {
  return run(isId(teamId) && isId(occasionId), (actor) => listTeamSubmissions(prisma, actor, teamId, occasionId));
}

export async function getSubmissionMatrixAction(occasionId: number) {
  return run(isId(occasionId), (actor) => getSubmissionMatrix(prisma, actor, occasionId));
}

export async function getPresentationDetailAction(teamId: number, occasionId: number) {
  return run(isId(teamId) && isId(occasionId), (actor) => getPresentationDetail(prisma, actor, teamId, occasionId));
}

// 画面から送る画像は、1 枚ずつオブジェクト（新しい画像は { data, x, y, width, height }、保存済みの画像は { keep, x, y, width, height }）で送る。
// バイト列の配列（Uint8Array[]）をそのまま送ると、React が Server Action の引数を受け取るとき、配列の中のバイト列の長さ（バイト数）を合計して、
// 上限（既定 100 万。Next の設定では変えられない）に数えるため、2 枚で約 1MB を超えると、関数に届く前に 500 になる（Issue #334）。
// オブジェクトで包むと数えられない（React のエラーの文面が勧める「intermediate objects」）。10MB × 2 枚まで通ることを、React の送信（encodeReply）と受け取り（decodeReply）で確かめた。
// 形（オブジェクトか・バイト列か・位置と大きさ）は、データ層が確かめて invalid_image で断る。バイト列をそのまま並べた形も、データ層が断る
// （そのまま通すと、小さい画像では通り、大きい画像で初めて 500 になるため、関数の側でも受けない）。
export type SummaryActionInput = SummaryInput;

// 概要の中身（欄・自由な欄・画像）の形と値は、データ層が確かめる。ここでは、入力がオブジェクトであることだけを確かめる。
export async function saveSummaryAction(teamId: number, occasionId: number, input: SummaryActionInput) {
  return run(isId(teamId) && isId(occasionId) && typeof input === "object" && input !== null, (actor) => saveSummary(prisma, actor, teamId, occasionId, input));
}

// SC-10 のプレビュー（そのチームの 1 ページの PDF）。保存前の本文と、保存済みの画像（keep）の位置と大きさを受ける。Buffer ではなく Uint8Array で返す。
export async function previewSummaryAction(teamId: number, occasionId: number, input: SummaryActionInput) {
  return run(isId(teamId) && isId(occasionId) && typeof input === "object" && input !== null, async (actor) => new Uint8Array(await previewSummary(prisma, actor, teamId, occasionId, input)));
}

export async function getOwnSummaryAction(teamId: number, occasionId: number) {
  return run(isId(teamId) && isId(occasionId), (actor) => getOwnSummary(prisma, actor, teamId, occasionId));
}

// 概要の画像（取り込み済みの JPEG のバイト列と、紙面の上の位置と大きさ）。Buffer ではなく Uint8Array にして返す（画面への受け渡しの形を単純にするため）。
// 画面との間で、画像のバイト列を Server Action の引数・戻り値として受け渡せるかは、画面の側の実装と一緒に確かめる（このファイルのテストは、関数の呼び出しまでで、画面との送受信は通らない）。
export async function getSummaryImagesAction(teamId: number, occasionId: number) {
  return run(isId(teamId) && isId(occasionId), async (actor) => (await getSummaryImages(prisma, actor, teamId, occasionId)).map((image) => ({ ...image, imageData: new Uint8Array(image.imageData) })));
}

export async function listOccasionPresentationsAction(occasionId: number) {
  return run(isId(occasionId), (actor) => listOccasionPresentations(prisma, actor, occasionId));
}
