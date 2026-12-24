# 06. データ設計

> **位置づけ**：語彙をどうテーブルへ落とすか — ER・テーブル定義・コード定義を答える
> **確度**：**暫定（レビュー未了）。ただし、下の「確定の範囲」に挙げた部分だけ確定**
> **正典**：このファイル（テーブル定義の正典。**語彙の正典は `../glossary.md`**）
> **更新のしかた**：上書き
> **主担当**：蒲山

> [!note] 確定の範囲（2026-10-19・10-20・10-27 のレビュー対象）
> **確定するのは次の部分だけ**（`../../AGENTS.md` 禁則7 の「確定の範囲」）。範囲の外は暫定のままで、決定の根拠として引用しない（禁則6）。
> - **対象**：6-3 の全 14 テーブルの列定義（列名・型・NULL・既定値・制約・対応する語彙・根拠、表の下の注。ただし注のうち、共通②で外れる文を除く）と、6-1・6-2 の ER 図。10/19 に基盤・背骨の 10 テーブル（`fiscal_years`・`classes`・`teams`・`team_members`・`works`・`users`・`event_occasions`・`material_slots`・`submissions`・`summaries`）、10/20 に後段の 4 テーブル（`presentations`・`comments`・`presentation_likes`・`comment_likes`）と ER 図。**2026-10-27 に、日時の 6 列の型 `timestamptz`（`material_slots.deadline`・`submissions` と `summaries` の `first_submitted_at`・`last_submitted_at`・`comments.created_at`）と、`comments.created_at` の既定値 `now()`、6-2 の ER 図の該当する属性を加えた**（H-39 の決着：`../decisions.md` 2026-10-20。範囲の拡大：同 2026-10-27）。精度（Prisma の `Timestamptz(3)`）は 6-7 の範囲なので含めない
> - **対象の中でも、確定に含めない列・記述**（未決に依存するため、または決着したが範囲にまだ入れていないため。ER 図は、下の列に当たる属性と、その列が表す関連のカーディナリティ〔6-1・6-2 の `SCHOOL_CLASS`–`TEAM` のクラス側＝`teams.class_id` の NOT NULL、`USER`–`TEAM_MEMBER` のメンバー行の側＝`team_members.user_id` の UNIQUE が全年度に効く形〕を、同じ列に付いた未決の注記とあわせて確定に含めない）：
>   - `users`：確定に含めるのは `id`・`role` だけ。ただし `id` の型（`serial`）は含めない（H-30 ④。Auth.js の Prisma Adapter を採ると、利用者の id を文字列で渡すため、型が変わりうる。`users.id` を参照する外部キーの列〔`team_members.user_id`・`works.consent_set_by`・`comments.user_id`・`presentation_likes.user_id`・`comment_likes.user_id`〕の型も連動するので、同じく含めない）。`email`（利用者の同一性のキー・H-32）と `name`（先生の事前登録とホワイトリストの実体・H-26）は含めない
>   - `works`：`consent_set_by` の型（H-30 ④。`users.id` の型に連動する）。NULL 可・外部キー・CHECK は含める
>   - `fiscal_years`：未アーカイブの年度を同時に 1 件に限る制約の有無（H-54 の判断①）
>   - `team_members`：**`email`**（2026-12-15 に足した列。`../decisions.md` 同日の行。**確定に含めない**。長さの上限・形式の検証・同じメールを持つ行の制約の有無は決めていない）
>   - `team_members`・`teams`：`name` の長さの上限（`varchar` の型）と、`team_members.name` の同姓同名を禁じる制約の有無（H-56）
>   - `teams`：`class_id` の NULL 可否（H-46 は ② で決着した：チーム登録は年度セットアップの後で、`class_id` は NOT NULL のまま〔`../decisions.md` 2026-11-02〕。決着したが、確定の範囲に入れるかは、06 の主担当が別に決める）
>   - `team_members`：`user_id` の UNIQUE が効く範囲（全年度に効く。年度をまたいだ引き換えの扱い・H-25 (d)(e)。本文が「本節では決めない」としている部分）。`user_id` の NULL 可・外部キーは含める（型は、上の `users` の行のとおり H-30 ④で含めない）
>   - `material_slots`：`deadline` の NULL 可否・既定値（H-27）。型 `timestamptz` は確定に含める（H-39 の決着。下の「対象」のとおり 2026-10-27 に範囲へ入れた）
>   - `submissions`：`url`（Drive 統合の範囲・未決 No.10。リンクの形が変わる）
>   - `summaries`：`tech_stack` の型（T-3 は決着〔`../decisions.md` 2026-10-22〕したが、型は決まっていない）。**L2 の概要の本文を保存する列（`introduction`・`work_overview`・`closing`・`extra_sections`）**（H-37 の先行方針〔2026-10-26〕で足した。H-37 が決着して項目が変われば、これらの列を直す）
>   - `presentations`：時刻枠（開始時刻・所要・休憩）を列として持たないこと（H-20 は決着：`../decisions.md` 2026-12-20 の発表会の日とタイムテーブルの時刻の行。確定の範囲に入れるかは、06 の主担当が別に決める）、表の下の「行の生成タイミング」の注（H-46 は ② で決着し、「クラスに属さないチームを許す」案は採らなかった〔`../decisions.md` 2026-11-02〕。「そのチームの年度に」は `team → class → fiscal_year` で引ける。注は、H-9 の「順序を強制しない」の引用を改めた）
>   - `event_days`・`event_day_breaks`：**テーブル全体**と、`presentations.day_id`（複合 FK・CHECK を含む）。6-1・6-2 の ER 図に足した `EVENT_DAY`・`EVENT_DAY_BREAK`、`PRESENTATION` の `day_id` と、それらの関連も含む。`../decisions.md` 2026-12-20 の発表会の日とタイムテーブルの時刻の行 の ⑦ に従って、実装の PR（#493）で足した。設定できる値の範囲（持ち時間・休憩の分）は、`../decisions.md` 2026-12-20 の、日ごとの設定の値の範囲の行 ① が決めた（DB の制約には置かない）。**確定していた `event_occasions.event_date` は、日へ移して消した**（6-3 の列定義と、6-1・6-2 の ER 図から外した）。確定の範囲に入れるかは、06 の主担当が別に決める
>   - `comments`：**`edited_at`・`is_deleted`**（T-2 の決定〔`../decisions.md` 2026-10-26〕に従って足した列。決定が決めない点〔編集の履歴・編集と削除の期間・先生が削除したときの記録・アーカイブ済み作品への新規コメント・削除後の本文といいねの扱い〕が残るため、確定に含めない）
>   - `summary_images`：**テーブル全体**（概要の画像。H-52 の先行方針〔`../open-questions.md`〕で足した暫定のテーブル。6-3 の列定義、6-1・6-2 の ER 図の `SUMMARY_IMAGE` と `SUMMARY`–`SUMMARY_IMAGE` の関連、6-5・6-6 の該当の行。H-53 ①④〔枚数・形式・容量・縮小〕が決着したら直す）。上の「全 14 テーブル」には含めない
> - **確定に含めないもの（共通）**：①列・テーブル・関連の集合の完全さ（確定するのは挙げた列の定義で、挙げていない列・テーブル・関連が無いことまでは保証しない。たとえば、タイムテーブルの時刻の設定〔`../decisions.md` 2026-12-20 の発表会の日とタイムテーブルの時刻の行〕を持つ列や表が ER 図に無いことは保証しない）。**ER 図は 6-3 から描いたもので、図に無い制約は 6-3 が正**（複合の UNIQUE、複合外部キーが複合であること〔`teams.leader_member_id`・`event_occasions.current_presentation_id`・`presentations.day_id`〕は図に描いていない）　②各テーブルの表の下の注のうち、範囲外の節や未決を指す文　③上流が TODO の根拠：`teams`・`team_members`・`users` の上流（`../requirements.md` §3-8・§3-6）は、できること・受け入れ基準が TODO のまま。この 3 テーブルの根拠は `../glossary.md` と `../decisions.md` に限られ、上流が埋まったとき、確定した列が変わりうる。特に `users.role` の 2 値は、#8（先生ロールの親子二層構造）を採らないことが 2026-11-06 に決着した（`../decisions.md`）が、この決着を 06 の確定の範囲に含めるかは、06 の主担当が別に決める
> - **範囲外の節**：6-4〜6-7（索引方針の 6-5 を含む）、参照動作（コメントを参照する外部キーの動作。T-2 の決定で形は決まったが、決めない点が残る）
> - **レビューする論点**：①各列が `../glossary.md`・`../requirements.md` のどの記述に対応するか（根拠の欄）が足りているか　②外部キーの向きと UNIQUE が、語彙の関係（チーム・メンバー・リーダー、資料枠・提出、発表・コメント・いいね）と合っているか　③NULL 可否が運用（先生がチームを作る・年度セットアップが資料枠を生成する）と合っているか　④型・既定値・CHECK が、正典の記述（`../glossary.md`・`../requirements.md`・`../decisions.md`）と合っているか。⑤6-1・6-2 の ER 図が 6-3 と一致し、関連の名前が正典と合っているか（#124。6-1 は属性を持たず、関連の名前とカーディナリティを持つ図なので、6-2 と照らすだけでなく、関連の名前の出典も見る）　⑥未決の先行方針の見直し（#124。H-20・H-26・H-27・H-32・T-2。結論は下の欄に書く）
> - **結論**
>   - **10/19 分**（2026-10-20）：範囲の 10 テーブルについて、論点①〜④とも水戸の確認を終えた（①〜③は各スレッド、④は R-2 のスレッド）。①根拠の欄：出典が無かった列（`fiscal_years.year`・`teams.class_id`・`material_slots.event_occasion_id`・`submissions.team_id`）と、`teams.name` の一意の範囲の根拠を足した。根拠が古い列は無かった。②外部キーの向き：10 テーブルとも語彙の関係と合う。`event_occasions` の `UNIQUE(fiscal_year_id, kind)` を張らない理由と、アプリ層で守る組み合わせは、注に書いた。③NULL 可否：`teams.class_id` は H-46 に乗るので確定から外した。ほかは運用と合う。④型・既定値・CHECK：既定値 4 件と CHECK は正典に裏づけがある。未決に依存する列は、上の「確定に含めない列・記述」のとおり含めない。**列の集合の完全さと、未決の決着は保証しない。**
>   - **10/20 分**（2026-10-20）：後段の 4 テーブル（`presentations`・`comments`・`presentation_likes`・`comment_likes`）と 6-1・6-2 の ER 図について、論点①〜⑥とも水戸の確認を終えた（①〜③・⑤・⑥は各スレッド、④は #124 の R-1 のスレッド）。鈴木は①〜③、⑤のうち後段 4 テーブルの 6-2 と 6-3 の一致、⑥を見た。①根拠の欄：`comments.body`・`created_at`、いいねの `user_id` の根拠と、いいねの対応する語彙を足した。②外部キーの向きと UNIQUE：語彙の関係と合う。いいねの 1 人 1 回は「06 の設計判断」と明記し、返信の親が同じ発表に属することはアプリ層で守る（注に書いた）。③NULL 可否：`display_order`・`parent_comment_id` が NULL 可なのは運用と合う。`comments.label` のラベルなしを許す点は「06 の設計判断」と明記した。④型・既定値・CHECK：`label` の 3 値の CHECK は `../requirements.md` §3-9 と合う。⑤6-1・6-2 の ER 図：関連は 23 本ずつで線ごとに対応し、関連の名前も正典に裏づけがある。6-2 の属性・主キー・外部キー・カーディナリティは 6-3 と一致し、型の表記をそろえた。ただし、13 行で外した 2 か所を除く。アプリ層の規則で成り立つ線は、6-3 の注が正。⑥H-20・H-26・H-27・H-32・T-2 の 5 件とも決着を待ち、確定に含めない（先行方針で実装を進めることはできる）。H-46 は、上の一覧のとおり外したまま。**列・テーブル・関連の集合の完全さと、未決の決着は保証しない。**
>   - **10/27 分**（2026-10-27）：日時の 6 列の型 `timestamptz` と、`comments.created_at` の既定値 `now()`、6-2 の ER 図の該当する属性について、論点④・⑤とも水戸の確認を終えた（④・⑤とも各スレッド）。④型・既定値：6-3 の 6 列は `timestamptz` で、`prisma/schema.prisma`（`@db.Timestamptz(3)`）・移行 `20261016020606_timestamptz_for_time_columns` と一致する。`comments.created_at` の既定値は、6-3 が `now()`、schema が `@default(now())` で、一致する。⑤ER 図：6-2 の 6 つの属性は、6-3 と一致する。範囲に含めないもの：`material_slots.deadline` の NULL 可否・既定値（H-27）、精度（`Timestamptz(3)`）、6-7 の移行の手書きの SQL

