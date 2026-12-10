import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { TeamError, type Actor } from "@/lib/data/teams";
import { isId } from "@/lib/ids";

// 対応: docs/requirements.md §3-8・design/04-screen.md SC-14・decisions.md 2026-12-10（メンバー行と利用者の結びつけ）。
// 結びつける道は 2 つ：①サインインのときに氏名が一致すれば自動で結ぶ ②先生がチーム詳細で利用者を選んで結ぶ（解除もできる）。
// メンバー行はメールアドレスを持たないので（decisions.md 2026-09-21）、①の手がかりは氏名だけ。

type Db = Pick<PrismaClient, "user" | "teamMember" | "fiscalYear">;

function assertTeacher(actor: Actor) {
  if (actor.role !== "teacher") throw new TeamError("forbidden");
}

const isUniqueViolation = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";

// 氏名は先生の手入力なので、姓名の間の空白（全角を含む）の有無だけは同じとみなす。
const normalizeName = (name: string) => name.replace(/\s/g, "");

// 間違った行に結ぶと他チームの提出を操作できるので、当年度の未結びつけの行で一致がちょうど 1 件のときだけ結ぶ。
export async function autoLinkMember(db: Db, userId: number) {
  const user = await db.user.findUnique({ where: { id: userId }, select: { name: true, role: true, teamMember: { select: { id: true } } } });
  if (!user || user.role !== "student" || user.teamMember) return;
  // 当年度は、未アーカイブの年度のうち year が最大のもの（H-54 の先行方針）。
  const year = await db.fiscalYear.findFirst({ where: { isArchived: false }, orderBy: { year: "desc" }, select: { id: true } });
  if (!year) return;
  const open = await db.teamMember.findMany({ where: { userId: null, team: { class: { fiscalYearId: year.id } } }, select: { id: true, name: true } });
  const matches = open.filter((m) => normalizeName(m.name) === normalizeName(user.name));
  if (matches.length !== 1) return;
  try {
    await db.teamMember.updateMany({ where: { id: matches[0].id, userId: null }, data: { userId } });
  } catch (e) {
    // 同じ人のサインインが同時に走ると、先に結んだ側と一意制約でぶつかる。結ばれているので、サインインは通す。
    if (!isUniqueViolation(e)) throw e;
  }
}

// accounts はメンバー行の id → 結ばれた利用者のアドレス。candidates は、どの行にも結ばれていない生徒。
// アドレスは個人情報なので、先生にだけ返す。
export async function getMemberLinks(db: Db, actor: Actor, teamId: number) {
  assertTeacher(actor);
  const [linked, candidates] = await Promise.all([
    db.teamMember.findMany({ where: { teamId, userId: { not: null } }, select: { id: true, user: { select: { email: true } } } }),
    db.user.findMany({ where: { role: "student", teamMember: null }, orderBy: [{ name: "asc" }, { id: "asc" }], select: { id: true, name: true, email: true } }),
  ]);
  return { accounts: Object.fromEntries(linked.map((m) => [m.id, m.user!.email])) as Record<number, string>, candidates };
}

export async function linkMember(db: Db, actor: Actor, memberId: number, userId: number) {
  assertTeacher(actor);
  if (!isId(memberId) || !isId(userId)) throw new TeamError("invalid_input");
  const user = await db.user.findUnique({ where: { id: userId }, select: { role: true } });
  if (user?.role !== "student") throw new TeamError("user_not_linkable");
  let count;
  try {
    ({ count } = await db.teamMember.updateMany({ where: { id: memberId, userId: null }, data: { userId } }));
  } catch (e) {
    if (isUniqueViolation(e)) throw new TeamError("user_already_linked");
    throw e;
  }
  if (count === 0) {
    const member = await db.teamMember.findUnique({ where: { id: memberId }, select: { id: true } });
    throw new TeamError(member ? "member_already_linked" : "member_not_found");
  }
}

export async function unlinkMember(db: Db, actor: Actor, memberId: number) {
  assertTeacher(actor);
  if (!isId(memberId)) throw new TeamError("invalid_input");
  const { count } = await db.teamMember.updateMany({ where: { id: memberId }, data: { userId: null } });
  if (count === 0) throw new TeamError("member_not_found");
}
