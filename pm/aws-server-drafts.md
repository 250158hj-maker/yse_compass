# AWS サーバーの下書き — 起動の自動化・バックアップ・メモリの実測

> **位置づけ**：AWS 上のサーバー（`../docs/decisions.md` 2026-11-16 の本番環境の行）へ移すとき、インフラ担当が、権限が渡る前に用意できる分（起動の自動化・バックアップ・メモリの見積り）を、下書きとして置く
> **確度**：暫定（レビュー未了・鵜呑みにしない）。**AWS の実機で試した範囲は `../docs/findings.md` F-31（2026-12-01）と F-32（2026-12-07）、F-34（2026-12-08。PR #421 で追記）。ほかの未確認は、各項の「確かめていないこと」を見る**
> **正典**：このファイル
> **更新のしかた**：上書き
> **主担当**：蒲山（インフラ担当）

---

## 1. 位置づけと範囲

- **決定ではない。** H-77 ①〜④ の方針は、Issue #157 の 2026-11-23 の水戸さんの返事にある（ここには書き写さない）。決定行は、移行で実機を確かめたあとに別の PR で出す。
- **2026-11-30 にリーダーと合意したこと**（対面。決定行は、移行のあとに出す H-77・P-6 ③④ の PR に入れる。それまでは決定ではない：`AGENTS.md` 禁則4）：①EC2 の起動と停止の担当はインフラ担当。止まったときに戻す人は、一次がインフラ担当、二次がリーダー。二次のために、リーダーにも権限（IAM）を渡す準備をするが、渡せるかは、AWS を貸してくださる先生に伺ってから　②動かすのは、決まった授業の時間（時間は公開の記録に書かない）と、12/04（通しの日）・12/18（発表会の当日）　③DNS（Cloudflare）はリーダーが触り、インフラ担当には DNS の権限を渡さない。12/18 のサブドメインは、Cloudflare のプロキシを通さない「DNS only」で、Elastic IP へ向ける。インフラ担当は、Elastic IP ができたらリーダーに伝える　④証明書は HTTP-01 で取る。80 番も開け、http は https へ転送する　⑤承認済みドメインと redirect URI は、インフラ担当の学校のアカウントで、Google Cloud Console に登録する。所有確認で弾かれたときだけ、リーダーが Search Console でインフラ担当を所有者に足し（DNS に足すレコードはリーダーに渡す）、期間が終わったら外す　⑥12/18 のホスト名は、サブドメインにしたいというリーダーの希望を受けて、インフラ担当（`../docs/design/08-architecture.md` 8-7 の主担当）が決める。ドメインはリーダーから対面で受け取る。どちらもリポジトリには書かない　⑦①〜⑥ は、上の決定行の PR に入れる。下の §5・§6 は、この合意に合わせてある
- **ここに書くもの**：①メモリの実測（開発 PC）　②起動の自動化（systemd）の下書き　③ `pg_dump` の控えを取る下書き　④ 移行のときに直すもの　⑤ 移行の当日のチェックリスト（§6）。
- **2026-12-01 の実機**（`../docs/findings.md` F-31）：HTTPS を受けているのは nginx で、Caddy は入れてあるが止めている（Caddy を止めていることは F-31 には無く、PR #381 の review thread r4748970734・r4748986268 と `../docs/open-questions.md` H-77 ⑧）。Cloudflare のプロキシ越しで、証明書は Cloudflare のオリジン証明書。**上の合意 ③（DNS only）④（HTTP-01）とは違う形で、合意を改めるかは決まっていない。** 80 番が要るかは、§5 のセキュリティグループの行を見る。
- **2026-12-03 の方針**（Issue #157 の同日のコメント。決定ではない）：AWS では Docker を使わず、PostgreSQL をサーバーに直接入れる。HTTPS は nginx のまま受け、Caddy は削除する。**§3・§4・§6 は、この形に書き直した。この形でのセットアップは、2026-12-07 に実機で行った分（DB の切り替え・unit・再起動後の自動起動・Caddy の削除）が `../docs/findings.md` F-32。§4 の控えのスクリプトは、2026-12-08 に実機に置いて流した（F-34。PR #421 で追記）。** S3 のバケットと IAM ロールは、いったん作らない（`../docs/open-questions.md` G-2 の 12/18 までの仮置き ⑤。決定ではない）。 開発環境の `docker-compose.yml` と、教室の PC の手順（`demo-server.md`）は変えない。
- **手順の元**：いまのデモ環境の立て方は `demo-server.md`。ここは、その差分だけを書く。

## 2. メモリの実測（開発 PC・2026-11-23）

水戸さんの返事の「1GB 前後は、動かしている間のメモリで、ビルドは入っていないと読んだ」への答え。

**条件**：開発 PC（WSL2・16 コア・メモリ約 16GB）、Node 24、`main` の `next build --turbopack` と `next start`、DB は Docker の PostgreSQL 16（データは少ない）。各 1〜数回の実測で、AWS の 2 コアの機械ではない。