## この章が答える問い

`../glossary.md` が「この言葉は何を指すか」に答えるのに対し、この章は「**それをどう格納するか**」に答える。**別の問いなので、両方が正典として並存する。**

> **`../glossary.md` の定義を転記しない。** 各テーブルに「対応する語彙：`../glossary.md` §4 提出」と書き、定義本体は参照で済ませる（`00-conventions.md` §4-1）。

## 書くもの

| # | 成果物 | 形式 |
| --- | --- | --- |
| 6-1 | 概念 ER 図 | 図（エンティティと関連のみ。属性は載せない） |
| 6-2 | 論理 ER 図 | 図（属性・主キー・外部キー・カーディナリティ） |
| 6-3 | テーブル定義 | テーブルごとに：列名 ／ 型 ／ NULL ／ 既定値 ／ 制約 ／ **対応する語彙** ／ **根拠（決定日）** |
| 6-4 | コード定義 | 表（クラス ／ 回種別 ／ 資料枠種類 ／ ロール ／ コメントラベル ／ 公開許可状態 の列挙値と、その出典） |
| 6-5 | インデックス方針 | 検索・提出状況一覧の想定クエリに対する設計 |
| 6-6 | 導出値の一覧 | **テーブルに持たない値**（提出状態・遅延・提出率など）と、その導出式 |
| 6-7 | Prisma スキーマへの落とし込み | 6-3 から機械的に導出できない項目の一覧（Ph.2 で手書き SQL が要るもの） |

> **6-6 を必ず置く。** 「遅延は状態ではなく導出値」（`../glossary.md` §4）のような決定が、列として実装されるのを防ぐ。

## 書かないもの

| 書かないこと | 参照先 |
| --- | --- |
| 語の定義・粒度・アンカー | `../glossary.md` |
| 決定の根拠の全文 | `../decisions.md` |
| 物理設計（パーティション・チューニング） | 詳細設計の範囲 |

## 埋まる条件

**着手可能。ただし障害は依然として最も多く、かつ本設計書のクリティカルパス。**

### 先に解く必要があった正典の矛盾 — 2026-09-04 決着

**A-1（発表順の所属）・A-3（概要の粒度）は `../decisions.md` へ記録して決着済み。** 発表順は発表エンティティの整数属性、概要は発表（チーム×発表会）にひもづく年4件。**ER の形を縛る矛盾は解消し、本章は着手可能になった**（#7 等の ER 直結未決は下表に残る）。

**2026-09-04 追加決着 — ER の形が確定した箇所**（`../decisions.md` 同日）

- **クラス**：年度セットアップで生成する**運用データ**。登録主体は先生。**クラス名は分解せず文字列 1 つ**で持つ（学科・学年・組へ分解することを要求する要件が正典に無い）。命名は「学科＋学年＋組」＝ `IG21` は IG 科 2 年 1 組（H-3 決着）
- **チーム**：**先生（担任）が作成する。生徒はチームを作成できない**（#6 決着）
- **リーダー**：**チームの属性**（代表者 1 名への参照）であって**ロールではない**。ロールが DB で持つ値は「先生／生徒」の 2 値のまま。責務は公開許可の設定のみ
- **年度セットアップとチーム登録**：**別の操作**で、年度セットアップはチームを作らない。**チーム登録は年度セットアップの後**（クラスは年度セットアップで生まれ、チームはそのクラスに属するため。H-9 の 2026-09-04 の「順序を強制しない」は、2026-11-02 の【変更】で改めた：`../decisions.md`）。チーム 0 件のときの提出状況一覧は空状態（H-9 決着）

### ER 直結の未決

| 障害 | 内容 | 先行方針 |
| --- | --- | --- |
| **#7** | テンプレートの扱い | — |
| **#10** | Drive 統合の範囲（提出のリンク列の形が変わる） | Stage 1＝リンク登録 |
| **H-26**（新規・2026-09-21 起票） | 先生の事前登録をメールのみで許すか、初回サインイン後の昇格のみか（`users.name NOT NULL` との関係） | `users` は現行の定義のまま、初回サインイン後の昇格のみが成立する形で組む |
| **H-27**（新規・2026-09-21 起票） | 年度セットアップ時点で資料枠の締切が決まっているか（`material_slots.deadline` の NULL 可否） | NULL 可で組む。未設定の枠は遅延判定の対象外 |
| **H-30**（2026-09-21 起票） | セッション戦略（JWT／Prisma Adapter）。Adapter を採ると、公式の Adapter は文字列の id を `where` に渡すので、整数の `users.id` のままでは使えない。`users.id` と、それを参照する外部キーの列の型、または Auth.js の `User`／`Account`／`Session` テーブルが ER に影響する（`../open-questions.md` H-30） | Adapter なし・JWT 戦略で組む。`users.id` は整数のまま |

> **H-6 は 2026-09-29 に決着した**（`../decisions.md`）。

### 既存モック実装との差（2026-09-03 監査）

**`src/lib/types.ts` は「モック画面用の仮スキーマ」であり、この章の下書きではない。** 2026-09-03 の監査で乖離が確認され、**クラス・資料（概要以外）の提出日時・定番の資料枠の組はその後モック側が正典に寄った**（下表は現状）。ER を引くときに引きずらないこと。

| 項目 | 正典 | モック実装 |
| --- | --- | --- |
| クラス | AI21 / BD21 / GS21 / IG21 / IG22 | IG21／IG22 の 2 つだけ（正典の 5 つの部分集合。AI21・BD21・GS21 は出てこない） |
| 定番の資料枠 | `../requirements.md` §3-1「定番の資料枠」（2026-10-09 に 2 枠へ改めた） | プレゼン資料＋概要の 2 枠で、枠の組も枠名も一致 |
| 提出日時 | 初回提出日時・最終更新日時の 2 値（概要枠を含む。決着・2026-09-29） | 資料（`Material`）は `firstSubmittedAt`／`updatedAt` の 2 値で一致。概要（`SummaryEntry`）は `submittedAt` の 1 値で、提出のたびに上書きする（画面の表示は「最終提出」） |
| 概要枠の持ち方 | 概要枠だけが独立エンティティ（概要）で、他の資料枠はリンク登録の資料（H-2・`../decisions.md` 2026-09-04。粒度は A-3） | 概要枠を `Material`（「概要」）と `SummaryEntry` の 2 か所に持ち、同じ概要の日時が食い違う（`submissions.ts` の Cheers・企画） |
| 締切 | **資料枠**の属性（確定・2026-07-26） | 発表会に 1 つだけ |
| 発表順 | 発表エンティティの整数属性 | タイムテーブル行にのみ存在 |
| 正典に無い属性 | — | 発表会の3値ステータス／Template エンティティと形式区分／Team.summary／Material.driveUrl |

> **訂正**：上表はモック実装の「公開許可の『拒否』」を正典に無い属性と分類していたが、これは誤り。`../requirements.md` §3-7 受け入れ基準に「公開許可が**未設定・拒否**の作品は…表示されない」と明記されており、「拒否」は正典に実在する語である（H-22 決着・`../decisions.md` 2026-09-11）。

## 現在の状態

**初稿。** 正典から直接読めない箇所は、未決 H-20（2026-12-20 に決着）・H-26・H-27 として `../open-questions.md` に起票し、先行方針（同 §7）で組んだ。**冒頭の「確定の範囲」を除いて、確度「暫定」でレビュー未了**（`../../AGENTS.md` 禁則6）— 範囲の外は、他章から「決定」として引用しないこと。

> **2026-09-28 更新：H-29（所属はメンバー行）と `decisions.md` 2026-09-22の行（リーダーの参照先はメンバー行）を ER・テーブル定義へ反映した。** `team_members`（メンバー）テーブルを新設し、`users.team_id` は廃止、`teams.leader_user_id` は `teams.leader_member_id` へ改名して `team_members` を参照する形にした（6-2・6-3）。`09-nfr.md` が文脈判定を「06 待ち」と書いているのはこの箇所で、これで実行主体側の所属の取り方（`team_members.user_id` からの逆引き）が定まった。

**この章が開くと 03・04・05・07 が一斉に開く**（`00-conventions.md` §5-4）。逆に言えば、ここを開けない限り設計書は完成しない。

---

## 6-1. 概念 ER 図

エンティティと関連のみ。属性は載せない（`../glossary.md` の粒度定義に対応）。

```mermaid
erDiagram
    FISCAL_YEAR ||--o{ SCHOOL_CLASS : "生成する"
    FISCAL_YEAR ||--o{ EVENT_OCCASION : "4回持つ"
    SCHOOL_CLASS ||--o{ TEAM : "属する"
    TEAM ||--|| WORK : "1つ持つ"
    TEAM ||--o{ TEAM_MEMBER : "持つ（先生が割当）"
    USER |o--o| TEAM_MEMBER : "引き換える（生徒）"
    TEAM |o--o| TEAM_MEMBER : "代表する（リーダー）"
    EVENT_OCCASION ||--o{ MATERIAL_SLOT : "定義する"
    EVENT_OCCASION ||--|{ EVENT_DAY : "開催する"
    EVENT_DAY |o--o{ PRESENTATION : "発表が入る"
    TEAM ||--o{ PRESENTATION : "参加する"
    EVENT_OCCASION ||--o{ PRESENTATION : "束ねる"
    TEAM ||--o{ SUBMISSION : "提出する"
    MATERIAL_SLOT ||--o{ SUBMISSION : "対象になる"
    TEAM ||--o{ SUMMARY : "提出する"
    EVENT_OCCASION ||--o{ SUMMARY : "対象になる"
    SUMMARY ||--o{ SUMMARY_IMAGE : "含む"
    PRESENTATION ||--o{ COMMENT : "アンカーになる"
    USER ||--o{ COMMENT : "投稿する"
    COMMENT |o--o{ COMMENT : "返信する"
    PRESENTATION ||--o{ PRESENTATION_LIKE : "いいねされる"
    COMMENT ||--o{ COMMENT_LIKE : "いいねされる"
    USER ||--o{ PRESENTATION_LIKE : "いいねする"
    USER ||--o{ COMMENT_LIKE : "いいねする"
    USER |o--o{ WORK : "公開許可を設定する"
    EVENT_OCCASION |o--o| PRESENTATION : "いま発表中を指す"
```

> **「発表」は「チーム×発表会」の安定エンティティ**（`../glossary.md` §4）。コメント・いいね・発表順はここにぶら下がる。
> **「提出」と「概要」は別エンティティ**（H-2・A-3 決着）。概要枠はフォーム入力で内容そのものを保持し、他の資料枠はリンク登録として「提出」に集約する。
> **`SCHOOL_CLASS` は Mermaid の描画都合による表記**（`CLASS` が erDiagram の予約語と衝突するための改名）。**実テーブル名は `classes`**（6-3）。

