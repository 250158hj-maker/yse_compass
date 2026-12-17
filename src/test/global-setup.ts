import { prepareTestDatabase } from "../../scripts/lib/local-db.mjs";

// テストの前に、テスト用の DB を使える状態にする（無ければ作り、移行を当てる）。規則の本体は scripts/lib/local-db.mjs。
// 接続先は、vitest.config.mts が DATABASE_URL をテスト用に差し替えたあとの値。
export default async function setup() {
  const url = process.env.DATABASE_URL;
  // DB なし（DB のテストを飛ばす）／CI（使い捨ての DB に ci.yml が移行を当てる）は、何もしない。
  if (!url || process.env.CI) return;
  await prepareTestDatabase(url);
}
