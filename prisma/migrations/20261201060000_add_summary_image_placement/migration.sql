-- 概要の画像ごとに、紙面（A4）の上の位置と大きさ（左上を原点とする pt）を持つ（decisions.md 2026-11-30 の概要ページの形の行の ①・06-data.md summary_images）。
-- 既にある行には、移行のためだけの仮の値（左上・100pt 四方）を入れ、既定値はすぐ外す。これは初めの位置（open-questions.md H-80 ③。画面の担当の仮置き）ではない。
ALTER TABLE "summary_images"
    ADD COLUMN "x" DOUBLE PRECISION NOT NULL DEFAULT 0,
    ADD COLUMN "y" DOUBLE PRECISION NOT NULL DEFAULT 0,
    ADD COLUMN "width" DOUBLE PRECISION NOT NULL DEFAULT 100,
    ADD COLUMN "height" DOUBLE PRECISION NOT NULL DEFAULT 100;

ALTER TABLE "summary_images"
    ALTER COLUMN "x" DROP DEFAULT,
    ALTER COLUMN "y" DROP DEFAULT,
    ALTER COLUMN "width" DROP DEFAULT,
    ALTER COLUMN "height" DROP DEFAULT;

-- 有限の数で、幅と高さは正（H-80 ③ の既定）。DOUBLE PRECISION は Infinity・NaN も持てるので、両端と比べて外す（PostgreSQL では NaN はどの数より大きい）。
-- 紙面の外の値は断らない（はみ出した分は PDF で切る：同行の ②）。
ALTER TABLE "summary_images" ADD CONSTRAINT "summary_images_placement_check"
    CHECK ("x" > '-Infinity' AND "x" < 'Infinity'
       AND "y" > '-Infinity' AND "y" < 'Infinity'
       AND "width" > 0 AND "width" < 'Infinity'
       AND "height" > 0 AND "height" < 'Infinity');
