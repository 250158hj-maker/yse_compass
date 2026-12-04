import { NextResponse } from "next/server";
import { Pool } from "pg";

// サインインしていなくても呼べるので、呼ぶたびに接続プールを作らず、1 つを使い回す。
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
// 使っていない接続が切れると（DB の再起動など）、プールは "error" を出す。受け手が無いとプロセスが落ちる。
pool.on("error", (error) => console.error("health/db: idle connection error", error));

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