| 測ったもの | 値 | 読み方 |
| --- | --- | --- |
| `pnpm build` の所要時間 | 約 15 秒 | 16 コアでの値。2 コア・2GB の Docker の制限では約 20〜24 秒（`../docs/findings.md` F-25） |
| `pnpm build` の最大メモリ（機械全体の「使用中」の増え方） | **約 3.3GB** | Turbopack が複数のプロセスを並べた結果。コア数が少なければ減る。2 コア・2GB の Docker の制限では約 1.65GB（F-25。cgroup の `anon` の最大で、この 3.3GB とは測り方が違う）。**EC2 での値は F-31**（機械全体の `used` の最大と、最大の 1 プロセス。この 3.3GB とは測り方が違う） |
| `pnpm build` の最大の 1 プロセス | 約 835MB | `/usr/bin/time -v` の値 |
| `pnpm start`（起動後、`/api/health/db` と `/login` を数回呼んだあと） | 約 165MB（`next-server` のメモリ。機械全体の増え方は約 170MB） | 概要集の生成は含まない |
| PostgreSQL のコンテナ | 約 42MB | データが少ない状態 |

**読み取れること**
- 動かしている間は、`next-server` 約 165MB ＋ PostgreSQL 約 42MB ＋ 概要集の生成の最大 436MB（`../docs/findings.md` F-17 の実写の画像）で、OS と HTTPS を受ける部分を足しても 2GB に収まる見込み（**見立て**）。
- **サーバー上でビルドすると、2GB では足りない可能性が高い、と見立てていた**（機械全体で 3.3GB 増えた）。2026-12-01 に EC2（t3.small）でビルドすると、スワップなしで通った（1 回・`available` の最小 363MB：`../docs/findings.md` F-31）。2 コア・2GB の Docker の制限での値は測った（F-25：通ったが、余裕は小さい）。ビルドし直して足りなければ、水戸さんの返事のとおり、4GB に上げるか、ほかの場所（手元の PC・CI）でビルドして運ぶかを選ぶ。
- 測っていない：同時のアクセス（同時 120 名は、本番の運用の前に回す：#157 の返事）。AWS 上での値は、EC2 でのビルドと起動中のメモリ、テストの中で組んだ概要集の時間（`../docs/findings.md` F-31・どれも 1 回）と、再起動から使えるまでの時間・テストの流し直し・画面を触ったあとのメモリ（F-32・どれも 1 回）のほかは測っていない。Server Action の本文の受け取りと、PNG の取り込みのメモリは、それぞれ `../docs/findings.md` F-27（Docker での代用）を見る。重なったときは F-27 でも測っていない。

## 3. 起動の自動化（systemd）の下書き

**目的**：EC2 が起動したとき、PostgreSQL・アプリ・nginx が手作業なしで立ち上がる（#157 の返事：通しの前に要る）。**2026-12-01 に AWS の実機で動かしたのは、DB が Docker の形の unit（`../docs/findings.md` F-31）。下の直置きの形は、2026-12-03 に開発 PC の `ubuntu:26.04` のコンテナで `systemd-analyze verify` が通ったところまでで、起動と再起動は、2026-12-07 に実機で確かめた（`../docs/findings.md` F-32）。**

- **PostgreSQL**：版は、開発と CI にそろえて 16。Ubuntu 26.04 の標準は 18 なので、PostgreSQL の公式の apt リポジトリ（PGDG）から入れる。パッケージで入れると systemd の unit が付く（`postgresql@16-main.service`）。
- **アプリ**：`/etc/systemd/system/yse-compass.service`（案）

```ini
[Unit]
Description=YSE Compass (next start)
Wants=network-online.target postgresql@16-main.service
After=network-online.target postgresql@16-main.service

[Service]
User=ubuntu
WorkingDirectory=/home/ubuntu/workspace/yse_compass
EnvironmentFile=/home/ubuntu/workspace/yse_compass/.env
Environment=NODE_ENV=production
# nvm の node は systemd から見えないので、実際のパス（`which node`）に置き換える。
# 3000 番は nginx からだけ使うので、127.0.0.1 で待ち受ける（-H が無いと全部の宛先で待ち受ける）。
ExecStart=/usr/bin/node node_modules/next/dist/bin/next start -H 127.0.0.1 -p 3000
Restart=on-failure
RestartSec=5

[Install]
WantedBy=multi-user.target
```

- **ユーザー名・パス**は仮（`ubuntu`）。実際の値へ直す。`.env` は、秘密を含むので、権限を `600` にする（`demo-server.md` ステップ 4-2）。
- **nginx**：Cloudflare のプロキシ越しで受け、証明書は Cloudflare のオリジン証明書（2026-12-01 の実機：§1）。設定ファイルの中身は、ドメイン名を含むので、ここには書かない。
- **有効にする**：`sudo systemctl daemon-reload` → `sudo systemctl enable --now yse-compass`。**確かめること**：EC2 を 1 回止めて起動し、手を入れずに `/api/health/db` が `{"status":"ok"}` を返すまでの時間を測る（水戸さんの返事が求める「起動から使えるまでの時間」）。

## 4. `pg_dump` の控えを取る下書き

**水戸さんの仮置き（受付の間）**：`../docs/open-questions.md` G-2 の 12/18 までの仮置き ②・⑤（決定ではない）。S3 は使わず、サーバーの中に控えを取り、止める前に別の場所へも写す。**別の場所の置き場所と消し方は決まっていないので、このスクリプトは、サーバーの中に控えを残すところまで。**

**手元で確かめたこと**（2026-12-07、開発 PC の使い捨ての `postgres:16-alpine` のコンテナ。`sudo` は、引数を外して実行する代わりのスクリプトに置き換えた）