---

## 6-2. 論理 ER 図

属性・主キー・外部キー・カーディナリティ。**発表（PRESENTATION）に、時刻枠の列は含めない**（時刻は、日ごとの設定と発表順から計算する：`../decisions.md` 2026-12-20 の発表会の日とタイムテーブルの時刻の行。発表会の日・日ごとの設定・発表がどの日に入るかの持ち方は、6-3 の `event_days`・`event_day_breaks`・`presentations.day_id` が持つ。開催日は `event_days.event_date` へ移した）。

```mermaid
erDiagram
    FISCAL_YEAR {
        int id PK
        int year UK
        boolean is_archived
    }
    SCHOOL_CLASS {
        int id PK
        int fiscal_year_id FK
        string name
    }
    TEAM {
        int id PK
        int class_id FK
        string name
        int leader_member_id FK "nullable"
    }
    TEAM_MEMBER {
        int id PK
        int team_id FK
        string name
        int user_id FK, UK "nullable・引き換え後に埋まる"
    }
    WORK {
        int id PK
        int team_id FK, UK
        string title "nullable"
        string publication_consent
        int consent_set_by FK "nullable"
    }
    USER {
        int id PK
        string email UK
        string name
        string role
    }
    EVENT_OCCASION {
        int id PK
        int fiscal_year_id FK
        string kind
        boolean is_published
        int current_presentation_id FK "nullable"
    }
    EVENT_DAY {
        int id PK
        int event_occasion_id FK
        date event_date "nullable"
        time start_time "nullable"
        int team_duration_min "nullable"
    }
    EVENT_DAY_BREAK {
        int id PK
        int event_day_id FK
        int after_position
        int duration_min
    }
    MATERIAL_SLOT {
        int id PK
        int event_occasion_id FK
        string slot_type
        timestamptz deadline "nullable・H-27未決"
        boolean is_required
        text template_url "nullable"
    }
    SUBMISSION {
        int id PK
        int team_id FK
        int material_slot_id FK
        text url
        timestamptz first_submitted_at
        timestamptz last_submitted_at
    }
    SUMMARY {
        int id PK
        int team_id FK
        int event_occasion_id FK
        text introduction "nullable"
        text work_overview "nullable"
        text tech_stack "nullable"
        text closing "nullable"
        jsonb extra_sections
        timestamptz first_submitted_at
        timestamptz last_submitted_at
    }
    SUMMARY_IMAGE {
        int id PK
        int summary_id FK
        int display_order
        bytea image_data
        float8 x
        float8 y
        float8 width
        float8 height
    }
    PRESENTATION {
        int id PK
        int team_id FK
        int event_occasion_id FK
        int display_order "nullable・H-5確定分のみ"
        int day_id FK "nullable"
    }
    COMMENT {
        int id PK
        int presentation_id FK
        int user_id FK
        int parent_comment_id FK "nullable"
        string label "nullable"
        text body
        timestamptz created_at
        timestamptz edited_at "nullable"
        boolean is_deleted
    }
    PRESENTATION_LIKE {
        int id PK
        int presentation_id FK
        int user_id FK
    }
    COMMENT_LIKE {
        int id PK
        int comment_id FK
        int user_id FK
    }

    FISCAL_YEAR ||--o{ SCHOOL_CLASS : has
    FISCAL_YEAR ||--o{ EVENT_OCCASION : has
    SCHOOL_CLASS ||--o{ TEAM : has
    TEAM ||--|| WORK : has
    USER |o--o{ WORK : "consent_set_by"
    TEAM ||--o{ TEAM_MEMBER : has
    USER |o--o| TEAM_MEMBER : "user_id（引き換え）"
    TEAM |o--o| TEAM_MEMBER : "leader_member_id"
    EVENT_OCCASION ||--o{ MATERIAL_SLOT : has
    EVENT_OCCASION ||--|{ EVENT_DAY : has
    EVENT_DAY ||--o{ EVENT_DAY_BREAK : has
    EVENT_DAY |o--o{ PRESENTATION : "day_id"
    EVENT_OCCASION |o--o| PRESENTATION : "current_presentation_id"
    TEAM ||--o{ PRESENTATION : has
    EVENT_OCCASION ||--o{ PRESENTATION : has
    TEAM ||--o{ SUBMISSION : has
    MATERIAL_SLOT ||--o{ SUBMISSION : has
    TEAM ||--o{ SUMMARY : has
    EVENT_OCCASION ||--o{ SUMMARY : has
    SUMMARY ||--o{ SUMMARY_IMAGE : has
    PRESENTATION ||--o{ COMMENT : has
    USER ||--o{ COMMENT : posts
    COMMENT |o--o{ COMMENT : "parent_comment_id"
    PRESENTATION ||--o{ PRESENTATION_LIKE : has
    COMMENT ||--o{ COMMENT_LIKE : has
    USER ||--o{ PRESENTATION_LIKE : posts
    USER ||--o{ COMMENT_LIKE : posts
```

---

## 6-3. テーブル定義

### `fiscal_years`（年度）

対応する語彙：`../glossary.md` §2 年度

| 列名 | 型 | NULL | 既定値 | 制約 | 根拠 |
| --- | --- | --- | --- | --- | --- |
| id | serial | NOT NULL | — | PK | — |
| year | int | NOT NULL | — | UNIQUE | 年度は西暦4桁（例：2026）。「2026年度卒業制作」のように年度で括る運営の最大単位（`../glossary.md` §2 年度）。**一意（UNIQUE）は設計判断**：同じ年度を 2 つ開始させないため。正典に一意の明記は無い |
| is_archived | boolean | NOT NULL | false | — | アーカイブは可逆（2026-07-26） |

### `classes`（クラス）

対応する語彙：`../glossary.md` §3 クラス

| 列名 | 型 | NULL | 既定値 | 制約 | 根拠 |
| --- | --- | --- | --- | --- | --- |
| id | serial | NOT NULL | — | PK | — |
| fiscal_year_id | int | NOT NULL | — | FK → fiscal_years.id | 年度セットアップで生成（2026-09-04・H-3） |
| name | varchar | NOT NULL | — | UNIQUE(fiscal_year_id, name) | **分解せず文字列1つ**で持つ（H-3 決着。現行値は AI21/BD21/GS21/IG21/IG22 → 6-4） |

### `teams`（チーム）

対応する語彙：`../glossary.md` §3 チーム／リーダー

| 列名 | 型 | NULL | 既定値 | 制約 | 根拠 |
| --- | --- | --- | --- | --- | --- |
| id | serial | NOT NULL | — | PK | — |
| class_id | int | NOT NULL | — | FK → classes.id | チームはクラスに属する（`../glossary.md` §3 チーム）。H-46 は ② で決着：チーム登録は年度セットアップの後で、クラスは年度セットアップ（とその後の SC-19）で生まれるので、NOT NULL のまま（`../decisions.md` 2026-11-02）。NULL 可否は確定に含めない（冒頭の「確定に含めない列・記述」のとおり。範囲に入れるかは別に決める） |
| name | varchar | NOT NULL | — | UNIQUE(class_id, name) | チーム名。`../requirements.md` §3-7・`../glossary.md` §6 アーカイブ「検索対象は基本メタデータ（年度・**チーム名**・作品名・資料種別）」／`../hearing.md` §1「タイムテーブル・**チーム名**・作品・メンバーをスプレッドシートで手作業管理」（現行運用に実在） **一意の範囲（クラスの中）は設計判断**：正典に範囲の根拠は無い。チーム名はクラスの運営の中で区別できれば足りる、とした。**NOT NULL は、チーム作成の時点でチーム名が決まっている前提**（`works.title` を NULL 可にした理由〔作成時点で作品名が決まっている保証が無い〕と対になる設計判断。材料は `../hearing.md` §1 の現行運用〔チーム名をスプレッドシートで管理〕のみ） |
| leader_member_id | int | NULL | — | FK → team_members.id・複合 FK（後述） | チームの属性としてのリーダー参照。ロールではない（2026-09-04 決着）。**参照先は `team_members`（メンバー行）であって `users`（利用者行）ではない**（`../decisions.md` 2026-09-22 の行で決着） |

> **生徒はチームを作成できない**（#6 決着）。作成主体は先生だが、作成者列は持たない（アプリの操作の記録を持たないと決めた：`../decisions.md` 2026-12-21）。
> **`number`（チーム番号）は置かない（決着済み）。** 当初 Drive ディレクトリ命名「番号_発表名」（`../glossary.md` §3）から正典化したが、水戸のレビュー（PR #23）でクラス略称が「番号_発表名」の**下位**にある構造だと指摘された。**Drive の現物（`../hearing.md` §9）では「番号_発表名」自体は実在するが、番号は発表会（開催回）の連番でありチームの属性ではない。チーム単位のフォルダは存在しない**（H-21 決着・`../decisions.md` 2026-09-11）
> **`leader_member_id` の複合 FK**：`teams(leader_member_id, id)` → `team_members(id, team_id)`（`team_members` 側に `UNIQUE(id, team_id)` を張る）。**リーダーは必ずそのチームに所属するメンバーでなければならない**（`../glossary.md` §3 リーダー＝チームの属性）ため、他チームのメンバーを代表者に設定できないよう DB レベルで塞ぐ（`../decisions.md` 2026-09-21・参照先は同 2026-09-22 の行で `users` から `team_members` へ訂正）。**行の投入順**：チーム作成 → メンバー行割当 → リーダー指定、の順でなければ複合 FK を満たせない

### `team_members`（メンバー）

対応する語彙：`../glossary.md` §3 メンバー／リーダー（H-29・2026-09-21 決着）

| 列名 | 型 | NULL | 既定値 | 制約 | 根拠 |
| --- | --- | --- | --- | --- | --- |
| id | serial | NOT NULL | — | PK | — |
| team_id | int | NOT NULL | — | FK → teams.id・UNIQUE(id, team_id) | チームに属する（H-29）。**`UNIQUE(id, team_id)` は `teams.leader_member_id` からの複合 FK（本節）を成立させるための制約** |
| name | varchar | NOT NULL | — | — | 先生が入力する氏名（H-29）。一度もサインインしなかった生徒を実名で残すための蓄積（`../decisions.md` 2026-09-21） |
| email | varchar | NULL | — | — | 結びつけのためのメールアドレス（`../decisions.md` 2026-12-15・先生が入力する）。`users.email` との一致で `user_id` を埋める。**表示にも認可にも使わない** |
| user_id | int | NULL | — | FK → users.id・UNIQUE | 先生の操作、またはメールアドレスの一致（`../decisions.md` 2026-12-15）で埋まる（H-29 の「本人によるサインイン時の確認」は 2026-12-10 に改めた）。1人の利用者は1つのメンバー行にしか結びつかない |

