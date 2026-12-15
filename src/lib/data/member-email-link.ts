import { Prisma, type PrismaClient } from "@/generated/prisma/client";

// 対応: decisions.md 2026-12-15（メールアドレスの一致で自動で結ぶ）・06-data.md team_members。
// 結ぶのは、user_id が空のメンバー行と、まだどの行にも結ばれていない生徒の利用者が、ちょうど 1 対 1 で一致したときだけ。
// 0 件・複数件・結びつき済みのときは何もしない（誤って他人の行に結ぶより、結ばずに先生の手動へ回す）。
// 認可の検査は持たない: サインイン時と、先生の操作（teams.ts）の中から呼ぶ。

type Db = Pick<PrismaClient, "user" | "teamMember">;

const isUniqueViolation = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";

// 大文字小文字は区別しない（Google が返す表記と、先生が打つ表記は揃わないことがある）。前後の空白は、保存のときに除いてある。
// mode: "insensitive" は ILIKE になり、アドレスの中の _ と % が任意の文字に一致してしまう。DB では広めに取り、小文字にそろえた完全一致でしぼる。
const sameEmail = (email: string) => ({ equals: email.trim(), mode: "insensitive" as const });
const norm = (email: string) => email.trim().toLowerCase();

async function linkIfFree(db: Db, memberId: number, userId: number): Promise<boolean> {
  try {
    const { count } = await db.teamMember.updateMany({ where: { id: memberId, userId: null }, data: { userId } });
    return count === 1;
  } catch (e) {
    // 同じ利用者を別の行に先に結ばれた（user_id は全年度で一意）。結ばないだけにする。
    if (isUniqueViolation(e)) return false;
    throw e;
  }
}

// サインインした生徒の利用者から、メールが一致する未結びつきの行を探して結ぶ。
export async function linkUserByEmail(db: Db, user: { id: number; email: string }): Promise<boolean> {
  if (await db.teamMember.findUnique({ where: { userId: user.id }, select: { id: true } })) return false;
  const rows = (await db.teamMember.findMany({ where: { userId: null, email: sameEmail(user.email) }, select: { id: true, email: true } })).filter((m) => norm(m.email!) === norm(user.email));
  return rows.length === 1 ? linkIfFree(db, rows[0].id, user.id) : false;
}

// 先生がメールを入れたメンバー行から、一致する生徒の利用者（すでにサインイン済み）を探して結ぶ。
export async function linkMemberByEmail(db: Db, memberId: number): Promise<boolean> {
  const member = await db.teamMember.findUnique({ where: { id: memberId }, select: { userId: true, email: true } });
  if (!member || member.userId !== null || !member.email) return false;
  // 同じメールの未結びつきの行がほかにもあるときは、どの行か決められないので結ばない（user 側の検査と対になる）。
  const rows = (await db.teamMember.findMany({ where: { userId: null, email: sameEmail(member.email) }, select: { email: true } })).filter((m) => norm(m.email!) === norm(member.email!));
  if (rows.length !== 1) return false;
  const users = (
    await db.user.findMany({ where: { role: "student", email: sameEmail(member.email) }, select: { id: true, email: true, teamMember: { select: { id: true } } } })
  ).filter((u) => norm(u.email) === norm(member.email!));
  if (users.length !== 1 || users[0].teamMember) return false;
  return linkIfFree(db, memberId, users[0].id);
}
