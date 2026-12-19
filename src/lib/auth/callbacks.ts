import type { NextAuthConfig, Profile } from "next-auth";
import type { PrismaClient } from "@/generated/prisma/client";
import { linkUserByEmail } from "@/lib/data/member-email-link";

// 対応: docs/requirements.md §3-6（ロールの解決は先生ホワイトリスト方式・decisions.md 2026-09-05／2026-09-06）、
// docs/open-questions.md H-26（先生は role = 'teacher' の行で表す・users は現行の定義のまま）・H-30（JWT・Adapter なし）。
// decisions.md 2026-11-06 の H-31 の行（初回サインインで users の行を作る）・H-32 の行（email を一意キーにする）で決着済み。
// H-26・H-30 は先行方針で組んでいる。それらが決着したら変わる箇所は、ロールをトークンに載せる jwt と、行を作る findOrCreateUser。

export type UserRole = "teacher" | "student";

type Db = Pick<PrismaClient, "user" | "teamMember">;

// users.name は NOT NULL で、名前は OAuth のプロフィールからしか得られない（H-26）。email は一意キー（decisions.md 2026-11-06 の H-32 の行）。
// ロール照合の入力（email）を信頼する前提として、Google が確認済みのものだけを受け付ける（07-interface.md 7-2）。
function readProfile(profile: Profile | undefined): { email: string; name: string } | null {
  if (!profile?.email || !profile.name || profile.email_verified !== true) return null;
  return { email: profile.email, name: profile.name };
}

// 行が無ければ生徒として作る（decisions.md 2026-11-06 の H-31 の行）。先生は、運用開始時に DB へ直接投入された role = 'teacher' の行（2026-09-06 H-11）。
// 投入する email は、Google が返す表記と大文字小文字まで一致させる（違うと別の行が作られ、先生が生徒として扱われる）。
// 既存の行の name・role は上書きしない（先生の登録・解除は SC-20 の操作だけが変える）。
export async function findOrCreateUser(db: Db, profile: { email: string; name: string }) {
  const user = await db.user.upsert({
    where: { email: profile.email },
    // update が空だと Prisma は SELECT → INSERT の 2 文に展開し、同じ人の初回サインインが同時に走ると一意違反で落ちる。
    // 同じ値で更新すると INSERT … ON CONFLICT の 1 文になる（name・role は変わらない）。
    update: { email: profile.email },
    create: { email: profile.email, name: profile.name, role: "student" },
    select: { id: true, role: true },
  });
  return { id: user.id, role: user.role as UserRole };
}

export function createCallbacks(db: Db, schoolDomain: string): NonNullable<NextAuthConfig["callbacks"]> {
  return {
    async signIn({ profile }) {
      // hd はクライアント側の認可リクエストパラメータでもあり、Google から返る値を
      // そのまま信用しない。サーバー側でも必ず再検証する（07-interface.md 7-2）。
      const hd = (profile as { hd?: string } | undefined)?.hd;
      return hd === schoolDomain && readProfile(profile) !== null;
    },
    // account は初回サインインのときだけ入る。ロールはこのときに解決してトークンに載せる。
    // 解除の即時性は保証しない（ロールを変えても、次にサインインするまで古いロールが残る・H-30）。
    async jwt({ token, account, profile }) {
      if (account) {
        const p = readProfile(profile);
        if (p) {
          const user = await findOrCreateUser(db, p);
          // 名簿のメールと一致する未結びつきのメンバー行があれば結ぶ（decisions.md 2026-12-15）。先生は対象外。
          // 結びつけは補助。失敗してもサインインは通す（例：移行の前にこのコードが動き、email の列が無い）。メールは記録に出さない。
          if (user.role === "student") {
            try {
              await linkUserByEmail(db, { id: user.id, email: p.email });
            } catch (e) {
              console.error("メールでの結びつけに失敗（サインインは続ける）:", (e as { code?: string }).code ?? (e as Error).name);
            }
          }
          token.userId = user.id;
          token.role = user.role;
        }
        return token;
      }
      // ロール解決より前に発行されたトークン（userId が無い）は無効にして、サインインし直させる。
      return typeof token.userId === "number" ? token : null;
    },
    // session.user.id は Auth.js の型（AdapterUser）に合わせて文字列で持つ。users.id（整数）は使う側で Number() に直す。
    async session({ session, token }) {
      session.user.id = String(token.userId);
      session.user.role = token.role as UserRole;
      return session;
    },
  };
}