- 正常：終了コード 0。2 回目を流しても、前の控えが残る。ディレクトリの権限は 700、控えは 600
- DB が無い・`sudo` がパスワードを求める・ダンプが読めない：終了コード 1。控えは増えず、書きかけも残らない
- `SIGTERM`：書きかけは残らない。`SIGKILL`：残る。直後の実行では残り、更新日時を 2 時間前にすると次の実行で消える
- 戻し：同じサーバーの別の DB に `pg_restore --exit-on-error` で戻り、行数が一致した（小さい表 1 つのデータ）

**AWS の実機でも流した**（2026-12-08。コマンドは下と同じで、コメントは減らして置いた）：終了コード 0、控えは 600・ディレクトリは 700。下の戻しの 1 行で別の DB に戻り、`users` と `teams` の行数が元と一致した（`../docs/findings.md` F-34（PR #421 で追記））。**確かめていないこと**：画像が入った DB の戻し、実機での失敗と中断の残り方。

```bash
#!/usr/bin/env bash
# /usr/local/bin/yse-backup.sh（案）。止める前に、DB の控えをサーバーの中に残す。
set -euo pipefail
# postgres ユーザーが入れない場所にいると sudo -u postgres が警告を出すので、/tmp に移る。
cd /tmp
DB="yse_compass"
DIR="$HOME/yse-backups"
# ダンプに氏名とメールアドレスが入るので、作るファイルとディレクトリを自分だけが読める権限にする。
umask 077
mkdir -p "$DIR"
# 前の実行が SIGKILL で止まると trap が動かず、書きかけが残る（findings.md F-25）。古いものだけを最初に消す。
find "$DIR" -maxdepth 1 -type f -name '*.partial' -mmin +60 -delete
FILE="$DIR/$DB-$(date +%Y%m%d-%H%M%S).dump"
trap 'rm -f "$FILE.partial"' EXIT

# -n：パスワードを聞かれる設定なら、待たずに失敗させる。ファイルは呼び出し元のユーザーが作る。
sudo -n -u postgres pg_dump -Fc "$DB" > "$FILE.partial"
# 中身が読めることを確かめてから、控えの名前にする。
pg_restore --list "$FILE.partial" > /dev/null
mv "$FILE.partial" "$FILE"
ls -l "$DIR"
```

- **動かし方**：サーバーを止める前に、毎回手で実行する。`sudo` を付けずに実行する（付けると、控えの置き場所が `root` のホームになる）。
- **ダンプには学校のメールアドレスと氏名が入る**（#157 の返事）。権限を変えず、置き場所が決まるまでは、サーバーの外へ写さない。
- **備えられる範囲**：控えが同じサーバーの中にある間は、ディスクの故障やサーバーの作り直しには備えられない（G-2 の仮置き ⑤）。
- **前提**：スクリプトを動かすユーザーが、パスワードなしで `sudo -u postgres` を使えること（2026-12-07 に実機で通った：F-32。サーバーを作り直したら `sudo -n -u postgres true` で確かめる）。
- **控えは消さない**：何回分残し、どう消すかは決まっていない（G-2 の仮置き ④）。ディスクの空きは `df -h` で見る。
- **戻しの練習**：置き場所が決まったあとに、手順を直して 1 回行う（G-2 の仮置き ②）。サーバーの中で別の DB に戻す形は次のとおり（`postgres` ユーザーは、600 のファイルを直接は読めないので、`<` で渡す）。画面で見る手順は、まだ作っていない。持ち主の名前は書かずに、元の DB から調べる（実機の役割の名前は、DB の名前と同じではない）。

```bash
cd /tmp && f=$(ls ~/yse-backups/*.dump | tail -1) && o=$(sudo -u postgres psql -Atc "select pg_get_userbyid(datdba) from pg_database where datname='yse_compass'") && sudo -u postgres createdb -O "$o" yse_restore && sudo -u postgres pg_restore --exit-on-error -d yse_restore < "$f" && echo "restore exit=0"
```

- 戻したあとの確かめは、件数・画像の md5・シーケンスの値で行う（`prisma migrate status` は適用の記録だけを見るので、これだけでは確かめにならない）。制約は定義の文字列では比べない（F-24）。終わったら、`yse_restore` を消す。

## 5. 移行のときに直すもの

- **`docker-compose.yml`**：AWS では使わない（2026-12-03 の方針：§1）。開発環境と教室の PC では引き続き使う（`ports` は #346 で `127.0.0.1` に限った）。
- **セキュリティグループ**：80 と 443 を開け、SSH は必要なときだけ、接続元を絞る（H-77 ②）。2026-11-30 の合意 ④ は、80 番を、証明書を HTTP-01 で取るためと、http を https へ転送するために開けるとしていた。**実機の証明書は Cloudflare のオリジン証明書（§1）なので、HTTP-01 のためには要らない。** 転送のために要るかは、Cloudflare が http の要求をサーバーの 80 番へ送る設定かしだいで、確かめていない（Cloudflare はリーダーが触る）。確かめるまで、実機は 80 番も待ち受けたままにする（F-32）。
- **`AUTH_URL`**：Docker での代用（Caddy の背後）では、`AUTH_TRUST_HOST=true` だけだと、ルートを直接呼んだときの `redirect_uri` が `https://localhost:3000/...` になり、`AUTH_URL` に公開 URL を入れると公開ホスト名になった（`../docs/findings.md` F-26）。2026-12-01 の実機（nginx の背後）でも同じ結果で、`.env` に `AUTH_URL`（公開 URL）を入れてサインインが通った（F-31）。決定としてどちらを使うかは未決（`../docs/design/08-architecture.md` 8-7-3）。
- **AWS の料金**：#157 の見積りは米国の参考値だった。**東京の単価を、2026-11-28 に AWS の公開の価格データ（アカウント不要。EC2・EBS は 2026-11-24、VPC は 2026-11-25、S3 は 2026-11-27 の公開分）で引き直した。** 消費税・データ転送・t3 の CPU クレジットの追加料金は含まない。

