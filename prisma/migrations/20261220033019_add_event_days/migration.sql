-- 発表会に開催する「日」を持たせる（decisions.md 2026-12-20 の発表会の日とタイムテーブルの時刻の行・design/06-data.md の event_days）。
-- Prisma が作る SQL は event_occasions.event_date を消すだけで値を写さないので、順序を組み替えて手で書き足してある：
--   1 日の表を作り、すべての発表会に日を 1 つずつ作って event_date を写す（開催日が空の発表会にも、日付が空の日を作る）
--   2 発表順が設定されている発表を、その日に入れる
--   3 「発表順を設定した発表は、どれかの日に入る」の制約は、2 のあとに付ける
--   4 event_date の列は最後に消す
-- 列を消すので、古いアプリとは両立しない。当てる前に古いアプリを止める（design/08-architecture.md 8-7-3）。

-- CreateTable
CREATE TABLE "event_days" (
    "id" SERIAL NOT NULL,
    "event_occasion_id" INTEGER NOT NULL,
    "event_date" DATE,
    "start_time" TIME(0),
    "team_duration_min" INTEGER,

    CONSTRAINT "event_days_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "event_day_breaks" (
    "id" SERIAL NOT NULL,
    "event_day_id" INTEGER NOT NULL,
    "after_position" INTEGER NOT NULL,
    "duration_min" INTEGER NOT NULL,

    CONSTRAINT "event_day_breaks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "event_days_id_event_occasion_id_key" ON "event_days"("id", "event_occasion_id");

-- CreateIndex
CREATE UNIQUE INDEX "event_days_event_occasion_id_event_date_key" ON "event_days"("event_occasion_id", "event_date");

-- CreateIndex
CREATE UNIQUE INDEX "event_day_breaks_event_day_id_after_position_key" ON "event_day_breaks"("event_day_id", "after_position");

-- AddForeignKey
ALTER TABLE "event_days" ADD CONSTRAINT "event_days_event_occasion_id_fkey" FOREIGN KEY ("event_occasion_id") REFERENCES "event_occasions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "event_day_breaks" ADD CONSTRAINT "event_day_breaks_event_day_id_fkey" FOREIGN KEY ("event_day_id") REFERENCES "event_days"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- 1: すべての発表会に日を 1 つずつ作り、event_date を写す（日付が空でも作る）
INSERT INTO "event_days" ("event_occasion_id", "event_date")
SELECT "id", "event_date" FROM "event_occasions";

-- AlterTable
ALTER TABLE "presentations" ADD COLUMN     "day_id" INTEGER;

-- 2: 発表順が設定されている発表を、その発表会の日に入れる（この時点では、どの発表会にも日は 1 つだけ）
UPDATE "presentations" p
SET "day_id" = d."id"
FROM "event_days" d
WHERE d."event_occasion_id" = p."event_occasion_id" AND p."display_order" IS NOT NULL;

-- AddForeignKey
ALTER TABLE "presentations" ADD CONSTRAINT "presentations_day_id_event_occasion_id_fkey" FOREIGN KEY ("day_id", "event_occasion_id") REFERENCES "event_days"("id", "event_occasion_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- 3: 発表順を設定した発表は、どれかの日に入る（06 の 6-7。Prisma のスキーマ言語では宣言できない）
ALTER TABLE "presentations" ADD CONSTRAINT "presentations_display_order_requires_day_check" CHECK ("display_order" IS NULL OR "day_id" IS NOT NULL);

-- 4: 開催日は日だけが持つ
ALTER TABLE "event_occasions" DROP COLUMN "event_date";