> **表示名の解決規則は1つだけ**：結びついた利用者（`user_id`）がいればそのフルネーム、いなければ本行の `name`（`../decisions.md` 2026-09-21）。
> **`user_id` が埋まる経路**（2026-12-10・2026-12-15・`../decisions.md`）：先生の操作と、`email` の一致（サインインしたとき、または先生がメールを入れて保存したとき。`user_id` が空の行がちょうど 1 つ一致したときだけ）。**先生が結びつきを解除したときは、`email` も空にする**（結び直されるのを防ぐ）。
> **独立した「生徒マスタ」テーブルは作らない**（H-29）。チームに属さない生徒（他学年の聴講者等）は `users` のみで足り、本テーブルの行を持たない。
> **行の生成タイミング**：チーム作成・メンバー割り当ての操作主体は先生（`../decisions.md` 2026-09-04・#6）。本テーブルの行は、その割り当て操作で生成する。
> **年度をまたいだ引き換えの扱いは、本節では決めない。** `team_id` は年度の列を持たず、未引き換えの行は実名の蓄積のため残り続ける（H-29 の根拠③）。一方 `user_id` の `UNIQUE` はテーブル全体（全年度）に効く。①引き換え候補（自動照合・手動選択）をその年度のチームに絞るか、②留年等で年度をまたいで別チームに入る生徒をどう扱うかは、H-25（引き換えの UI 配置）で扱う（`../open-questions.md`）。

### `works`（作品）

対応する語彙：`../glossary.md` §6 作品／公開許可

| 列名 | 型 | NULL | 既定値 | 制約 | 根拠 |
| --- | --- | --- | --- | --- | --- |
| id | serial | NOT NULL | — | PK | — |
| team_id | int | NOT NULL | — | FK → teams.id・UNIQUE | 作品はチームが1つ持つ（`../glossary.md` §3） |
| title | varchar | NULL | — | — | アーカイブ導線「年度→**作品名**」（`../requirements.md` §3-7）から正典化（2026-09-11）。**NULL 可**：チーム作成時点（先生が担任として作成・#6 決着）で作品名が決まっている保証は正典に無い。行はチーム作成と同時に生成し、名称は後から編集する |
| publication_consent | varchar | NOT NULL | 'unset' | CHECK (publication_consent IN ('unset','approved','rejected')) | 公開許可の状態（H-22 決着・2026-09-11）。既定＝`'unset'`＝非表示（2026-07-26）。`'unset'` と `'rejected'` は表示上は同じ非表示だが、先生の代理設定（`../requirements.md` §3-7）の対象を判別するために区別が要る |
| consent_set_by | int | NULL | — | FK → users.id・CHECK ((publication_consent = 'unset') = (consent_set_by IS NULL)) | 公開許可を最後に設定した人（H-22 決着・2026-09-11・**正典からの帰結ではなく設計判断**）。代理設定が正典（`../requirements.md` §3-7）にある以上「本人の設定」と「先生の代理設定」が実在し、記録しなければ後から復元できない。訂正履歴は持たない（アプリの操作の記録を持たないと 2026-12-21 に決めた：`../decisions.md`。この列自体は作品の状態の一部として持ち続ける） |

> **作品の年度は `team → class → fiscal_year` で導出できるため、独立した列を持たない**（6-6）。
> **行の生成タイミング**：チーム作成（先生の操作・#6 決着）と同時に1行生成する。`title` は空で作成でき、後から編集できる。
> **`title` はアプリ層で「公開許可の設定時点」に必須化する**（`../decisions.md` 2026-09-21）：`publication_consent` を `'approved'` に更新する操作は、`title` が NULL の作品に対して拒否する。これにより `../requirements.md` §3-7 のアーカイブ導線「年度→作品名」に無名の作品が並ぶ経路を塞ぐ。**`'rejected'` への更新では `title` を必須にしない**（拒否された作品はアーカイブに載らないため、`title` が無くても「無名の作品が一覧に並ぶ」経路には当たらない）。DB 制約（CHECK）ではなくアプリ層のバリデーションとする — 公開許可の設定操作自体がアプリ層の処理であり、二重に守る必要がない

### `users`（ユーザー）

対応する語彙：`../glossary.md` §3 ユーザーとロール

| 列名 | 型 | NULL | 既定値 | 制約 | 根拠 |
| --- | --- | --- | --- | --- | --- |
| id | serial | NOT NULL | — | PK | — |
| email | varchar | NOT NULL | — | UNIQUE | 学校 Workspace ドメインのアカウント（`../requirements.md` §5） |
| name | varchar | NOT NULL | — | — | 実名表示（2026-07-24。匿名化機能を持たない） |
| role | varchar | NOT NULL | 'student' | CHECK (role IN ('teacher','student')) | **先生／生徒の2値で足りる**（2026-09-05・H-10 先生ホワイトリスト方式）。既定は生徒（誤判定は安全側に倒す） |

> **チームへの所属は本テーブルに列を持たない。** 所属は `team_members`（メンバー）の `user_id` からの参照で表す（H-29・2026-09-21 決着）。生徒は `team_members.user_id` で高々1つのメンバー行に結びつく。チームに属さない生徒（他学年の聴講者等）は、どのメンバー行にも結びつかない。

> **ホワイトリストの実体の持ち方は未決（H-26）。** 先行方針は、`role = 'teacher'` の行がそのまま登録を表す形（別テーブルを持たない）。ただし `name` は OAuth のプロフィールからしか得られないため、**この定義のままでは先生を事前登録できず、先生は一度サインインしてから昇格される**ことになる。SC-20 から2人目以降の先生を追加する導線が成立するかは H-26 の決着待ち（1人目は H-11 で「DB へ直接投入」と決着済みで、この問題の外）。**前提**：`users` は現行の定義のまま。**決着時に変わる箇所**：`name` の NULL 可否／メールだけを持つ別テーブルの要否。**未決 ID**：H-26（`../open-questions.md` §2）。1人目の投入・「自分自身のロールを解除できない」という不変条件の実現方法は `../requirements.md` §3-6・**`10-operation.md` 10-2 で確定させる**（H-11 決着分）。

### `event_occasions`（発表会）

対応する語彙：`../glossary.md` §2 発表会

| 列名 | 型 | NULL | 既定値 | 制約 | 根拠 |
| --- | --- | --- | --- | --- | --- |
| id | serial | NOT NULL | — | PK | — |
| fiscal_year_id | int | NOT NULL | — | FK → fiscal_years.id | 年度に4回（2026-07-24） |
| kind | varchar | NOT NULL | — | CHECK（企画／設計／試作／最終の4値。6-4） | 固定4種・順序つきの列挙（2026-07-24） |
| is_published | boolean | NOT NULL | false | — | 公開は発表会単位の先生の明示操作（2026-07-26） |
| current_presentation_id | int | NULL | — | 複合 FK（後述） | 「いま発表中のチーム」の手動切替（`../requirements.md` §3-10）。**時刻の設定（`../decisions.md` 2026-12-20 の発表会の日とタイムテーブルの時刻の行）とは別の確定済み機能** |

> **回種別の並び順は列を持たず、コード定義の順序（6-4）から導出する**（6-6）。
> **`UNIQUE(fiscal_year_id, kind)` は張らない**：発表会は年度セットアップだけが作る（`../glossary.md` §2 年度。任意個数・任意種別の作成は持たない）ので、年 4 回・固定 4 種はアプリ層で守る。DB は守らないため、同じ年度に同じ種別の発表会が 2 件あっても拒否しない。必要になれば制約を足す（`schema.prisma` と移行も動く）。
> **`current_presentation_id` の複合 FK**：`presentations` に `UNIQUE(id, event_occasion_id)` を張り、`event_occasions(current_presentation_id, id)` → `presentations(id, event_occasion_id)` とする。**「いま発表中」は自分自身の発表会に属する発表しか指せない**（単純な単一列 FK では他発表会の発表を指せてしまう。`../decisions.md` 2026-09-21）。

### `event_days`（日）

対応する語彙：`../glossary.md` §2 日

> **暫定（確定の範囲の外）。** `../decisions.md` 2026-12-20 の発表会の日とタイムテーブルの時刻の行 の ⑦ に従って、実装の PR（#493）で足した。開催日は日だけが持つ（同行 ①）。

| 列名 | 型 | NULL | 既定値 | 制約 | 根拠 |
| --- | --- | --- | --- | --- | --- |
| id | serial | NOT NULL | — | PK・UNIQUE(id, event_occasion_id) | `UNIQUE(id, event_occasion_id)` は `presentations.day_id` の複合 FK を成立させるための制約 |
| event_occasion_id | int | NOT NULL | — | FK → event_occasions.id・UNIQUE(event_occasion_id, event_date) | 発表会は日を 1 つ以上持つ（同行 ①）。同じ発表会に同じ日付は置かない |
| event_date | date | NULL | — | — | 開催日（旧 `event_occasions.event_date` の移し先。「日程は個別編集できる」：`../requirements.md` §3-1）。日が 1 つなら未設定でもよい（同行 ①） |
| start_time | time(0) | NULL | — | — | 最初の発表の開始時刻（日本時間の時刻だけ。同行 ③）。未設定なら、その日の時刻は出さない（同行 ④） |
| team_duration_min | int | NULL | — | — | 1 チームの持ち時間（分。その日の全チームで同じ。同行 ③）。未設定なら、その日の時刻は出さない（同行 ④） |

> **アプリ層で守るもの**（DB の制約にしない）：日が 1 つ以上あること・最後の 1 つの日と発表が入っている日は消せないこと・日が 2 つ以上のとき、どの日にも日付を入れて同じ日付を置かないこと（`UNIQUE(event_occasion_id, event_date)` は、日付が空の日どうしを重ならないものとして扱う〔PostgreSQL の既定〕ので、日付が空の日が 2 つ以上ある形は、DB では止まらない）・早い日の発表は遅い日の発表より前の順にすること（同行 ① ②）。発表が入っている日は、`presentations` の複合 FK で消せない。
> **計算した時刻は保存しない**（同行 ④）。**設定できる値の範囲**（持ち時間・休憩の分）は、`decisions.md` 2026-12-20 の、日ごとの設定の値の範囲の行 ① が決めており、DB には範囲の制約を置かない。
> **既存のデータの移し方**：移行の中で、すべての発表会に日を 1 つずつ作り、`event_occasions.event_date` を写した（開催日が空の発表会にも、日付が空の日を作る）。発表順が設定されている発表は、その日に入れた。

### `event_day_breaks`（日の休憩）

対応する語彙：`../glossary.md` §2 日（休憩は日の設定）

> **暫定（確定の範囲の外）。** 同上。

| 列名 | 型 | NULL | 既定値 | 制約 | 根拠 |
| --- | --- | --- | --- | --- | --- |
| id | serial | NOT NULL | — | PK | — |
| event_day_id | int | NOT NULL | — | FK → event_days.id（`ON DELETE CASCADE`）・UNIQUE(event_day_id, after_position) | 休憩は日が持つ（同行 ③：その日の何番目の発表のあとに、何分。0 個以上）。日を消すときは、休憩も一緒に消す |
| after_position | int | NOT NULL | — | UNIQUE(event_day_id, after_position) の一部 | 「その日の何番目の発表のあと」。**並べたときの位置であって、発表順の数字ではない**（同行 ③：発表順の数字には、抜けがありうる） |
| duration_min | int | NOT NULL | — | — | 休憩の長さ（分） |

### `material_slots`（資料枠）

対応する語彙：`../glossary.md` §2 資料枠

| 列名 | 型 | NULL | 既定値 | 制約 | 根拠 |
| --- | --- | --- | --- | --- | --- |
| id | serial | NOT NULL | — | PK | — |
| event_occasion_id | int | NOT NULL | — | FK → event_occasions.id | 発表会が資料枠を複数持つ（`../glossary.md` §2 資料枠） |
| slot_type | varchar | NOT NULL | — | — | 定番構成はコード定義（2026-07-24）。**CHECK 制約は張らない**：6-4 の2種類は「初期投入値」であって全集合ではなく、先生は定番に無い種類の資料枠を発表会ごとに追加できる（`../decisions.md` 2026-10-09。`../hearing.md` §7-2 に実在する枠の多くが2種類に含まれていない）。CHECK を張ると `../requirements.md` §3-1「生成後、各発表会の日程・資料枠（種類・締切）は個別に編集できる」（資料枠は運用データ）と矛盾する |
| deadline | timestamptz | NULL | — | — | **ソフトデッドライン**（超過しても提出可・2026-07-26）。**NULL 可（H-27・未決）**：未設定＝締切なし・遅延判定の対象外。年度セットアップは日程未定のまま資料枠を生成する（`../requirements.md` §3-1）ため、NOT NULL・既定値なしでは生成できない |
| is_required | boolean | NOT NULL | — | — | 必須／任意の2値（2026-08-18）。試作品一式も1枠として2値で扱う（2026-09-30・H-14 決着） |
| template_url | text | NULL | — | — | テンプレート参照（任意・2026-07-24） |

