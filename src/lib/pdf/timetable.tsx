import { Document, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import { PDFDocument } from "pdf-lib";
import { PDF_FONT_FAMILY, registerPdfFont } from "@/lib/pdf/font";

// 対応: docs/decisions.md 2026-12-18 のタイムテーブルの PDF の行（載せるもの：発表順・チーム名・時刻・作品名・メンバーの氏名）・2026-12-20 の発表会の日とタイムテーブルの時刻の行 ⑤（日ごとにページを改め、日付を添える）。
// 載せないもの：資料のリンク・「発表中」「発表済み」・自チームの強調。作品名が未入力のチームは、チーム名を全角のかっこで囲んで出す。
// 字体と折り返しの規則は概要集の PDF と共有する（pdf/font.ts）。寸法は仮置き（決定ではない）。

export type TimetablePdfItem =
  | { kind: "team"; position: number | null; teamName: string; workTitle: string | null; memberNames: string[]; startTime: string | null; endTime: string | null }
  | { kind: "break"; startTime: string; endTime: string };

export type TimetablePdfDay = {
  // 日付が空の日（日が 1 つで未定のとき）は、日付の見出しを出さない。
  date: { year: number; month: number; day: number } | null;
  // 日の見出しの補足（日の無い発表を最後にまとめた節の名前など）。
  label: string | null;
  items: TimetablePdfItem[];
};

export type TimetablePdfFront = { fiscalYear: number; occasionName: string };

const styles = StyleSheet.create({
  page: { fontFamily: PDF_FONT_FAMILY, paddingTop: 40, paddingBottom: 48, paddingHorizontal: 40, color: "#000000", fontSize: 9.5 },
  title: { fontSize: 16, fontWeight: 700 },
  dayHeading: { fontSize: 12, fontWeight: 700, marginTop: 6 },
  rule: { borderBottomWidth: 1.5, borderBottomColor: "#000000", marginTop: 6, marginBottom: 4 },
  row: { flexDirection: "row", borderBottomWidth: 0.5, borderBottomColor: "#bbbbbb", paddingVertical: 4 },
  head: { fontWeight: 700 },
  breakRow: { flexDirection: "row", backgroundColor: "#eeeeee", borderBottomWidth: 0.5, borderBottomColor: "#bbbbbb", paddingVertical: 3 },
  colNo: { width: 30, paddingRight: 10, textAlign: "right" },
  colTime: { width: 84, paddingRight: 6 },
  colTeam: { width: "20%", paddingRight: 6 },
  colWork: { width: "24%", paddingRight: 6 },
  colMembers: { flex: 1 },
  pageNumber: { position: "absolute", bottom: 22, left: 0, right: 0, textAlign: "center", fontSize: 9 },
});

const japaneseDate = ({ year, month, day }: NonNullable<TimetablePdfDay["date"]>) => `${year}年${month}月${day}日`;

// 時刻の欄は、その日に時刻が 1 つでもあれば出す（日ごとの設定が未設定の日は、欄ごと出さず、順番だけを出す）。
const hasTimes = (day: TimetablePdfDay) => day.items.some((i) => i.startTime !== null);

function DayPages({ day, front }: { day: TimetablePdfDay; front: TimetablePdfFront }) {
  const timed = hasTimes(day);
  const heading = [day.date ? japaneseDate(day.date) : null, day.label].filter(Boolean).join("　");
  return (
    <Page size="A4" style={styles.page}>
      <View fixed>
        <Text style={styles.title}>
          {front.fiscalYear}年度 {front.occasionName} タイムテーブル
        </Text>
        {heading !== "" && <Text style={styles.dayHeading}>{heading}</Text>}
        <View style={styles.rule} />
        <View style={[styles.row, styles.head]}>
          <Text style={styles.colNo}>順</Text>
          {timed && <Text style={styles.colTime}>時刻</Text>}
          <Text style={styles.colTeam}>チーム</Text>
          <Text style={styles.colWork}>作品名</Text>
          <Text style={styles.colMembers}>メンバー</Text>
        </View>
      </View>
      {day.items.map((item, i) =>
        item.kind === "break" ? (
          <View key={i} style={styles.breakRow} wrap={false}>
            <Text style={styles.colNo} />
            <Text style={styles.colTime}>
              {item.startTime}〜{item.endTime}
            </Text>
            <Text>休憩</Text>
          </View>
        ) : (
          <View key={i} style={styles.row} wrap={false}>
            <Text style={styles.colNo}>{item.position ?? ""}</Text>
            {timed && (
              <Text style={styles.colTime}>
                {item.startTime !== null ? `${item.startTime}〜${item.endTime}` : ""}
              </Text>
            )}
            <Text style={styles.colTeam}>{item.teamName}</Text>
            <Text style={styles.colWork}>{item.workTitle ?? `（${item.teamName}）`}</Text>
            <Text style={styles.colMembers}>{item.memberNames.join("、")}</Text>
          </View>
        ),
      )}
      <Text style={styles.pageNumber} render={({ pageNumber, totalPages }) => `${pageNumber} / ${totalPages}`} fixed />
    </Page>
  );
}

export type RenderedTimetable = { pdf: Buffer; pageCount: number };

// 日ごとにページを改める（日の中が長ければ、複数ページになる）。日は必ず 1 つ以上ある（発表会は日を 1 つ以上持つ）ので、0 のときは考えない。発表が 0 件でも、見出しだけの PDF になる。
export async function renderTimetable(days: TimetablePdfDay[], front: TimetablePdfFront): Promise<RenderedTimetable> {
  registerPdfFont();
  const rendered = await renderToBuffer(
    <Document title="タイムテーブル" language="ja">
      {days.map((day, i) => (
        <DayPages key={i} day={day} front={front} />
      ))}
    </Document>,
  );
  const pageCount = (await PDFDocument.load(rendered)).getPageCount();
  return { pdf: rendered, pageCount };
}
