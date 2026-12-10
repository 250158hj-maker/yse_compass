// 架空のデータの DB（pnpm db:fake が作る）に繋いで、開発サーバー（pnpm dev）を起こす。
// 実行: pnpm dev:fake   （ポートを変えるときは PORT=3100 pnpm dev:fake）
// 開発用の DB には繋がない。.env の DATABASE_URL は書き換えず、この起動の間だけ差し替える
// （Next.js は、すでにある環境変数を .env で上書きしない）。DB を切り替えたら、必ずサインアウトしてからサインインし直す。

import { spawn } from "node:child_process";
import { databaseExists, databaseNameOf, isConnectionRefused, maskPassword, resolveFakeDatabaseUrl } from "./lib/local-db.mjs";

let url;
try {
  url = resolveFakeDatabaseUrl(process.env);
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
}

let exists;
try {
  exists = await databaseExists(url);
} catch (e) {
  console.error(isConnectionRefused(e) ? "DB に繋がらない。docker compose up -d db で起こしてから、もう一度流す" : e instanceof Error ? e.message : e);
  process.exit(1);
}
if (!exists) {
  console.error(`DB「${databaseNameOf(url)}」がまだ無い。先に pnpm db:fake で作る`);
  process.exit(1);
}

console.log(`架空のデータの DB に繋いで起動する：${maskPassword(url)}（DB 名 ${databaseNameOf(url)}）`);
console.log("DB を切り替えたので、必ずサインアウトしてからサインインし直す（ロールとユーザー ID は、サインインの時にだけ決まる）。\n");

const child = spawn("pnpm", ["run", "dev", ...process.argv.slice(2)], {
  stdio: "inherit",
  env: { ...process.env, DATABASE_URL: url },
});
for (const signal of /** @type {const} */ (["SIGINT", "SIGTERM"])) process.on(signal, () => child.kill(signal));
child.on("exit", (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