| 項目 | 東京の単価（USD） | 月 40 時間（仮） | 常時（730 時間） |
| --- | --- | --- | --- |
| EC2 t3.small（Linux・オンデマンド） | 0.0272／時間 | 1.09 | 19.86 |
| EC2 t3.medium（4GB に上げた場合） | 0.0544／時間 | 2.18 | 39.71 |
| 公開 IPv4（Elastic IP。使用中も、止めている間の未使用も同じ） | 0.005／時間 | 3.65 | 3.65 |
| EBS gp3（20GB と置く） | 0.096／GB・月 | 1.92 | 1.92 |
| S3 Standard（ダンプ。約 10MB を 30 個と置く。いまは作らない：§4） | 0.025／GB・月 | 0.01 未満 | 0.01 未満 |
| **合計（t3.small）** | | **約 6.7** | **約 25.4** |
| **合計（t3.medium）** | | **約 7.8** | **約 45.3** |

  - 米国の参考値（t3.small 0.0209・gp3 0.08）より、t3.small は約 3 割、gp3 は 2 割高い。公開 IPv4 は同じ。
  - **止めている間も、公開 IPv4 とディスクの約 5.6 ドル／月は掛かる**（#157 の見立てと同じ形）。
  - 月 40 時間は仮の数字（授業の時間は公開の記録に載せない）。実際の時間で掛け直すのはリーダー。
  - **t3 は既定で「unlimited」**（CPU クレジットを使い切っても性能を落とさず、超えた分を別に請求する）。ビルドで CPU を使い続けると、追加の料金が出うる（額は測っていない）。気になるなら、作るときに「standard」にする。

## 6. 移行のチェックリスト（案）

**権限が渡った日に、上から順に進めるための並び。決定ではない。** 段取りの元は、Issue #157 の 2026-11-23 の案（段取り 1〜6）と、同日の水戸さんの返事（通しの前と、受付を開ける前の線引き）。移行の担当と手順そのものは未決（`../docs/open-questions.md` P-6 ③）で、決定行は、移行で実機を確かめたあとに H-77 の PR で出す。**2026-12-01 に実機で通した分は `../docs/findings.md` F-31（下の `[ ]` には印を付けていない。実際に通した手順への直しは、6-7 の最後の項）。**

**書かないもの**：授業の時間・IP アドレス・ドメイン名・アカウントの ID・秘密の値（どれも公開の記録に載せない）。測った値のうち、載せてよいもの（時間・メモリ）は `../docs/findings.md` に記録する。

**間に合わないとき**：2026-12-11（`../docs/decisions.md` 2026-12-03 の通しの期限の行）までに AWS で (8) の経路を確かめられなければ、教室の PC の WSL をデモ環境のままにするフォールバック（`../docs/decisions.md` 2026-11-16 の 2 行目の「引き受けるもの」②。新しい決定は要らない：#157 の返事）。

### 6-0. 始める前（権限が渡る前に、そろっているかを見る）

- [ ] AWS の権限が渡っている（11/30 か 12/01。`../docs/hearing.md` §18 の 2026-11-18 の追記。どちらの日かは未定。移行の日は `../docs/decisions.md` 2026-11-16）
- [ ] ドメインを取得してある（リーダー。`../docs/decisions.md` 2026-11-20。2026-11-30 に取得：PR #371。ドメインはリーダーから対面で受け取る。12/18 のホスト名は、インフラ担当が決める〔サブドメインにしたいというリーダーの希望を受けて〕。どちらもリポジトリには書かない：§1 の合意 ⑥）。DNS（Cloudflare）はリーダーが触る（§1 の合意 ③）
- [ ] **承認済みドメインの登録を、ドメインの取得の直後に始める**（サーバーと Elastic IP には依存しない見込み）。所有確認に最大 2〜3 日かかりうるので、移行の直前に回せない（`../docs/decisions.md` 2026-11-20 の根拠④）。**登録は、インフラ担当の学校のアカウントで、Google Cloud Console のいまのクライアントのプロジェクトに行う**（§1 の合意 ⑤）。所有確認が要るか（同 2026-11-17 のサインインの行の確かめていないこと③）は、登録のときに確かめる。**弾かれたときだけ**、リーダーに Search Console でインフラ担当を所有者に足してもらう（DNS に足すレコードがあれば、リーダーに渡す。DNS はリーダー）。**期間が終わったら、所有者から外してもらう**（§1 の合意 ⑤）。redirect URI を、サーバーより先に登録できるかも、そのとき確かめる（同 ②）
- [ ] #357 の §3・§4 がマージ済み（ここから写して使う）

### 6-1. AWS の資源を作る（通しの前。見立て 1〜2h）

