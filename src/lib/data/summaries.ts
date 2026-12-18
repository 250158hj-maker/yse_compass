import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { isId } from "@/lib/ids";
import { SUMMARY_SLOT_TYPE } from "@/lib/data/slots";
import { normalizeSummaryImage } from "@/lib/data/summary-image";
import { renderSummaryPreview, type BookletTeam } from "@/lib/pdf/summary-booklet";
import { isLate, isMemberOf, SubmissionError } from "@/lib/data/submissions";
import type { Actor } from "@/lib/data/years";
import { MAX_SUMMARY_IMAGES } from "@/lib/summary-image-rules";

// 対応: docs/requirements.md §3-3（概要の入力）・design/04-screen.md SC-10（S1 のみ）。
// 先行方針で組んでいる（06 の列は現行のまま。決着したら変わる箇所は、各項の先行方針に書かれた範囲）:
//   H-37 概要の本文は L2 の 6 欄（はじめに・作品概要・使用技術・終わりに＋チームが見出しを付ける自由な欄）。字数の上限は実装しない（H-53 の先行方針。1 ページに収めるための上限の話で、サーバーを守る上限は別にある：MAX_SUMMARY_TEXT_LENGTH）／
//   H-52・H-53 概要の画像は summary_images（06 6-3・暫定）に、サーバーが縮めた JPEG だけを保存する（元の画像は保存しない）。枚数・形式・容量・縮小の値は
//     H-53 ①④ が未決の間の仮置きで、summary-image-rules.ts の 1 か所に置く。画像は本文の欄に数えない（画像だけの保存は empty_summary）。
//     images を指定しない保存は画像を変えず、配列を渡すとその配列で入れ替える（空の配列は全部消す）。画像だけを変えた保存でも最終更新日時を進める（06 の注）／
//   decisions.md 2026-11-30 の概要ページの形の行 ① 画像ごとに、紙面の上の位置と大きさ（左上を原点とする pt）を持つ。値は有限の数で、幅と高さは正であることだけを確かめる
//     （紙面の外も断らない。H-80 ③ の既定）。保存済みの画像は keep（いまの並びの番号）で指して、本体を送り直さずに位置と大きさだけを変えられる（06 の主担当の仮置き）／
//   H-27 締切が未設定の枠は、遅延の対象外。
// 提出済みかどうかは、概要の行の有無で見る（提出状況一覧 SC-06 と提出状況サマリが、そう見る）。だから、全欄が空の保存は断る。
// 保存＝提出（下書きは作らない）。差し替えは上書きで、初回提出日時は変えず、最終更新日時だけ進める。
// 締切を過ぎても保存できる（ソフトデッドライン）。年度アーカイブ後は拒む。遅延は行から導く（isLate）。
// 保存できるのは自チームの生徒だけ。先生は保存しない（先生の代理提出は正典に無い）。読み取り（編集フォーム用）も自チームの生徒だけ。
// 認可の一次防衛線はここに置く（画面や Server Action が先に弾いても、ここでも必ず確かめる）。

// $transaction があれば、保存の書き込みをその中にまとめる。このリポジトリの Prisma では、素の PrismaClient だけでなく、トランザクションの中のクライアント（テスト、呼び出し側のまとまり）にも
// $transaction があり、中の失敗は、外のトランザクションを止めずに、その分だけ取り消される。
type Db = Pick<PrismaClient, "eventOccasion" | "materialSlot" | "summary" | "summaryImage" | "team" | "teamMember"> & Partial<Pick<PrismaClient, "$transaction">>;

// 自由な欄（チームが見出しを付ける欄）の件数の上限。H-37 の先行方針。DB の制約にはせず、ここ 1 か所で守る。
export const MAX_EXTRA_SECTIONS = 2;

export type ExtraSection = { heading: string; body: string };

// 紙面（A4）の上の位置と大きさ。左上を原点とする pt。
export type ImagePlacement = { x: number; y: number; width: number; height: number };

// 新しい画像は data（元のバイト列。JPEG・PNG）、保存済みの画像は keep（いまの display_order）で指す。どちらか片方だけ。
export type SummaryImageInput = ImagePlacement & ({ data: Uint8Array; keep?: undefined } | { keep: number; data?: undefined });

