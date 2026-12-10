import "dotenv/config";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import { resolveTestDatabaseUrl } from "./scripts/lib/local-db.mjs";

// ローカルでは .env から DATABASE_URL を読む（CI は .env が無く、test ジョブが DATABASE_URL を渡す）。
// 日時の整形（Intl）は実行環境のタイムゾーンで結果が変わる。テストの出力を環境によらず固定するため日本時間にそろえる。
process.env.TZ = "Asia/Tokyo";

// DB のテストは、開発用の DB（.env の DATABASE_URL）ではなく、テスト用の DB に繋ぐ。手で入れたデータとテストが混ざらず、
// 開発用の DB の構造が古くても、毎回移行を当てた DB で走るため。規則の本体は scripts/lib/local-db.mjs の resolveTestDatabaseUrl。
// 設定ファイルの中で差し替えるのは、TZ と同じく、ワーカーが引き継ぐ環境変数だから。
const testUrl = resolveTestDatabaseUrl(process.env);
if (testUrl) process.env.DATABASE_URL = testUrl;

export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
    // テスト用の DB を用意する（無ければ作り、移行を当てる）。
    globalSetup: ["./src/test/global-setup.ts"],
  },
});