- [ ] EC2：t3.small（x86・2GB）・Ubuntu（版は作るときに決める）。ディスクは EBS gp3（大きさは作るときに決める）
- [ ] セキュリティグループ：80 番と 443 番を開ける。SSH は必要なときだけ、接続元を絞る（§5）。443 番は、本番の運用を始めるまで、接続元を絞らず、どこからでも受ける（`../docs/decisions.md` 2026-11-30。H-77 ⑦ の決着）。80 番の理由と、まだ確かめていないことは §5。**実行前に知っておくこと**：アプリは 127.0.0.1 で待ち受ける（§3）ので、外から届くのは 6-3 で HTTPS を受ける部分が 80・443 番を受けてから。その時点から、サインインしていない大きな本文の送信でサーバーが止まりうる（`../docs/findings.md` F-27）。手当てのうち、HTTPS を受ける部分で大きな送信の同時の数を絞ることは `../docs/decisions.md` 2026-12-08 の行で決めた。残りは決まっていない（`../docs/open-questions.md` H-77 ⑧。6-6）
- [ ] Elastic IP を取り、EC2 に付ける。**取ったら、リーダーに伝える**（A レコードはリーダーが向ける：§1 の合意 ③。IP はリポジトリに書かない）
- [ ] 止まったときに二次で戻すリーダーのために、EC2 の起動と停止の権限（IAM）を渡す準備をする（§1 の合意 ①。一次はインフラ担当）。**リーダーに権限を渡せるかは、AWS を貸してくださる先生に伺ってから**（リーダーが伺う）。範囲は、そのとき決める
- [ ] 東京の料金は、§5 で公開の価格データから引き直した（2026-11-28）。作るときに、料金計算ツールで同じ値か見る

### 6-2. アプリと DB を立てる（通しの前。見立て 2〜3h）

`demo-server.md` のステップ 3〜5 を、Windows・WSL と Docker の部分を除いて流す。**違うところだけ**を下に置く。

- [ ] PostgreSQL 16 を PGDG から入れる。`pg_lsclusters` が `16 main 5432 online`、`systemctl is-enabled postgresql` が `enabled`
- [ ] アプリ用のユーザーと DB（UTF8）を作り、`listen_addresses` が `localhost` であることを見る。`DATABASE_URL` は `localhost:5432` を指す。パスワードは `/` `+` `=` を含まない形で作る（`demo-server.md` ステップ 4-2 の 2 回目の実測）
- [ ] `pnpm exec prisma migrate deploy` → `pnpm exec prisma generate` → `pnpm exec prisma migrate status` が最新
- [ ] `.env` に、`demo-server.md` ステップ 4-2 の値に加えて `AUTH_URL`（公開 URL）を入れる見込み（§5。使うかは未決）。権限は `600`
- [ ] **DB は持ち込まず、作り直す**（#157 の段取り 2。`../docs/decisions.md` 2026-11-09 の結びつけの行が禁じるのは本番の DB への持ち込み）。`pnpm db:seed` は使わず、`../docs/open-questions.md` P-6 の「デモ環境の DB の用意の案」（先生の行を SQL で入れ、年度は SC-19 で開始する）で用意する
- [ ] **`pnpm build` のメモリと時間を測る**（F-25 の続き。2GB で落ちたら、4GB に上げるか、ほかの場所でビルドして運ぶかを選ぶ：#157 の返事の 1）。測り方は、ビルドの間に別の端末で `free -m` を見るか、`/usr/bin/time -v` の最大の 1 プロセス（§2 と同じ）。ビルドの前に `free -m` でスワップの有無を見て、一緒に記録する（実機の 2026-12-01 のビルドはスワップなし：F-31）
- [ ] `curl http://localhost:3000/api/health/db` が `{"status":"ok"}`
- **注意（チェックの項目ではない。4GB にするかの判断材料として読む）**：2GB で足りるかは、ビルドだけでなく、動かしている間の重い処理（Server Action の本文の受け取り・PNG の取り込み）でも決まる。値と条件は `../docs/findings.md` F-27（Docker での代用で、AWS の実機・HTTPS を受ける部分の背後では確かめていない）。**大きな本文を同時に送る測定はサーバーを落としうるので、当日の手順にはしない**（測るなら、データを入れる前・ほかの人に URL を渡す前に、別に計画する）。本文の上限とその手当ては、`../docs/open-questions.md` H-77 ⑧ で決める（大きさは H-77 ① のまま。`../docs/findings.md` F-27 の 2026-12-01 の追記）

### 6-3. 名前と HTTPS（通しの前。ドメインの取得が先）

**実機の構成は、nginx・Cloudflare のプロキシ・オリジン証明書**（§1 の 2026-12-01 の実機の項。2026-11-30 の合意 ③④ とは違う形で、合意を改める決定行はまだ無い）。

- [ ] 12/18 のサブドメインの A レコードが Elastic IP を向いている（DNS はリーダー：§1 の合意 ③）
- [ ] nginx が有効（`systemctl is-enabled nginx`）で、`sudo nginx -t` が通る。Caddy は削除する
- [ ] Cloudflare の SSL/TLS が「フル（厳密）」か、リーダーに確かめる（「フル」は、サーバー側の証明書が正しいかを確かめない）
- [ ] Google の承認済みドメインと、redirect URI（`https://<名前>/api/auth/callback/google`）が、いまのクライアントに登録済みか見る（6-0 で始めたもの。`../docs/decisions.md` 2026-11-17）
- [ ] `https://<名前>/api/health/db` が、手元の PC のブラウザで `{"status":"ok"}`
- [ ] 同じ URL を、**学校の PC のブラウザ**で開く（名前が引けて AWS 上のサーバーに届くかを、サインインの前に切り分ける。`../docs/decisions.md` 2026-11-20 の「引き受けるもの」③・`../docs/design/08-architecture.md` 8-7-5 の「未了」）