export type SummaryInput = {
  introduction?: string | null;
  workOverview?: string | null;
  techStack?: string | null;
  closing?: string | null;
  extraSections?: ExtraSection[];
  // 画像の並びの順。未指定は「変えない」、配列は「その配列で入れ替える」。
  images?: SummaryImageInput[];
};

type ParsedSummary = {
  introduction: string | null;
  workOverview: string | null;
  techStack: string | null;
  closing: string | null;
  extraSections: ExtraSection[];
};

// 本文の 1 欄（見出しを含む）の文字数の上限。**1 ページに収めるための値ではなく、サーバーを守るための値**（極端に長い本文は、プレビューと概要集の PDF の組み立てを重くする）。
// 普通の使い方では届かない大きさにする（紙面 1 ページに入る本文は、1 欄あたり数百字）。H-37 の「字数の上限は実装しない」とは別の話。保存とプレビューは parseInput を通るので、ここ 1 か所で守る。
export const MAX_SUMMARY_TEXT_LENGTH = 10_000;

// NUL 文字（\0）は PostgreSQL が拒み、SubmissionError ではない例外（P2039）になるので、入力の誤りにする。
function text(value: unknown): string {
  if (typeof value !== "string" || value.includes("\0")) throw new SubmissionError("invalid_input");
  if (value.length > MAX_SUMMARY_TEXT_LENGTH) throw new SubmissionError("text_too_long");
  return value.trim();
}

// 未指定・null・空白だけは「未入力」（null）として保存する。
function optionalText(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  const trimmed = text(value);
  return trimmed === "" ? null : trimmed;
}

function parseExtraSections(value: unknown): ExtraSection[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > MAX_EXTRA_SECTIONS) throw new SubmissionError("invalid_input");
  return value.map((item) => {
    if (typeof item !== "object" || item === null || Array.isArray(item)) throw new SubmissionError("invalid_input");
    const heading = text((item as Record<string, unknown>).heading);
    if (heading === "") throw new SubmissionError("invalid_input");
    return { heading, body: text((item as Record<string, unknown>).body) };
  });
}

type ParsedImage = ImagePlacement & ({ data: Uint8Array } | { keep: number });

function placementValue(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) throw new SubmissionError("invalid_image");
  return value;
}

// 画像の形・枚数・位置と大きさだけを、中身を読む前に確かめる（取り込みは認可のあとに行う）。形が合わないものは、本文の形の誤りと分けて invalid_image にする。
// keep が保存済みの画像を指しているかは、書き込みの直前に確かめる（概要の行が要るため）。
function parseImages(value: unknown): ParsedImage[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length > MAX_SUMMARY_IMAGES) throw new SubmissionError("invalid_image");
  const parsed = value.map((item): ParsedImage => {
    if (typeof item !== "object" || item === null || Array.isArray(item)) throw new SubmissionError("invalid_image");
    const raw = item as Record<string, unknown>;
    const placement = { x: placementValue(raw.x), y: placementValue(raw.y), width: placementValue(raw.width), height: placementValue(raw.height) };
    if (placement.width <= 0 || placement.height <= 0) throw new SubmissionError("invalid_image");
    if (raw.data !== undefined && raw.keep === undefined && raw.data instanceof Uint8Array) return { ...placement, data: raw.data };
    if (raw.keep !== undefined && raw.data === undefined && isId(raw.keep)) return { ...placement, keep: raw.keep };
    throw new SubmissionError("invalid_image");
  });
  const kept = parsed.flatMap((image) => ("keep" in image ? [image.keep] : []));
  if (new Set(kept).size !== kept.length) throw new SubmissionError("invalid_image");
  return parsed;
}

function parseInput(input: unknown): ParsedSummary {
  if (typeof input !== "object" || input === null || Array.isArray(input)) throw new SubmissionError("invalid_input");
  const raw = input as Record<string, unknown>;
  const parsed: ParsedSummary = {
    introduction: optionalText(raw.introduction),
    workOverview: optionalText(raw.workOverview),
    techStack: optionalText(raw.techStack),
    closing: optionalText(raw.closing),
    extraSections: parseExtraSections(raw.extraSections),
  };
  const empty = parsed.introduction === null && parsed.workOverview === null && parsed.techStack === null && parsed.closing === null && parsed.extraSections.length === 0;
  // 全欄が空は、形の誤り（invalid_input）と分ける。画面が「入力が空です」と「送った値が壊れています」を区別して、文言を対応づけられるように。
  if (empty) throw new SubmissionError("empty_summary");
  return parsed;
}