> **`deadline` は H-27 の先行方針で組んでいる。** **前提**：締切が未設定の資料枠を許す。**決着時に変わる箇所**：`deadline` の NULL 可否・既定値／6-6 の遅延と差し替えの有無の導出式（NULL の扱い）。**未決 ID**：H-27。
> **提出方式（フォーム／リンク）を列として持たない**（H-2 決着）。`slot_type = '概要'` の枠だけが `summaries` テーブルに対応し、他は `submissions` テーブルに対応する — この対応はコード側の分岐であり、DB のスキーマレベルでは強制しない（アプリ層の責務）。
> **概要枠の一意性は部分インデックスで保証する**：`CREATE UNIQUE INDEX ON material_slots (event_occasion_id) WHERE slot_type = '概要'`。`UNIQUE(event_occasion_id, slot_type)` は全 `slot_type` に効いてしまい、`slot_type` を自由値にする（CHECK を張らない）判断と噛み合わない（`../requirements.md` §3-1「生成後、各発表会の日程・資料枠（種類・締切）は個別に編集できる」＝同一発表会に同じ種類の任意枠を複数置く運用まで禁止してしまう）。部分インデックスなら**概要枠だけ**が一意になり、他の `slot_type` は同一発表会に複数存在できる

### `submissions`（提出・概要枠を除く）

対応する語彙：`../glossary.md` §4 提出

| 列名 | 型 | NULL | 既定値 | 制約 | 根拠 |
| --- | --- | --- | --- | --- | --- |
| id | serial | NOT NULL | — | PK | — |
| team_id | int | NOT NULL | — | FK → teams.id・UNIQUE(team_id, material_slot_id) | 提出の粒度＝チーム×発表会×資料枠（`../glossary.md` §1 粒度の一覧・2026-07-24） |
| material_slot_id | int | NOT NULL | — | FK → material_slots.id | 同上。発表会への参照は `material_slots.event_occasion_id` 経由で辿る |
| url | text | NOT NULL | — | — | 形式検証のみ実施（2026-07-26）。アクセス可否は検証しない |
| first_submitted_at | timestamptz | NOT NULL | — | — | **2026-09-29 決着の2値方式**（初回提出日時。差し替えでも変わらない） |
| last_submitted_at | timestamptz | NOT NULL | — | — | **2026-09-29 決着の2値方式**（最終更新日時。差し替えのたびに上書き） |

> **状態列を持たない。** 「未提出／提出済み」（2値・`../glossary.md` §4）は行の有無で導出する（6-6）。**版履歴は持たない**（2026-07-24）— 上書きは `url`・`last_submitted_at` の UPDATE で表現し、別テーブルへの追記はしない。
> **年度アーカイブ後は編集不可**（2026-07-26）だが、アプリ層の制御であり列は追加しない（`fiscal_years.is_archived` を経由して判定）。
> **年度の整合は DB で守らない**：`team_id` と `material_slot_id` を別々に持つので、チームの年度（`team → class → fiscal_year`）と資料枠の年度（`material_slot → event_occasion → fiscal_year`）が違う組み合わせを DB は受け入れる。アプリ層で守る（`../decisions.md` 2026-09-21 が複合外部キーで守ると決めた 2 か所には含まれない）。
> **`event_occasion_id` の非正規化は採らない**（`../decisions.md` 2026-09-21）。①遅延判定（6-6）が `material_slots.deadline` との結合を既に要求しており、非正規化で削減できる結合が無い ②索引付き結合が p95 ≦ 1 秒の予算に影響するかは未計測（行数の見積りは正典に無い）で、影響が出たら Ph.2 の実測で見直す ③正典に無い要件を先取りしない原則（禁則1）と揃える。

### `summaries`（概要）

対応する語彙：`../glossary.md` §5 概要

| 列名 | 型 | NULL | 既定値 | 制約 | 根拠 |
| --- | --- | --- | --- | --- | --- |
| id | serial | NOT NULL | — | PK | — |
| team_id | int | NOT NULL | — | FK → teams.id・UNIQUE(team_id, event_occasion_id) | 1チーム×1発表会（年4件・A-3 決着） |
| event_occasion_id | int | NOT NULL | — | FK → event_occasions.id | 同上 |
| introduction | text | NULL | — | — | **はじめに**（課題・背景・目的）。L2 の芯の項目。H-37 の先行方針（暫定）。**確定に含めない** |
| work_overview | text | NULL | — | — | **作品概要**。L2 の芯の項目。同上 |
| tech_stack | text | NULL | — | — | **使用技術欄**。アーカイブ検索の対象（2026-07-26）。**入力は一覧選択＋その他（`../decisions.md` 2026-10-22・T-3 の決着）。型は未定で、いまは text** |
| closing | text | NULL | — | — | **終わりに**（今後の課題・意気込み）。L2 の芯の項目。H-37 の先行方針（暫定）。**確定に含めない** |
| extra_sections | jsonb | NOT NULL | `'[]'` | — | **チームが見出しを付ける自由な欄**。`[{"heading": …, "body": …}, …]` の並び（H-37 の先行方針で最大 2 件。件数はコードの 1 箇所の定数で、DB の制約にしない）。**確定に含めない** |
| first_submitted_at | timestamptz | NOT NULL | — | — | 2026-09-29 決着の2値方式を提出と同じ形で適用。**`submissions` と NULL 可否を揃えた**：行の存在＝提出済みという 6-6 の導出規則を保つため、行は初回提出時にしか作らない |
| last_submitted_at | timestamptz | NOT NULL | — | — | 同上 |

> **L2 の本文の列（`introduction`・`work_overview`・`closing`・`extra_sections`）は、H-37 の先行方針（2026-10-26）で足した暫定の列**で、確定の範囲に含めない。H-37 が決着して項目が変われば直す。足した理由は、保存先が無いと概要入力（SC-10）の保存を作れないため。H-37 の先行方針（L2）の芯の項目「開発環境（使用技術）」は、既存の `tech_stack` を使う（L2 は 2026-11-06 に決着した：`../decisions.md`。列の形は暫定のまま）。
> **列の形（芯の項目は項目ごとの列、自由な欄は `jsonb` の 1 列）の理由**：H-37 の先行方針（L2。決着：`../decisions.md` 2026-11-06）では、芯の 4 項目（はじめに・作品概要・開発環境・終わりに）をコードが固定するので、項目ごとの列にして型を DB で守る。H-37 が決着して項目が変われば、列を直す。自由な欄は件数が未決（H-37・字数の予算で詰める）で、0〜2 件のどれにもなりうるので、件数が変わっても列の追加や移行が要らない形にする。『作品の種類』の列は足さない（H-37 の先行方針）。
> **NULL 可否**：芯の 3 列は `tech_stack` と同じ NULL 可とする。入力の必須判定は、概要入力の保存（Action）に置き、DB の制約にはしない（H-37 が未決で、必須の範囲が変わりうるため）。`extra_sections` は『空の並び』と『未入力』を区別する意味が無いので、NOT NULL・既定値 `[]`。
> **字数の上限は列にも置かない**（`../decisions.md` 2026-11-30 の概要ページの形の行の ④ で、1 ページに収めるための字数の上限は置かないと決まった。1 チーム 1 ページは、はみ出しを切って守る〔同行の ②〕。作品名・見出しの上限は `../open-questions.md` H-69 ⑤）。
> **年度の整合は DB で守らない**：`team_id` と `event_occasion_id` の年度が違う組み合わせも DB は受け入れる（`submissions` の同名の注と同じ）。アプリ層で守る。
> **「概要」は資料枠（`material_slots.slot_type = '概要'`）の締切・必須／任意を参照する。** ただし `summaries` は `material_slot_id` を持たない — 概要枠は全発表会に1件ずつ存在する定番枠のため、`event_occasion_id` から一意に引ける（`material_slots` の部分インデックス `WHERE slot_type = '概要'`（6-3 `material_slots`）で整合性を保証する）。

### `summary_images`（概要の画像）

対応する語彙：`../glossary.md` §5 概要（概要に挿入する画像は概要の一部）

| 列名 | 型 | NULL | 既定値 | 制約 | 根拠 |
| --- | --- | --- | --- | --- | --- |
| id | serial | NOT NULL | — | PK | — |
| summary_id | int | NOT NULL | — | FK → summaries.id・UNIQUE(summary_id, display_order) | 画像は概要の一部（`../decisions.md` 2026-10-29 の画像の置き場所の行）。概要 1 件に 0〜2 枚は H-53 の先行方針（同日のレイアウトの数え方の行も 0 枚を含む）。H-53 ① が決着したら、枚数はここで直す。**確定に含めない** |
| display_order | int | NOT NULL | — | UNIQUE(summary_id, display_order) の一部 | 並び。1 から振る。**画像の位置と大きさは、画像ごとに保存する**（`../decisions.md` 2026-11-30 の概要ページの形の行の ①。2026-10-29 のレイアウトの数え方の行の ②〔配置は枚数から導き、保存しない〕を、画像について改めた）。列は下の `x`・`y`・`width`・`height`。重なりの順にこの列を使うかは `../open-questions.md` H-80 ①。**確定に含めない** |
| image_data | bytea | NOT NULL | — | — | 画像の実体。保存するのは、サーバーが取り込み時に向きを直し・縮小し・メタデータを除いた JPEG（`../findings.md` F-17 の sharp の処理）で、**元の画像は保存しない**。形式・縮小の値・受け付ける容量は H-53 ④ が未決なので、この列の中身の規則は **06 の主担当の仮置き（H-53 ④ は未決）**で、`../open-questions.md` §7 の H-53 の行に、形式・縮小の先行方針は無い。仮置きしているのは、受ける形式・元の画像の容量と画素数の上限・縮める長辺・JPEG の品質で、値は `src/lib/summary-image-rules.ts` の定数だけに置く（ここには写さない。値を変えるとき、直す場所を 1 か所にするため）。**確定に含めない** |
| x | double precision | NOT NULL | — | CHECK（有限の数） | 紙面（A4）の左端から画像の左端までの距離。pt。紙面の左上を原点とする（`../decisions.md` 2026-11-30 の概要ページの形の行の ①）。型・NULL・既定値・CHECK は **06 の主担当の仮置き**（同行の ① が 06 の主担当に任せた）。**確定に含めない** |
| y | double precision | NOT NULL | — | CHECK（有限の数） | 紙面の上端から画像の上端までの距離。pt。ほかは `x` と同じ。**確定に含めない** |
| width | double precision | NOT NULL | — | CHECK（有限の数で、0 より大きい） | 画像の幅。pt。ほかは `x` と同じ。**確定に含めない** |
| height | double precision | NOT NULL | — | CHECK（有限の数で、0 より大きい） | 画像の高さ。pt。ほかは `x` と同じ。**確定に含めない** |