### 6-4. サインインと自動の立ち上げ（通しの前。見立て 1〜2h ＋ systemd の分）

- [ ] **ログイン画面のボタンから**サインインを通す（自分の PC と、学校の PC の両方。学校の PC・学校のネットワークからは、2026-12-07 に 1 回通った：F-32）。F-26 で測ったのはルートを直接呼んだ形で、ボタンの経路（Server Action）は測っていない。`redirect_uri_mismatch` が出たら、`AUTH_URL` の値と、Google に登録した URI を突き合わせる
- [ ] 先生のアカウントでサインインし、年度を SC-19 で開始できる
- [ ] **AWS 上の Ubuntu で、概要の画像の取り込み（sharp）と、画像を載せた概要集の PDF が動く**こと（Issue #121 の項目 5 の残り）。**最低ラインの外**（`../docs/decisions.md` 2026-11-06 の成功の定義の行の③は、概要の画像と概要集の生成を最低ラインに入れず、順番を最後にしている）。時間が無ければ通しのあとに回せる、は見立て
  - **画面から試すには、生徒のロールが要る**：概要の入力画面（SC-10）には、画像を選ぶ入力がある（F-33）。画像を保存できるのは、チームのメンバー行に結びついた生徒だけで（`src/lib/data/summaries.ts`）、6-2 で作り直した DB には先生の行しか無い。PDF は先生が、概要集の生成の画面（SC-11）から作る（空の状態は実機で開いた：F-32）
  - **画面なしで確かめる**（#361 のレビューの案。2026-11-28 に開発 PC で、2 ファイル 22 件が通った）：アプリのディレクトリで `pnpm exec vitest run src/lib/data/summary-image.test.ts src/lib/pdf/summary-booklet.test.ts`。どちらも DB を使わない。`demo-server.md` ステップ 5 の `pnpm install --frozen-lockfile` のあとで流す（`NODE_ENV=production` や `--prod` を付けない。`vitest` が devDependencies にあるため。取り込みのテストが読む生成済みの Prisma クライアントも、同じ `pnpm install` の `postinstall`〔`prisma generate`〕で作られる）。JPEG・PNG の取り込み（長辺 1200px の JPEG にする）と、画像を載せた概要集の PDF を組むところまで見る。読み込めるかだけなら `node -e "require('sharp')({create:{width:8,height:8,channels:3,background:'#336699'}}).jpeg().toBuffer().then(b=>console.log('ok',b.length))"`（`ok` が出れば読み込める。取り込みの規則までは見ない）
  - **通ったと言える基準**：上のテストが全部通る。ただし `summary-booklet.test.ts` の「20 チーム分の最悪ケース」は、3 秒以内という時間の判定を持つ（`../docs/decisions.md` 2026-11-06 の生成系の行）。**時間の判定だけが落ちたときは、sharp の失敗とは別に扱い**、テストが出す `20 チーム分：…ms・… ページ` を 6-7 に記録する（AWS 上の生成時間の実測になる：`../docs/findings.md` F-23 の続き）。画面で試せる日は、保存が `invalid_image` にならず、保存した画像が JPEG として読め、PDF に画像が載る（空の枠でない）こと。上げる画像は JPEG か PNG にする（HEIC は受けないので、`invalid_image` が sharp の失敗と見分けられない）
  - **版**：F-17 の「WSL2・Alpine・Debian 12 で通った」は sharp 0.34.5 での記録。アプリが直接使うのは 0.35.5（`package.json`）。記録には版を書く
- [ ] §3 の systemd を入れる（パスとユーザー名を実際の値へ。`which node` の結果を `ExecStart` に。nvm なら `/home/<ユーザー>/.nvm/versions/node/v26.x.x/bin/node` の形）。入れたら `sudo systemd-analyze verify /etc/systemd/system/yse-compass.service` で書き方を見る（2026-11-28 にコンテナで試すと、`/usr/bin/node` のままでは「not executable」で止まり、実在のパスに直すと通った）。`postgresql` と `nginx` も有効か見る
- [ ] **EC2 を 1 回止めて起動し、手を入れずに `/api/health/db` が `{"status":"ok"}` を返すまでの時間を測る**（H-77 の決定行の根拠に添える：#157 の返事）

### 6-5. 通し（遅くとも 12/11）

- 進め方は `../docs/decisions.md` 2026-11-06 の成功の定義の行と 2026-12-11 の通しの行、順番の一覧は `run-through-checklist.md`、作業は GitHub Issue #453 のとおり（ここには書かない）。起動と停止は、この段階では手で行う（#157 の返事の 4）
- 止める前に、§4 のスクリプトを流す

### 6-6. 受付を開ける前（通しのあと）