// DB の JSON から、{ heading, body } の並びだけを取り出す。形の合わない要素は読み飛ばす（保存は parseExtraSections を通るので、通常は起きない）。
export function toExtraSections(value: Prisma.JsonValue): ExtraSection[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (typeof item !== "object" || item === null || Array.isArray(item)) return [];
    const { heading, body } = item as Record<string, unknown>;
    return typeof heading === "string" && typeof body === "string" ? [{ heading, body }] : [];
  });
}

const selectColumns = {
  introduction: true,
  workOverview: true,
  techStack: true,
  closing: true,
  extraSections: true,
  firstSubmittedAt: true,
  lastSubmittedAt: true,
} as const;

function hasCode(e: unknown, code: string): boolean {
  return e instanceof Prisma.PrismaClientKnownRequestError && e.code === code;
}

// チームと発表会の年度が合う組み合わせか。無い、または年度が違う組み合わせは、無いのと同じ結果（occasion_not_found）にする。
async function loadTeamAndOccasion(db: Db, teamId: number, occasionId: number) {
  const team = await db.team.findUnique({ where: { id: teamId }, select: { class: { select: { fiscalYearId: true } } } });
  const occasion = await db.eventOccasion.findUnique({ where: { id: occasionId }, select: { fiscalYearId: true, isPublished: true, fiscalYear: { select: { isArchived: true } } } });
  if (!team || !occasion || occasion.fiscalYearId !== team.class.fiscalYearId) throw new SubmissionError("occasion_not_found");
  return { isArchived: occasion.fiscalYear.isArchived, isPublished: occasion.isPublished };
}

// 概要の保存（初回と差し替え）。差し替えでは、4 つの欄と自由な欄をまとめて上書きする（フォームは全欄を送る）。
export async function saveSummary(db: Db, actor: Actor, teamId: number, occasionId: number, input: SummaryInput, now: Date = new Date()) {
  if (actor.role !== "student") throw new SubmissionError("forbidden");
  if (!isId(teamId) || !isId(occasionId)) throw new SubmissionError("invalid_input");
  const data = parseInput(input);
  const images = parseImages((input as Record<string, unknown>).images);
  // 自チームか否かを先に確かめる。他チームの生徒に、発表会やチームの有無を漏らさない。
  if (!(await isMemberOf(db, actor, teamId))) throw new SubmissionError("forbidden");

  const { isArchived } = await loadTeamAndOccasion(db, teamId, occasionId);
  if (isArchived) throw new SubmissionError("year_archived");
  // 締切は概要枠から取る。概要枠の無い発表会には保存しない（SC-10 は概要枠の入力）。
  const slot = await db.materialSlot.findFirst({ where: { eventOccasionId: occasionId, slotType: SUMMARY_SLOT_TYPE }, select: { deadline: true } });
  if (!slot) throw new SubmissionError("slot_not_found");

  // 画像の取り込み（CPU を使う）は、認可と年度の確認のあと、DB へ書く前に行う。1 枚でも取り込めなければ、本文も保存しない。保存済みの画像（keep）は取り込み直さない。
  const normalized = images && (await Promise.all(images.map(async (image) => ("data" in image ? { ...image, data: await normalizeSummaryImage(image.data) } : image))));

  const columns = { ...data, extraSections: data.extraSections as unknown as Prisma.InputJsonValue };
  // 概要の行と画像の入れ替えは、1 つのトランザクションで行う（片方だけ残る状態を作らない）。画像だけを変えた保存でも、最終更新日時は進む（upsert の update）。
  const write = async (tx: Db) => {
    // 同時に初回の保存が走っても、一意制約（チーム × 発表会）の上で 1 行に収まる。
    const { id: summaryId, ...saved } = await tx.summary.upsert({
      where: { teamId_eventOccasionId: { teamId, eventOccasionId: occasionId } },
      create: { teamId, eventOccasionId: occasionId, ...columns, firstSubmittedAt: now, lastSubmittedAt: now },
      update: { ...columns, lastSubmittedAt: now },
      select: { id: true, ...selectColumns },
    });
    // keep が指す保存済みの画像の本体は、概要の行を書いたあとに読む。先に読むと、同じチームの別の保存が消した画像を、行のロックを待ったあとで書き戻しうる。
    // 指す先が無ければ断る（トランザクションごと取り消すので、本文も残らない）。
    const current = normalized?.some((image) => "keep" in image)
      ? await tx.summaryImage.findMany({ where: { summary: { teamId, eventOccasionId: occasionId } }, select: { displayOrder: true, imageData: true } })
      : [];
    const rows = normalized?.map((image, index) => {
      const { x, y, width, height } = image;
      const imageData = "data" in image ? new Uint8Array(image.data) : current.find((row) => row.displayOrder === image.keep)?.imageData;
      if (!imageData) throw new SubmissionError("invalid_image");
      return { displayOrder: index + 1, imageData, x, y, width, height };
    });
    if (rows) {
      // 並びの入れ替えは、行を更新せず、消して入れ直す（06 summary_images の注。UNIQUE は DEFERRABLE にしない）。位置と大きさだけを変えた保存も同じ。
      await tx.summaryImage.deleteMany({ where: { summaryId } });
      if (rows.length > 0) await tx.summaryImage.createMany({ data: rows.map((row) => ({ summaryId, ...row })) });
    }
    // 保存のあとの画像の並びの番号・位置・大きさも返す。画面が次の保存で keep に指す番号を、画像の本体を取り直さずに知れるように。
    const placed = await tx.summaryImage.findMany({ where: { summaryId }, orderBy: { displayOrder: "asc" }, select: { displayOrder: true, x: true, y: true, width: true, height: true } });
    return { ...saved, images: placed };
  };
  try {
    const row = db.$transaction ? await db.$transaction((tx) => write(tx as unknown as Db)) : await write(db);
    return { ...row, extraSections: toExtraSections(row.extraSections), isLate: isLate(row.firstSubmittedAt, slot.deadline) };
  } catch (e) {
    if (hasCode(e, "P2003")) throw new SubmissionError("occasion_not_found");
    throw e;
  }
}

