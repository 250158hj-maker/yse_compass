import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { TeamError, type Actor } from "@/lib/data/teams";
import { isId } from "@/lib/ids";

// 対応: docs/requirements.md §3-8・design/04-screen.md SC-14・decisions.md 2026-12-10（メンバー行と利用者の結びつけ）。
// 結ぶのは、先生がチーム詳細で利用者を選ぶ操作だけ（解除もできる）。

type Db = Pick<PrismaClient, "user" | "teamMember">;

function assertTeacher(actor: Actor) {
  if (actor.role !== "teacher") throw new TeamError("forbidden");
}

const isUniqueViolation = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";

// accounts はメンバー行の id → 結ばれた利用者のアドレス。candidates は、どの行にも結ばれていない生徒。
// rosterEmails はメンバー行の id → 名簿に入れたアドレス（結びつけのため。入れていない行は含めない）。
// アドレスは個人情報なので、先生にだけ返す。
export async function getMemberLinks(db: Db, actor: Actor, teamId: number) {
  assertTeacher(actor);
  const [linked, rows, candidates] = await Promise.all([
    db.teamMember.findMany({ where: { teamId, userId: { not: null } }, select: { id: true, user: { select: { email: true } } } }),
    db.teamMember.findMany({ where: { teamId, email: { not: null } }, select: { id: true, email: true } }),
    db.user.findMany({ where: { role: "student", teamMember: null }, orderBy: [{ name: "asc" }, { id: "asc" }], select: { id: true, name: true, email: true } }),
  ]);
  return {
    accounts: Object.fromEntries(linked.map((m) => [m.id, m.user!.email])) as Record<number, string>,
    rosterEmails: Object.fromEntries(rows.map((m) => [m.id, m.email!])) as Record<number, string>,
    candidates,
  };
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

// email も空にする: 残すと、メールが一致するかぎり、次のサインインで同じ行に結び直される（decisions.md 2026-12-15）。結び直すときは、先生が選ぶ。
export async function unlinkMember(db: Db, actor: Actor, memberId: number) {
  assertTeacher(actor);
  if (!isId(memberId)) throw new TeamError("invalid_input");
  const { count } = await db.teamMember.updateMany({ where: { id: memberId }, data: { userId: null, email: null } });
  if (count === 0) throw new TeamError("member_not_found");
}
