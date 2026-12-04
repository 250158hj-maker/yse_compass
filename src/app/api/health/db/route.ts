import { NextResponse } from "next/server";
import { Pool } from "pg";

// サインインしていなくても呼べるので、呼ぶたびに接続プールを作らず、1 つを使い回す。
// 疎通確認は DB が変なときに呼ぶので、接続と問い合わせの待ち時間に上限を置き、固まった DB にも失敗の応答を返す。
const TIMEOUT_MS = 3000;
const pool = new Pool({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: TIMEOUT_MS, query_timeout: TIMEOUT_MS });
// 使っていない接続が切れると（DB の再起動など）、プールは "error" を出す。受け手が無いとプロセスが落ちる。
// error をそのまま出すと、接続の内部の状態（接続先・ユーザー名など）が長く出るので、文面と符号に絞る。
pool.on("error", (error: Error & { code?: string }) => console.error("health/db: idle connection error", error.message, error.code));

export async function GET() {
  try {
    await pool.query("SELECT 1");
    return NextResponse.json({ status: "ok" });
  } catch (error) {
    // 文面には接続先などが入るので、応答には出さず、ログに残す。
    console.error("health/db: query failed", error);
    return NextResponse.json({ status: "error" }, { status: 500 });
  }
}