// SC-10 の編集フォームの現在の値。自チームの生徒だけに返す。未提出なら null。アーカイブ済みの年度でも読める（編集はできない）。
export async function getOwnSummary(db: Db, actor: Actor, teamId: number, occasionId: number) {
  if (actor.role !== "student") throw new SubmissionError("forbidden");
  if (!isId(teamId) || !isId(occasionId)) throw new SubmissionError("invalid_input");
  if (!(await isMemberOf(db, actor, teamId))) throw new SubmissionError("forbidden");

  // アーカイブ済みの年度でも読む（H-60 ②：自チームならアーカイブ後も読める。04 SC-10 の「年度アーカイブ後は読み取り専用」のため）。
  // getPresentationDetail・getOccasion は H-60 の先行方針 ① で「無い」と同じ結果にするが、これは SC-10 の自チームの本文で、返る相手は自チームだけ。H-60 が決着したら変わるのはここ。
  await loadTeamAndOccasion(db, teamId, occasionId);
  const row = await db.summary.findUnique({ where: { teamId_eventOccasionId: { teamId, eventOccasionId: occasionId } }, select: selectColumns });
  if (!row) return null;
  const slot = await db.materialSlot.findFirst({ where: { eventOccasionId: occasionId, slotType: SUMMARY_SLOT_TYPE }, select: { deadline: true } });
  return { ...row, extraSections: toExtraSections(row.extraSections), isLate: isLate(row.firstSubmittedAt, slot?.deadline ?? null) };
}

// 概要の画像（概要集・プレビュー・編集フォームが読む）。概要の本文と同じ線引きで返す（decisions.md 2026-10-20 の H-45 の行の①・H-60 の先行方針）：
// 公開前の発表会は先生と自チームの生徒だけ（聴く生徒には forbidden）。生徒はアーカイブ済みの年度を読めない（「無い」と同じ occasion_not_found）。先生は全年度を読める。
// 概要が無い・画像が無いときは空の配列。並びの順（display_order の昇順）で返す。画像は、保存した JPEG そのまま（取り込み時に縮小済み）と、紙面の上の位置と大きさ。
export async function getSummaryImages(db: Db, actor: Actor, teamId: number, occasionId: number) {
  if (actor.role !== "teacher" && actor.role !== "student") throw new SubmissionError("forbidden");
  if (!isId(teamId) || !isId(occasionId)) throw new SubmissionError("invalid_input");

  const { isArchived, isPublished } = await loadTeamAndOccasion(db, teamId, occasionId);
  if (actor.role === "student" && isArchived) throw new SubmissionError("occasion_not_found");
  if (!isPublished && actor.role === "student" && !(await isMemberOf(db, actor, teamId))) throw new SubmissionError("forbidden");

  return db.summaryImage.findMany({
    where: { summary: { teamId, eventOccasionId: occasionId } },
    orderBy: { displayOrder: "asc" },
    select: { displayOrder: true, imageData: true, x: true, y: true, width: true, height: true },
  });
}