> **このテーブルは、H-52 の先行方針（DB の列で組んでよい。列の形は 06 の主担当が決める）で足した暫定のもの**で、確定の範囲に含めない。H-53 ①（枚数と枠）・④（形式・容量・縮小）が決着して画像の持ち方が変われば、直す。足した理由は、画像の保存先が無いと概要入力（SC-10）の画像の保存を作れないため。
> **列の形（別テーブル）の理由**：①**枚数の上限を DB に焼き込まない。** H-53 の先行方針は、枚数の上限（2）をコードの 1 箇所の定数に置く。`summaries` に画像の列を 2 つ足すと「2 枚」が DB の形になり、H-53 ① で枚数が変わると移行が要る。別テーブルなら、枚数が変わっても列は変わらない。②**概要の行を読むときに、画像のバイト列を読み込まない。** 概要の提出状況や本文は、画像なしで読める。画像が要るのは、概要集・プレビューを組むときだけ。③`summaries` の列を増やさないので、行の存在＝提出済み（6-6）を含む `summaries` の規則に触れない。
> **位置と大きさの 4 列（06 の主担当の仮置き）**：①**型は `double precision`**。画面のドラッグとつまみで決まる値は小数になり、PDF の部品（react-pdf）も pt を小数で受けるため、丸めて持たない。②**NOT NULL・既定値なし**。画像は必ず紙面のどこかに置かれ、位置の無い画像という状態を作らない。足したばかりの画像の初めの位置は、画面が送る（`../open-questions.md` H-80 ③。画面の担当の仮置き）。③**CHECK は、有限の数であることと、幅・高さが正であることだけ**（H-80 ③ の既定）。紙面の外の値（負の値・紙面より大きい値）は断らない。はみ出した分は PDF で切る（`../decisions.md` 2026-11-30 の概要ページの形の行の ②）。`double precision` は `Infinity`・`NaN` を持てるので、CHECK で外す（6-7）。アプリ層（`src/lib/data/summaries.ts`）も同じ規則で、保存の前に `invalid_image` で断る。④**列を足す前からあった行**には、移行（`prisma/migrations/20261201060000_add_summary_image_placement`）で仮の値（`x = 0`・`y = 0`・`width = 100`・`height = 100`）を入れ、既定値はすぐ外した。**この値は移行のためだけのもので、初めの位置ではない**（足した時点で、画像を選ぶ入力欄はどの画面にも無く、該当する行はテストや手作業で入れたものに限られる見込み）。
> **枚数の上限は DB の制約にしない**（`display_order` に CHECK を置かない）。上限（H-53 の先行方針で 2）は、コードの 1 箇所の定数で守る。
> **並びの入れ替えは、行を更新せず、消して入れ直す前提**で、`UNIQUE(summary_id, display_order)` は `DEFERRABLE` にしない（`presentations.display_order` と違う）。行を更新して並べ替える操作が要ると分かったら見直す。
> **画像だけを変えて保存したときも、`summaries.last_submitted_at` を更新する**（アプリ層・06 の主担当の仮置き。`first_submitted_at` は変えない）。差し替えの有無は 6-6 のとおり `summaries` の 2 つの日時から導くので、画像が別テーブルでも、画像だけの差し替えが日時に反映されるようにする。画像の行の入れ替えと `summaries` の日時の更新は、同じトランザクションで行う（片方だけ残る状態を作らない）。H-53 ④ や概要入力（SC-10）の保存の規則が決着して変わるなら、ここで直す。
> **保存の規則（アプリ層・06 の主担当の仮置き。`src/lib/data/summaries.ts`）**：画像は本文の欄に数えない（画像だけの保存は、全欄が空の保存として断る：`empty_summary`。`../open-questions.md` H-37 の先行方針の「全欄が空の保存だけを断る」に画像を数えるかは、まだ決めていない）。`images` を指定しない保存は画像を変えず、配列を渡すとその配列で入れ替える（空の配列は全部消す）。配列の要素は、新しい画像なら元のバイト列（`data`）、保存済みの画像なら今の並びの番号（`keep`）と、どちらも位置と大きさを持つ。`keep` で指せば、画像の本体を送り直さずに、位置と大きさ・並びだけを変えられる（本体は DB から写す。取り込みはやり直さない）。`keep` が保存済みの画像を指していない・同じ画像を 2 回指すときは `invalid_image`。位置と大きさだけを変えた保存も、画像を変えた保存と同じく `summaries.last_submitted_at` を進める（上の注。`../open-questions.md` H-80 ⑥ の既定）。
> **参照動作は、既定のまま**（`summary_id` は NOT NULL の外部キーなので `ON DELETE RESTRICT`・`ON UPDATE CASCADE`。6-7）。概要の削除は持たない（`../decisions.md` 2026-07-26 のデータ保持の行）ので、通常の操作では働かない。
> **キャプションの列（`caption`）は、実装の PR で足して、上の表に行を書く**（`../decisions.md` 2026-12-23 の画像のキャプションの行 ⑥）。**代替テキストの列は足さない**（属性が正典に無い：禁則1）。
> **データ保持の根拠の読み直し（H-52 ③）とバックアップの扱い（H-52 ④・G-2）は、この表では決めない。** 画像を DB に置くので、DB のバックアップに画像が入る。1 枚あたりの大きさ・容量の見積りは、H-53 ④ が決まってから出す。

### `presentations`（発表）

対応する語彙：`../glossary.md` §4 発表／発表順

| 列名 | 型 | NULL | 既定値 | 制約 | 根拠 |
| --- | --- | --- | --- | --- | --- |
| id | serial | NOT NULL | — | PK・UNIQUE(id, event_occasion_id) | — |
| team_id | int | NOT NULL | — | FK → teams.id・UNIQUE(team_id, event_occasion_id) | 発表の粒度＝チーム×発表会（`../glossary.md` §4・2026-07-24） |
| event_occasion_id | int | NOT NULL | — | FK → event_occasions.id | 同上。`UNIQUE(id, event_occasion_id)` は `event_occasions.current_presentation_id` の複合 FK（6-3 `event_occasions`）を成立させるための制約 |
| display_order | int | NULL | — | UNIQUE(event_occasion_id, display_order) DEFERRABLE INITIALLY DEFERRED | 発表エンティティの整数属性（H-5 決着）。**開始時刻・所要・休憩の列は追加しない（`../decisions.md` 2026-12-20 の発表会の日とタイムテーブルの時刻の行）**。**列名は `order` から改名**：`ORDER` は PostgreSQL の予約語で、生 SQL・ビュー・手動マイグレーションで引用符が必要になり事故りやすい |
| day_id | int | NULL | — | 複合 FK → event_days(id, event_occasion_id)・CHECK（`display_order IS NULL OR day_id IS NOT NULL`） | どの日に発表するか（`../decisions.md` 2026-12-20 の発表会の日とタイムテーブルの時刻の行 ②）。**発表順を設定した発表は、どれか 1 つの日に入る**。日だけが決まって発表順が未設定の行もありうる。発表は自分の発表会の日しか指せない（複合 FK）。日が 1 つの発表会は、発表順を付けるときに、アプリがその日を入れる（先生は選ばない）。**暫定（確定の範囲の外）** |

> **コメント・いいねのアンカーはこのテーブル**（2026-07-24）。差し替え・リンク変更で対象がずれない安定エンティティ。
> **一意制約は `DEFERRABLE INITIALLY DEFERRED`**（`../decisions.md` 2026-09-21）：発表順の並び替えは「ほぼ毎回」起きる主要操作（`../hearing.md` §7-1）で、2チームの順番を1トランザクション内で入れ替える際に一時的な重複が生じうる。トランザクション終了時まで制約チェックを遅延させることで、一括更新を1本のUPDATEで書ける。**`display_order` が NULL の行**（発表順がまだ決まっていない）は、タイムテーブル・概要集の並びでは最後尾に置く（この並べ方は 06 の設計判断。出典なし）
> **行の生成タイミング**：**年度セットアップとチーム登録のどちらが先でも成立する形**で生成する（`../decisions.md` 2026-09-21）。
> - チーム作成時：そのチームの年度に、既に存在する `event_occasions` があれば、その分だけ `presentations` 行を生成する（`display_order` は NULL）
> - 年度セットアップ実行時（4発表会を生成する操作）：その年度に既に存在するチームがあれば、新しく生成した各 `event_occasion` に対して不足している `(team, event_occasion)` の `presentations` 行を補って生成する
> - **生成の規則（`../decisions.md` 2026-09-21）は変えていない**：どちらが先でも成立する形で生成し、どちらの操作にも「不足分を補う」処理を持たせる。**ただし、H-9 の「順序を強制しない」は、`../decisions.md` 2026-11-02 の【変更】で改めた**（チーム登録は年度セットアップの後）。同じ年度の中では、チームが発表会より先にできる経路が無いので、年度セットアップ側の「不足分を補う」処理が働く場面は、いまは生じない（同上）。**両方が揃った時点で、全 `(team, event_occasion)` の組が漏れなく存在する**、という結果は変わらない
> - コメント・いいねのアンカーとして発表会当日より前から存在している必要があるため

### `comments`（コメント）

対応する語彙：`../glossary.md` §4 発表（コメントのアンカー）／`../requirements.md` §3-9

| 列名 | 型 | NULL | 既定値 | 制約 | 根拠 |
| --- | --- | --- | --- | --- | --- |
| id | serial | NOT NULL | — | PK | — |
| presentation_id | int | NOT NULL | — | FK → presentations.id | アンカーは発表単位（2026-07-24） |
| user_id | int | NOT NULL | — | FK → users.id | 実名表示（`../requirements.md` §3-9） |
| parent_comment_id | int | NULL | — | FK → comments.id | 発表チームの返信をスレッドとして辿る（§3-9） |
| label | varchar | NULL | — | CHECK（感想／批評／その他の3値） | 感想／批評／その他。**最初の実装では付けない**（`../decisions.md` 2026-11-05 の【変更】の行。`../requirements.md` §3-9 も「付けない」としている）ので、実装は値を入れず、NULL（ラベルなし）で保存する。**列と CHECK は当面残す**（NULL 可なので、値を入れなければ動き、移行は要らない。残すか消すかは `../open-questions.md` H-70 で扱い、いまは決めない）。CHECK の 3 値は、いま張ってある制約の値である。ラベルを足すときの名前と値は、`../decisions.md` 2026-11-05 の【変更】の行が決めないとしたとおり、まだ決めていない。NULL（ラベルなし）は「その他」とは別の状態。NULL 可は、最初の実装でラベルを付けない決定（`../decisions.md` 2026-11-05 の【変更】の行・`../requirements.md` §3-9）に合う形で、列定義のまま残す（列の定義は変わらない） |
| body | text | NOT NULL | — | — | コメント本文（`../requirements.md` §3-9「コメントを投稿」） |
| created_at | timestamptz | NOT NULL | now() | — | 投稿日時。コメント一覧の並び順に使う。新着の反映はリアルタイム不要で、再取得でよい（§3-9） |
| edited_at | timestamptz | NULL | — | — | **編集日時**。NULL は未編集で、値があれば「編集済み」と表示する（`../decisions.md` 2026-10-26・T-2 の決定①）。編集の履歴は持たず、最後の編集日時だけを持つ（履歴を残すかは決定が決めない点。残すと決まったら列か表を足す）。06 の設計判断（列の形） |
| is_deleted | boolean | NOT NULL | false | — | **削除の印**。true のコメントは「このコメントは削除されました」と表示し、返信は残す（同③。行は消さない）。いつ・誰が削除したかは持たない（先生が削除したときの記録は決定が決めない点）。06 の設計判断（列の形） |

> **返信の親は、同じ発表のコメントに限る（アプリ層で守る）。** `parent_comment_id` は `comments.id` への単一列の外部キーなので、別の発表のコメントを親にした返信を DB は受け入れる。`event_occasions.current_presentation_id` のような複合外部キーにはしない（`comments(id, presentation_id)` の一意と schema の変更が要り、コメントを参照する外部キーの動作は T-2 に依存して範囲外のため）。`submissions` の注と同じ扱い。