- [x] §4 のスクリプトを実機に置いて流し、控えがサーバーの中に残ることを見る（止める前に毎回流す）
- [ ] 別の場所の置き場所と消し方が決まったら、写す手順を §4 に足し、戻しの練習を 1 回する（`../docs/open-questions.md` G-2 の 12/18 までの仮置き ②。受付を開ける前にどこまで要るかは、対面で決める）
- [ ] 時刻での起動と停止を入れる（EventBridge Scheduler の案。動かす時間は §1 の合意 ②。**スケジュールは AWS の中だけに置き、リポジトリに書かない**：#157 の返事の 4）。AWS の側の権限が要るので、Cheers で組めるかは分かっていない（`../docs/open-questions.md` H-77 ④）。止める前に §4 のスクリプトが動く形にするかは、そのとき決める
- [ ] 書きかけのファイル（`~/yse-backups/*.partial`）が残っていないか見る（§4。`SIGKILL` のときだけ残る）
- [ ] **ほかのチームに受付を案内する前に、本文の上限の手当てを決めておく**（`../docs/decisions.md` 2026-11-30 は、本番の運用を始めるまで 443 番をどこからでも受けると決め、手当ては `../docs/open-questions.md` H-77 ⑧ に置いた。`../docs/findings.md` F-27：サインインしていない大きな本文の送信で、2GB の `next start` はメモリ不足で強制終了した。手当ての候補は F-27 の why。そのうち、HTTPS を受ける部分で大きな送信の同時の数を絞ることは `../docs/decisions.md` 2026-12-08 の行で決めた。残りは H-77 ⑧）。外から届く危険そのものは、受付の案内からではなく、6-3 で nginx が 443 番を受けた時点から始まる（6-1）

### 6-7. 終わったら

- [ ] 測ったもの（ビルドのメモリと時間・起動から使えるまでの時間・サインインの結果・概要の画像の取り込みと概要集の PDF の結果〔通った・通らなかったと、その理由・sharp の版〕・概要集の生成時間〔20 チーム分のテストの ms〕）を `../docs/findings.md` に記録する（docs の変更は `origin/main` から切ったブランチで：`AGENTS.md` 禁則8）
- [ ] H-77 ①〜④（と P-6 ③④）の決定行の PR を出す（承認にリーダーを含める：#157 の返事）。§1 の 2026-11-30 の合意 ①〜⑥ も、この PR に入れる
- [ ] この §6 と `demo-server.md` を、実際に通した手順に直す（または、AWS の手順書を別に起こす）

## 7. Node.js の入れ替え（Issue #459）の手順と戻し方（案）

> **位置づけ**：デモ環境（AWS）の Node.js を 24 から 26 に上げるときの手順と、戻し方。**戻し方を先に決める**ため、入れ替えの前に書く（#459 の「やること」の 1 つ目）。**この節は案で、実機では試していない。** 試したら `../docs/findings.md` に追記し、ここを直す。
> **前提**：#459 の依存のとおり、2026-12-18 の試作版発表会が終わっていること。`.nvmrc` を `26` にする PR（#475）が `main` に入っていること（入る前に実機だけ上げると、リポジトリと実機の版が食い違う）。入れ替えは、サーバーが動いている時間のうち、使われない時間に行う（時刻はここに書かない：§1 の合意 ②）。

### 7-0. 読むだけで確かめる（何も変えない）

実機の現状を、先に読む。ここで分かったことで、7-2 以降の置き換えが要る箇所が決まる。

- [ ] `node -v` と `which node`。**Node.js を何で入れたか**（nvm か、公式のバイナリか）。§3 の unit の例は nvm の実パスだが、実機がそうかは、ここで確かめる
- [ ] `systemctl cat yse-compass` の `ExecStart` と `WorkingDirectory`。unit に書いた node の実パス
- [ ] pnpm の入れ方：`command -v pnpm && pnpm -v`、`command -v corepack`。**Node.js 25 から Corepack が同梱されない**ので、26 に上げたあとに `pnpm` が使えるか。`package.json` の `packageManager` の版と、実機の版が同じか
- [ ] アプリのディレクトリで `git status --short` と `git rev-parse --short HEAD`。`origin/main` から外れた変更が無いか（戻すときの目印にもなる）
- [ ] `df -h /` と `free -m`。**ビルドは 2GB で余裕が小さい**ので、アプリを止めてから行う（`../docs/findings.md` F-31）。ディスクは、旧ビルドの退避（7-1）の分が空いているか
- [ ] `sudo -n -u postgres true`（§4 の前提）。`ls -l ~/yse-backups`
- [ ] `ldconfig -p | grep libatomic`（Node.js の公式のバイナリは `libatomic1` を使う。最小の Ubuntu 26.04 には無く、起動しなかった例が #459 にある。実機は 24 が動いているので入っている見込み）

### 7-1. 戻し先を先に作る

- [ ] §4 のスクリプトで、DB の控えを取る（`sudo` を付けずに実行する。控えができて、読めることを確かめてから次へ）
- [ ] 旧ビルドを退避する：アプリのディレクトリで `cp -a .next ~/yse-prev-next`（空きは 7-0 で確かめた分）。**あわせて、いまのコミット（7-0 で控えた値）と、unit の `ExecStart` の行を、サーバーの外の手元のメモに写す**
- [ ] **旧 Node.js（24）を残す。`nvm uninstall 24…` や、`/usr/local` の旧バイナリの削除をしない。** 戻し方の「ExecStart を旧パスへ戻す」が、これに頼る
- [ ] 戻す時間の目安を決める：入れ替えの途中で `/api/health/db` が通らず、原因が数分で分からないときは、7-4 で戻す

### 7-2. 入れ替える