// 紙面の 1 チーム分（BookletTeam）の、チームの側の読み取りと組み立て。プレビューと概要集（summary-booklet.ts）の両方が使う（同じ入力から同じ紙面にするため）。
export const bookletTeamSelect = {
  name: true,
  class: { select: { name: true } },
  work: { select: { title: true } },
  // 登録の順（team_members.id の順。H-69 ②(a)）。表示名は、結びついた利用者がいればそのフルネーム、いなければメンバー行の名前（06 6-6）。
  members: { orderBy: { id: "asc" }, select: { name: true, user: { select: { name: true } } } },
} satisfies Prisma.TeamSelect;

export function toBookletTeam(
  team: Prisma.TeamGetPayload<{ select: typeof bookletTeamSelect }>,
  body: Pick<BookletTeam, "introduction" | "workOverview" | "techStack" | "closing" | "extraSections">,
  images: BookletTeam["images"],
): BookletTeam {
  return {
    className: team.class.name,
    teamName: team.name,
    memberNames: team.members.map((m) => m.user?.name ?? m.name),
    workTitle: team.work?.title ?? null,
    ...body,
    images,
  };
}

// SC-10 のプレビュー（decisions.md 2026-11-30 の概要ページの形の行 ③）：保存する前の入力から、概要集と同じ部品で組んだ、そのチームの 1 ページの PDF を返す。
// 本文は保存と同じ規則で確かめる（全欄が空は empty_summary）。画像は保存済みのもの（keep）だけを受け、新しい画像（data）は受けない（invalid_image）：
// プレビューのたびに画像を送り直して取り込み直さないため。新しい画像は、先に保存してから位置を決める（06 の主担当の仮置き。H-80 ⑤ の範囲）。
// images を省けば、保存と同じく画像を変えない：保存済みの画像を、保存してある位置と大きさのまま、並びの順に置く。空の配列は画像 0 枚。
// 自チームの生徒だけ。アーカイブ済みの年度でも組める（getOwnSummary と同じく、自チームの概要は読める）。DB には何も書かない。
export async function previewSummary(db: Db, actor: Actor, teamId: number, occasionId: number, input: SummaryInput): Promise<Buffer> {
  if (actor.role !== "student") throw new SubmissionError("forbidden");
  if (!isId(teamId) || !isId(occasionId)) throw new SubmissionError("invalid_input");
  const data = parseInput(input);
  const images = parseImages((input as Record<string, unknown>).images);
  if (images?.some((image) => "data" in image)) throw new SubmissionError("invalid_image");
  if (!(await isMemberOf(db, actor, teamId))) throw new SubmissionError("forbidden");
  await loadTeamAndOccasion(db, teamId, occasionId);

  const team = await db.team.findUniqueOrThrow({ where: { id: teamId }, select: bookletTeamSelect });
  const current =
    images?.length === 0
      ? []
      : await db.summaryImage.findMany({
          where: { summary: { teamId, eventOccasionId: occasionId } },
          orderBy: { displayOrder: "asc" },
          select: { displayOrder: true, imageData: true, x: true, y: true, width: true, height: true },
        });
  const placed = (images ?? current.map(({ displayOrder, x, y, width, height }) => ({ keep: displayOrder, x, y, width, height }))).map((image) => {
    const row = "keep" in image ? current.find((r) => r.displayOrder === image.keep) : undefined;
    if (!row) throw new SubmissionError("invalid_image");
    return { data: row.imageData, x: image.x, y: image.y, width: image.width, height: image.height };
  });
  return renderSummaryPreview(toBookletTeam(team, data, placed));
}