> **編集日時（`edited_at`）と削除の印（`is_deleted`）を持つ**（`../decisions.md` 2026-10-26・T-2 の決定。削除の形は「行を消さず、削除の印を持たせ、返信は残す」）。**この 2 列は確定に含めない**（冒頭）。**決定が決めない点**：編集の履歴を残すか／編集・削除できる期間／先生が削除したとき、誰がいつ消したかを記録するか／削除したコメントの本文を、削除後も `body` に残すか消すか（`body` は NOT NULL のまま。消す形にするなら、空文字を入れることになる）／削除したコメントへのいいねの扱い／アーカイブ済み作品への新規コメントの可否。**いずれも、決まったときに足せる**（NULL 可の列の追加か、アプリ層の扱いで済む見込み）。**未決 ID**：T-2。

### `presentation_likes`（発表へのいいね）／`comment_likes`（コメントへのいいね）

対応する語彙：`../glossary.md` §1（粒度の一覧：コメント・いいね → 発表）・§4 発表／`../requirements.md` §3-9

| 列名 | 型 | NULL | 既定値 | 制約 | 根拠 |
| --- | --- | --- | --- | --- | --- |
| id | serial | NOT NULL | — | PK | — |
| presentation_id / comment_id | int | NOT NULL | — | FK → presentations.id（`presentation_likes`）／comments.id（`comment_likes`）・UNIQUE(対象, user_id) | 1人1回のいいね。**`../requirements.md` §3-9 は「いいねできる」「いいね数が表示される」とだけ書き、1人1回は明記していない。06 の設計判断**（二重押しを防ぐ） |
| user_id | int | NOT NULL | — | FK → users.id | いいねした人。上の「1人1回」を守るために要る |

> **対象ごとに2テーブルへ分離し、汎用の `likeable_type` は持たない**（2026-09-11 設計判断）。対象の種類が増える見込みは正典に無い（禁則1）。

---

## 6-4. コード定義

| 区分 | 値（この順序が意味を持つ） | 出典 |
| --- | --- | --- |
| **クラス**（`classes.name` の現行値。DB上は文字列で CHECK は張らない — 学科構成は変わりうる） | AI21 / BD21 / GS21 / IG21 / IG22 | `../glossary.md` §3（2026-08-19 分析） |
| **回種別**（`event_occasions.kind`） | 企画 → 設計 → 試作 → 最終（この順序で並び順・概要集・アーカイブの文脈表示に使う） | `../glossary.md` §2（2026-07-24） |
| **資料枠種類**（`material_slots.slot_type`） | 概要／プレゼン資料（全4発表会に1件ずつ） | `../requirements.md` §3-1「定番の資料枠」・`../decisions.md` 2026-10-09 |
| **ロール**（`users.role`） | 先生 ／ 生徒 | `../glossary.md` §3（2026-09-05・H-10） |
| **コメントラベル**（`comments.label`） | 感想 ／ 批評 ／ その他（最初の実装では付けない。列と CHECK は当面残す） | `../requirements.md` §3-9 の「できないこと」（企画書 §5-2 から継承したが、最初の実装では入れない：`../decisions.md` 2026-11-05 の【変更】の行） |
| **公開許可の状態**（`works.publication_consent`・**順序なし**） | 未設定 ／ 許可 ／ 拒否（`unset` / `approved` / `rejected`） | `../requirements.md` §3-7・`04-screen.md` SC-18（2026-09-11・H-22） |

> **クラス・資料枠種類は CHECK 制約で固定しない。** 年度セットアップが生成する運用データであり（`../decisions.md` 2026-09-04）、学校側の事情（学科新設・組数変更）で来年度以降に値が増減しうるため、コードの列挙は「初期投入値」であって「取りうる値の全集合を保証する制約」ではない。**回種別・ロールは仕様上閉じた集合**なので CHECK 制約を張る。コメントラベルは 3 値の CHECK を張ってあり（値を足すときの名前と値は決めていない：`../decisions.md` 2026-11-05 の【変更】の行）、最初の実装では使わないが、列とともに当面残す（`comments.label` の行と H-70）。

---

## 6-5. インデックス方針

**当日進行系（§3-2 提出状況一覧・§3-10 タイムテーブル）は p95 ≦ 1 秒**（`../requirements.md` §4）が最優先の制約。

| クエリ | インデックス | 根拠 |
| --- | --- | --- |
| 発表会ごとの提出状況一覧（チーム×資料枠のマトリクス） | `material_slots(event_occasion_id)` に**明示的に**通常インデックスを張り、これを起点に `submissions(material_slot_id)`・`submissions(team_id)` を結合 | §3-2。**PostgreSQL は外部キー列に自動で索引を作らない**ため、この索引は明示的に `CREATE INDEX` する — 概要枠の部分インデックス（6-3 `material_slots`）とは別物。`event_occasion_id` の非正規化は採らない（6-3 `submissions`）。行数の見積りは正典に無く、p95 ≦ 1 秒への影響は Ph.2 で実測する |
| 概要の提出状況（同上のマトリクスに合流） | `summaries(event_occasion_id, team_id)` | 同上（`summaries` は `event_occasion_id` を直接持つため結合不要） |
| 概要の画像の取得（概要 1 件の画像を並びの順に。概要集・プレビューを組むとき） | `summary_images(summary_id, display_order)` の UNIQUE で足りる（`summary_id` が先頭の列なので、外部キー列の索引も兼ねる）。暫定（6-3 `summary_images`） | 外部キー列には索引が自動で作られないが、この UNIQUE が `summary_id` で引く索引になる |
| タイムテーブル表示（発表順に並べる） | `presentations(event_occasion_id, display_order)` | §3-10・概要集の並び順の源（H-5） |
| 「いま発表中」の参照 | `event_occasions.current_presentation_id` は単一値参照のため追加索引は不要 | §3-10 |
| 発表詳細のコメント一覧（スレッド表示） | `comments(presentation_id, created_at)`・`comments(parent_comment_id)` | §3-5・§3-9 |
| アーカイブ検索（基本メタデータ：年度・チーム名・作品名・資料種別） | `teams(name)`・`works(title)`・`material_slots(slot_type)` への通常インデックス（`works(id)` の部分インデックス `WHERE publication_consent = 'approved'` と組み合わせる） | §3-7 受け入れ基準。検索対象は公開許可済みのみ |
| アーカイブ検索（概要の本文・使用技術欄） | `summaries.tech_stack` への全文検索用インデックス（GIN、日本語形態素解析は Ph.2 で検証）。**「概要の本文」の列（`introduction`・`work_overview`・`closing`・`extra_sections`）は H-37 の先行方針で足した暫定の列**で、これらへの索引方針は保留（H-37 の決着と、日本語の全文検索の検証〔Ph.2〕を待つ。自由な欄の `jsonb` は、検索対象にするとき別の作り方になる） | §3-7。検索対象は公開許可済みのみ |
| ユーザーのロール判定（認可の一次防衛線・H-16） | `users(email)` UNIQUE（既存）で足りる。ロールを引くのは**サインインのとき**で、**毎リクエストの再照会は前提にしない**（H-30 の先行方針：Adapter なし・JWT 戦略で、反映タイミングは規定しない。毎リクエストで引く案は、H-30 の判断 ①で未決） | §4 セキュリティ・`../open-questions.md` H-30 |
| 実行主体の所属チーム判定（認可の文脈軸・H-16） | `team_members(user_id)` UNIQUE（既存）で足りる。`team_members` からチームへは `team_id` を直接持つため逆引きの結合は1段（`09-nfr.md` 9-4） | §4 セキュリティ |

> **「それ以外」区分（p95 ≦ 3秒）のクエリは、上記に列挙した索引の外部キー列（`submissions.team_id`・`comments.presentation_id` など）に通常インデックスを明示的に張れば足りる。** PostgreSQL は主キー・UNIQUE制約には自動で索引を作るが、**外部キー列には作らない**ため「自動で足りる」という前提を置かない。個別のチューニングは詳細設計の範囲（本章の書かないもの）。

---

## 6-6. 導出値の一覧

**テーブルに持たない値**と、その導出式。「遅延は状態ではなく導出値」（`../glossary.md` §4）を列として実装させないための一覧。

| 値 | 導出式 | 根拠 |
| --- | --- | --- |
| 提出状態（未提出／提出済み） | `submissions`（または概要枠なら `summaries`）に該当チーム×資料枠（×発表会）の行が**存在するか** | 2026-07-24（2値）・2026-09-11（行の有無で導出する設計判断） |
| 遅延（提出状況一覧・§3-2） | `material_slots.deadline IS NOT NULL` かつ `submissions.first_submitted_at > material_slots.deadline`（概要枠は `summaries.first_submitted_at` と `slot_type='概要'` の `material_slots.deadline`）。**締切が未設定の枠は遅延判定の対象外**（H-27 先行方針） | **H-6 決着**（`../decisions.md` 2026-09-29）。**最終更新日時ではなく初回提出日時で判定する**ことで、期限内提出が差し替えで遅延に化ける問題を避ける |
| 差し替えの有無（提出状況一覧・§3-2・§3-5 で最終更新日時を添えるか） | `material_slots.deadline IS NOT NULL` かつ `submissions.last_submitted_at > material_slots.deadline` かつ `submissions.last_submitted_at <> submissions.first_submitted_at`（概要枠は `summaries` の同名の列と `slot_type='概要'` の `material_slots.deadline`）。**締切が未設定の枠は対象外**（遅延と同じく H-27 先行方針）。**専用の列は持たない** | **H-6 決着**（`../decisions.md` 2026-09-29）。表示の規則は `../requirements.md` §3-2・§3-5（「締切後に差し替えがあれば最終更新日時も添える」）と `04-screen.md` SC-04・SC-06・SC-12。**2 つの日時から導くため、初回提出のときは 2 列に同じ値を入れることが前提**（下の注）。概要は、画像だけを変えた保存でも `summaries.last_submitted_at` を更新する（6-3 `summary_images` の注） |
| 回種別の並び順 | `event_occasions.kind` をコード定義（6-4）の列挙順で並べる。DB列は持たない | 2026-07-24 |
| 概要ページの画像の配置 | 画像ごとの位置と大きさ（紙面の左上を原点とする pt の 4 つの値。6-3 `summary_images` の `x`・`y`・`width`・`height`）で決める。暫定（6-3 `summary_images`） | `../decisions.md` 2026-11-30 の概要ページの形の行の ①（2026-10-29 のレイアウトの数え方の行の ② を、画像について改めた） |
| 作品の年度 | `teams.class_id → classes.fiscal_year_id` | `../glossary.md` §6（作品はチーム×年度だが、チームは常に1年度のクラスに属するため独立列が不要） |
| 資料枠の未提出集計（進捗の分母） | **必須枠（`is_required = true`）のみを分母とする。** 任意枠は未提出でも警告色を使わない | `../decisions.md` 2026-11-06（H-15 の決着。全画面この規則で揃える） |
| 発表会単位の提出率（SC-02（T）の「提出率」・SC-03 の提出状況サマリ） | `(その発表会の必須資料枠〔is_required = true〕のすべてに提出の行があるチームの数) / (その発表会と同じ年度のチームの数)`。**チーム単位で数える。** 提出の行は、概要枠は `summaries`、他の必須枠は `submissions` にある。チームの年度は `teams.class_id → classes.fiscal_year_id`（上の「作品の年度」と同じ）。**チームが 0 件の発表会と、必須資料枠が 0 件の発表会は、数えない**（値を返さず、どちらの 0 件かを区別して返す。両方が 0 件のときはチームが 0 件として扱う）。判定は、この値を返すデータ層の関数が行う | §3-2・**H-61 決着**（`../decisions.md` 2026-10-23。必須の資料枠のセル単位の提出率を置き換えた）・**H-66 の②決着**（同 2026-10-30。0 件の扱い）。必須枠だけを数えるのは H-15 の決着（同 2026-11-06）に沿う |
| 「いま発表中」のハイライト | `event_occasions.current_presentation_id` を直接参照（導出ではなく列だが、状態遷移は先生の手動操作のみで自動遷移はしない） | §3-10。設計原則（`../requirements.md` §3 冒頭） |
| 当日タイムテーブルの時刻表示 | 日ごとの設定（最初の発表の開始時刻・持ち時間・休憩）と、その日の発表の発表順から計算する。計算のしかたは、根拠の行の ③・④。**設定は 6-3 の `event_days`（開始時刻・持ち時間）と `event_day_breaks`（休憩）が持つ** | `../decisions.md` 2026-12-20 の発表会の日とタイムテーブルの時刻の行 |
| メンバーの表示名 | `team_members.user_id` が結びついた利用者（`users`）があればそのフルネーム、無ければ `team_members.name` | H-29・`../decisions.md` 2026-09-21（表示名の解決規則は1つだけ） |