1. [ ] **アプリを止める**：`sudo systemctl stop yse-compass`（ビルドのメモリのため）
2. [ ] サーバーのリポジトリを `origin/main` の先頭にする（#475 が入ったもの。更新の順は `demo-server.md` の「更新して起動し直すとき」）
3. [ ] Node.js 26 を、旧版を残したまま並べて入れる。nvm なら `nvm install 26`（`.nvmrc` が `26` なので、アプリのディレクトリでは `nvm install`）。**入れた版を控える**（2026-12-18 に手元で nvm が最新の LTS として示した版は 26.15.1。実機でも同じ版になるとは限らない）
4. [ ] pnpm を使えるようにする。Corepack が無いときは、`npm install -g pnpm@<package.json の packageManager の版>`。**Corepack の手当て全体は #459 の別の項目で決める。ここでは、実機で動いた方法を記録する**
5. [ ] `pnpm install --frozen-lockfile`（`postinstall` で `prisma generate` が走る）。続けて `pnpm exec prisma migrate status`：入れ替えだけなら、未適用は無いはず
6. [ ] `pnpm build`。**時間と、メモリの余裕（`free -m`）を控える**（F-31 の 40 秒・余裕約 360MB と並べる）。失敗したら、7-4 の A で戻す
7. [ ] unit の `ExecStart` の node のパスを、26 の実パスに直す（`which node` が、そのシェルでどの版を指すかを見てから）。`sudo systemd-analyze verify /etc/systemd/system/yse-compass.service` で書き方を見て、`sudo systemctl daemon-reload`
8. [ ] `sudo systemctl start yse-compass`

### 7-3. 確かめる

- [ ] `systemctl is-active docker yse-compass nginx`（DB を直接入れた形なら `postgresql@16-main` も）
- [ ] `curl -s http://127.0.0.1:3000/api/health/db` が `{"status":"ok"}`
- [ ] **動いているプロセスが 26 か**：`systemctl show -p MainPID --value yse-compass` の PID に対し `readlink /proc/<PID>/exe` が 26 のパスを指す（`ExecStart` を直しただけでは、旧版のまま動いていないかを見分けられない）
- [ ] `journalctl -u yse-compass` に、起動後のエラーが無い
- [ ] **サインインを通した画面**：先生のアカウントで、ログイン画面のボタンからサインインし、年度の画面とタイムテーブルが開く（完了の条件）
- [ ] 概要の画像の取り込み（sharp）と概要集の PDF：6-4 の「画面なしで確かめる」のテストを、26 で流す（`pnpm exec vitest run src/lib/data/summary-image.test.ts src/lib/pdf/summary-booklet.test.ts`）。sharp の版を記録に書く
- [ ] 外から：`curl -sI https://<名前>/api/health/db`（名前はここに書かない）
- [ ] 余裕があれば、サーバーを 1 回再起動して、手を入れずに立ち上がるか（unit の変更が再起動のあとも効くか）

### 7-4. 戻し方

**判断の目印**：7-3 の確認のどれかが通らず、原因が数分で分からない。通常の使い方で、起動後にエラーが続く。

- **A．入れ替えの途中で止まった（ビルドが失敗・`ExecStart` を直す前）**：unit は旧パスのままなので、`sudo systemctl start yse-compass` で旧版のまま動く。ただし、`.next` はビルドの途中で壊れている可能性があるので、`rm -rf .next && cp -a ~/yse-prev-next .next` で退避したものに戻してから起動する
- **B．26 で起動したが、動かない**：①`sudo systemctl stop yse-compass` →②unit の `ExecStart` を、7-1 で写した旧パス（24）に戻す →③`.next` を退避したものに戻す →④`sudo systemctl daemon-reload && sudo systemctl start yse-compass` →⑤7-3 の確認をやり直す
- **C．B でも動かない**（`node_modules` が 26 で入れ直されたことが効く場合）：旧 Node.js（24）のシェルで、7-1 で控えたコミットに `git checkout` し、`pnpm install --frozen-lockfile` と `pnpm build` をやり直す（アプリは止めたまま）。**B と C のどこまで要るかは、実機で試していない。N-API の部品（sharp など）は Node.js の版をまたいで動く見込みだが、確かめていない**
- **D．データが壊れた疑い**：入れ替えは DB の中身を変えないので、起きにくい。起きたら、7-1 の控えから §4 の戻しの手順で別の DB に戻して比べる。**そのまま本番の DB に上書きしない**
- 戻したら、`/api/health/db` と、サインインを通した画面を、7-3 のとおり確かめる。戻した理由と、止まった場所（どの手順か）を、`../docs/findings.md` に記録する

### 7-5. 終わったら

- [ ] 控え：入れた Node.js の版・pnpm の入れ方と版・ビルドの時間とメモリの余裕・止まっていた時間（長さだけ。時刻は書かない）・戻したか否か
- [ ] 結果を `../docs/findings.md` に記録する（docs の変更は `origin/main` から切ったブランチで：`AGENTS.md` 禁則8）。実機の弱点にあたる内容は、直すまで書かない（#157 の約束。2026-12-07 の前例）
- [ ] 7-1 で退避した `~/yse-prev-next` と、旧 Node.js（24）を、いつ消すかを決める。**数日は残す**（消すのは、Node.js 26 で通常の使い方を一通り確かめたあと）
- [ ] #459 のチェックを付ける（デモ環境の入れ替え）。3 人の PC の切り替えと、Corepack の手当て・文書の修正は、別の項目

## 関連

- `demo-server.md`（いまのデモ環境の手順）
- `../docs/open-questions.md` H-77・P-6・G-2
- `../docs/findings.md` F-12（バックアップ）・F-17・F-23（生成のメモリと時間）