> **締切の NULL の扱い（H-27）は、未決の先行方針で組んでいる。** **前提**：締切が未設定の資料枠を許す（H-27）。**決着時に変わる箇所**：本表の遅延と差し替えの有無の導出式（締切なしの扱い）。**未決 ID**：H-27。**H-6（提出日時の2値化）は 2026-09-29 に決着済み**（`../decisions.md`）。

> **差し替えの有無の導出は、初回提出のとき `first_submitted_at` と `last_submitted_at` に同じ値を入れることを前提にしている。** 差し替えのたびに更新するのは `last_submitted_at` だけで、`first_submitted_at` は変えない（2026-09-29 決着の2値方式）。どちらも NOT NULL で既定値を持たない（6-3・`prisma/schema.prisma`）ので、初回提出の書き込みで両方に明示して入れる。初回提出で 2 列がずれると、「差し替えがあった」が誤って導かれる。

---

## 6-7. Prisma スキーマへの落とし込みについて

**本章はスキーマ駆動実装（Prisma・H-17 決着）の入力**であり、`schema.prisma` は本章の 6-3 テーブル定義から機械的に導出できる状態を保つ。**列の型・制約に変更が生じたら、必ず本章を先に直してから `schema.prisma` を追随させる**（`00-conventions.md` §3-1 の「要件→設計要素」対応の原則を、実装レイヤーまで一貫させる）。マイグレーションファイル自体は本章の対象外（「書かないもの」の物理設計に含む）。

**ただし次の項目は、Prisma のスキーマ言語（`schema.prisma`）で宣言できず、手書き SQL が要る。** `prisma migrate dev --create-only` で生成した SQL を手で編集して追記する。**この表が無いと Ph.2 で静かに落ちる。**

### 6-3 から機械的に導出できない項目

| 種別 | 数 | 対象 | 6-3 の位置 |
| --- | --- | --- | --- |
| `DEFERRABLE INITIALLY DEFERRED` | 1 | `presentations` の `UNIQUE(event_occasion_id, display_order)` | `presentations` |
| `CHECK` 制約 | 7 | `users.role`／`event_occasions.kind`／`comments.label`（最初の実装では使わないが、当面残す）／`works.publication_consent`／`works.consent_set_by` と `publication_consent` の相関（`(publication_consent = 'unset') = (consent_set_by IS NULL)`）／`summary_images` の位置と大きさ（4 列が有限の数で、`width`・`height` が正。`Infinity`・`NaN` を外すため、`'-Infinity'`・`'Infinity'` と比べる。暫定のテーブルの分）／`presentations` の `display_order IS NULL OR day_id IS NOT NULL`（発表順を設定した発表は、どれかの日に入る。暫定） | `users`・`event_occasions`・`comments`・`works`・`summary_images`・`presentations` |
| 部分インデックス | 2 | 概要枠の部分ユニーク（`material_slots (event_occasion_id) WHERE slot_type = '概要'`）／`works` の `WHERE publication_consent = 'approved'`（6-5） | `material_slots`・6-5 |
| 列の型の変更の移行（`USING`） | 1 本（6 列） | `material_slots.deadline`／`submissions`・`summaries` の `first_submitted_at`・`last_submitted_at`／`comments.created_at` を `timestamp` から `timestamptz` へ。各列に `USING "列" AT TIME ZONE 'UTC'` を付ける | `material_slots`・`submissions`・`summaries`・`comments` |
| データの移し替え | 1 本 | `event_days` を作って、すべての発表会に日を 1 つずつ入れ、`event_occasions.event_date` を写す。発表順が設定されている発表を、その日に入れる。そのあとで CHECK を付け、最後に `event_date` の列を消す（Prisma が作る SQL は列を消すだけで、値を写さない）。**列を消すので、古いアプリとは両立しない**（`08-architecture.md` 8-7-3 の「手順の順序」の 3） | `event_days`・`presentations`・`event_occasions` |

> **`USING` の根拠**：Prisma が生成する型の変更の移行には `USING` が無く、セッションの `TimeZone` が `Asia/Tokyo` の DB では、既存の値が 9 時間ずれる。`AT TIME ZONE 'UTC'` を足せば、UTC で保存されていた既存の値は同じ絶対時刻のまま残る（`../decisions.md` 2026-10-20・H-39 ④。蒲山の実測は PR #103 の会話）。移行ファイルは `prisma/migrations/20261016020606_timestamptz_for_time_columns`。**この `USING` は手書きで、移行を作り直すと失われる**（Prisma は生成しない）。
> **精度**：移行後の型は Prisma の `@db.Timestamptz(3)`（ミリ秒）で、`prisma/schema.prisma` と移行 `20261016020606_timestamptz_for_time_columns` と一致する（2026-10-27 の確認）。精度は確定の範囲の外（冒頭の「確定の範囲」のとおり）。
> **`DEFERRABLE` の根拠**：Prisma のスキーマ言語は deferrable 制約を宣言する構文を持たない（[prisma/prisma#8806](https://github.com/prisma/prisma/issues/8806)・[discussions#8789](https://github.com/prisma/prisma/discussions/8789)）。
> **手書き部分が失われうる条件**：いまは `Presentation` の `@@unique([eventOccasionId, displayOrder])` の宣言により、手書き部分は `prisma migrate dev` の差分に出ない（2026-09-30・Prisma 7.10.0 で実測・水戸レビュー PR #45）。**この宣言を外すと `DROP INDEX` が生成されて適用に失敗し、初回マイグレーションを作り直すと手書き部分は生成されない。** 適用に失敗したとき、エラーのヒント（`You can drop constraint … instead`）に従って制約ごと消すと、適用は通るが、`presentations` の `UNIQUE(event_occasion_id, display_order)` が DEFERRABLE ごと失われる（2026-10-02・Prisma 7.10.0 で実測・PR #54）。手書き部分があることは初回マイグレーションのファイルにもコメントで明記してある。
> **この表は 6-3 から数えたもの**で、Prisma の使用バージョンでの可否は Ph.2 で確かめる。**本表に載せていないもの**：アーカイブ検索の全文検索用インデックス（6-5・Ph.2 で検証）。
> **複合FK2件（6-3 `teams`・`event_occasions`）は Prisma のスキーマ言語で表現できることを確認した**（2026-09-29・`prisma/schema.prisma`）。多対1側（`teams.leader_member_id`／`event_occasions.current_presentation_id`）に `fields`／`references` を2列指定する形で宣言できる。参照される側（`team_members(id, team_id)`／`presentations(id, event_occasion_id)`）はすでに本章の定義どおり `UNIQUE`。**逆側の関係（`TeamMember.ledTeams`／`Presentation.currentFor`）をリスト（1対多）で宣言すれば、6-3 に無い追加のユニークは不要**（水戸レビュー PR #45 で確認。逆側を1対1で宣言すると、Prisma は宣言する側にも追加の `@@unique` を要求するが、DB上の多重度は複合FKだけで保証されるため、リストで宣言するほうが6-3の定義に忠実）。

### 参照動作（ON DELETE／ON UPDATE）

6-3 は外部キーの参照先だけを定め、削除・更新のときの動作は書いていない。**原則は Prisma の既定のまま**とする：NULL を許す単一列の外部キーは `ON DELETE SET NULL`、それ以外（NOT NULL の外部キーと、複合外部キー 3 本）は `ON DELETE RESTRICT`、`ON UPDATE` は、下の表の複合外部キー 3 本を除いてすべて `CASCADE`。

**例外は次の 5 本**（`prisma/schema.prisma` の `@relation` で宣言）。理由は、表のとおり。

| 外部キー | 既定 | 採用 | 理由 |
| --- | --- | --- | --- |
| `works.consent_set_by` → `users.id` | `ON DELETE SET NULL` | **`ON DELETE RESTRICT`** | 公開許可を設定した利用者を削除すると `consent_set_by` だけが NULL になり、`publication_consent` との相関 CHECK（6-7 上表）に違反する |
| `teams(leader_member_id, id)` → `team_members(id, team_id)` | `ON UPDATE CASCADE` | **`ON UPDATE NO ACTION`** | リーダーのメンバー行を他チームへ移すと、カスケードが `teams.id` を書き換えようとして `teams` の主キーの一意違反になる |
| `event_occasions(current_presentation_id, id)` → `presentations(id, event_occasion_id)` | `ON UPDATE CASCADE` | **`ON UPDATE NO ACTION`** | 上と同じ理由（「いま発表中」の発表を他の発表会へ移すと、`event_occasions.id` の書き換えになる） |
| `presentations(day_id, event_occasion_id)` → `event_days(id, event_occasion_id)` | `ON DELETE RESTRICT`・`ON UPDATE CASCADE` | **`ON DELETE NO ACTION`・`ON UPDATE NO ACTION`** | `event_occasion_id` は、発表のもう 1 本の外部キー（`event_occasions.id`）と共有する列で、カスケードがそちらを巻き込むのを避ける（上の 2 本と同じ形）。発表が入っている日は消せない（削除は、先生の入口で先に断る） |
| `event_day_breaks.event_day_id` → `event_days.id` | `ON DELETE RESTRICT` | **`ON DELETE CASCADE`** | 休憩は日だけに従属する。日を消すときは、休憩も一緒に消す |

> **コメントを参照する外部キーの参照動作は、既定のままにする**（`../decisions.md` 2026-10-26・T-2 の決定のあと。06 の設計判断）。削除は行を消さない（`comments.is_deleted`）ので、`comments.parent_comment_id`（`ON DELETE SET NULL`）と `comment_likes.comment_id`（`ON DELETE RESTRICT`）の動作は、通常の操作では働かない。いいねの付いたコメントにも、削除の印は付けられる（行は消えず、`comment_likes` の行にも触れない）。**働くのは、行を物理的に消したときだけ**で、親コメントを消すと返信がトップレベルへ移り、スレッドが崩れる。そのため、コメントの行の物理削除は、運用でも行わない。`parent_comment_id` を `ON DELETE RESTRICT` にして、DB で物理削除を止める案は、いまは採らない（通常の操作で働かない動作のために、移行と上の表の例外を足すことになるため）。物理削除が運用で要ると分かったら、あらためて決める。**決めないもの**：削除したコメントへのいいねを、表示するか・数えるか（T-2。決定が決めない点）。**未決 ID**：T-2。
