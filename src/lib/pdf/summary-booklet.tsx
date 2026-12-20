import path from "node:path";
import { Document, Font, Image, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import { PDFDocument } from "pdf-lib";
import type { ExtraSection, ImagePlacement } from "@/lib/data/summaries";

// 対応: docs/requirements.md §3-3（概要集の生成）・design/05-output.md 5-1（目次とページ番号・前後のページ）・5-2（概要ページの統一レイアウト）・5-4（生成手段：純粋 JS の PDF ライブラリ）。
// 寸法・字体・節の順序は、5-2 の仮置き（決定ではない）のとおり。決着したら変わる箇所は、5-2 の「決着したときに変わる箇所」の表。
// 先行方針で組んでいる（open-questions.md H-69）:
//   ④ 芯の欄（はじめに・作品概要・開発環境・終わりに）が空のときは、節ごと出さない（既定なし。(a) を仮に採った。紙面は詰まる）。
//   ① 発表番号は紙面に出さない（出すかどうかが既定なし）。
//   ⑦ 目次の形は決定（decisions.md 2026-11-24）。字の大きさ・行の間隔は仮置き（決定行が実装の担当に任せた）。
// 並びは、表紙・はじめに・目次（下に注意書き）・チームの概要・裏表紙（decisions.md 2026-12-10 の概要集の前後のページの行）。裏表紙のロゴは画像が無いので、校名の文字で置いている。
// decisions.md 2026-11-30 の概要ページの形の行:
//   ① 画像は、保存した位置と大きさ（紙面の左上を原点とする pt）に置く。② 1 チームの概要は A4 の 1 ページにし、はみ出した文字と画像は切る。
//   ③ SC-10 のプレビューも、この部品で組んだ 1 ページ（renderSummaryPreview）。
// 1 ページに切る方法：react-pdf は、1 ページの中ではみ出しを切れない（本文を overflow: hidden の枠で包むと、節が重なって崩れる。Page の wrap={false} は
//   ページが縦に伸びる。どちらも 2026-12-01 に PDF を画像にして確かめた）。そこで、ふだんどおり改ページありで組み、チームごとに 2 ページ目以降を捨てる（pdf-lib）。
//   文字は、改ページの位置＝本文の領域（ヘッダの下〜下の余白の上）の下端で切れる（open-questions.md H-80 ① (c) の既定）。
// H-80 の既定で組んでいる：① 画像は文字の上、並びの後ろを上に描く。② objectFit は contain。③ 紙面の外の値もそのまま置き、紙面の端で切る。
//   ① (c) は、ページ番号だけを画像の上に描き、ヘッダは画像に覆われうる（ヘッダを上に描くには、作品名の行数で変わる高さを固定する必要がある。12/18 に向けてはこの形と、PR #385 の review thread で 05 の主担当が返した）。
// ページ番号はチームのページだけに、最初のチームを 1 として出す（decisions.md 2026-12-10）。捨てたページを数えないように、react-pdf に数えさせず、組む側で振る。
// 番号は前に置くページの数に左右されないので、1 回で組む。

export type BookletTeam = {
  className: string;
  teamName: string;
  // 登録の順（team_members.id の順）。H-69 ②(a)。
  memberNames: string[];
  // 作品名が未設定（null）のときは、チーム名を出す（5-2-2）。
  workTitle: string | null;
  introduction: string | null;
  workOverview: string | null;
  techStack: string | null;
  closing: string | null;
  extraSections: ExtraSection[];
  // 並びの順（display_order の昇順）。縮めた JPEG のバイト列と、紙面の上の位置と大きさ。後ろの画像ほど上に描く。
  images: (ImagePlacement & { data: Uint8Array })[];
};

// 表紙・はじめに・注意書きの日付と、先生が生成のたびに入れる文（保存しない）。
export type BookletFront = {
  fiscalYear: number;
  // 表紙・はじめに・目次の日付。開催日が 2 日以上あるときは、いちばん早い日（decisions.md 2026-12-20 の発表会の日とタイムテーブルの時刻の行 ⑤）。
  date: { year: number; month: number; day: number };
  // 表紙のほかの日付（2 日以上あるときの、2 日目以降）。表紙にだけ並べて出す。
  otherDates?: { year: number; month: number; day: number }[];
  departments: string[];
  // 空白だけなら、はじめにのページを作らない。
  preface: string;
};

const SCHOOL_NAME = "横浜システム工学院専門学校";
const COMMITTEE_NAME = "YSE 卒業制作実行委員会";
const CONTACT_LINES = [
  `学校法人 YSE 学園 ${SCHOOL_NAME}`,
  "〒241-0826 横浜市旭区東希望が丘 128-4",
  "TEL 045-367-1881　FAX 045-366-3633",
  "https://www.yse.ac.jp/",
];

const FONT_FAMILY = "NotoSansJP";
const FONT_DIR = path.join(process.cwd(), "node_modules", "@expo-google-fonts", "noto-sans-jp");

const NO_LINE_START = /[、。，．・：；？！ー)）」』】〕〉》ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮヵヶ]/;

let fontRegistered = false;
function registerFont() {
  if (fontRegistered) return;
  Font.register({
    family: FONT_FAMILY,
    fonts: [
      { src: path.join(FONT_DIR, "400Regular", "NotoSansJP_400Regular.ttf"), fontWeight: 400 },
      { src: path.join(FONT_DIR, "700Bold", "NotoSansJP_700Bold.ttf"), fontWeight: 700 },
    ],
  });
  // 日本語は文字の間で折り返せる。1 文字ずつの間に空の音節を挟むと、ハイフンを足さずに切れる位置になる（音節どうしの切れ目では textkit が「-」を足す）。
  // 行頭に置けない文字（閉じ括弧・句読点・小書きの仮名など）は、前の文字にくっつける。文字の集合は仮のもの（5-2-1 の範囲は未決）。開き括弧が行末に来るのは防がない。
  Font.registerHyphenationCallback((word) => {
    const units: string[] = [];
    for (const ch of Array.from(word)) {
      if (units.length > 0 && NO_LINE_START.test(ch)) units[units.length - 1] += ch;
      else units.push(ch);
    }
    return units.flatMap((u) => [u, ""]);
  });
  fontRegistered = true;
}

// 寸法は 5-2-1・5-2-2 の仮置き（pt）。
const styles = StyleSheet.create({
  page: { fontFamily: FONT_FAMILY, paddingTop: 40, paddingBottom: 48, paddingHorizontal: 50, color: "#000000" },
  header: { marginBottom: 6 },
  // 作品名の左右に 64pt ずつ空ける（5-2-2。発表番号を出す箱と重ならないため。出さなくても同じ幅にして、改行の位置を変えない）。
  title: { fontSize: 18, fontWeight: 700, textAlign: "center", marginHorizontal: 64 },
  meta: { fontSize: 9, textAlign: "right", marginTop: 4 },
  rule: { borderBottomWidth: 1.5, borderBottomColor: "#000000", marginTop: 6 },
  section: { marginTop: 10 },
  // 節の見出しは 1 行に収め、折り返さない（5-2-3）。
  sectionHeading: { fontSize: 10.5, fontWeight: 700, borderBottomWidth: 0.5, borderBottomColor: "#bbbbbb", paddingBottom: 2, marginBottom: 5, maxLines: 1 },
  body: { fontSize: 9.5, lineHeight: 1.7, textAlign: "justify" },
  // 画像を置く層。紙面全体を覆い、はみ出した分を切る。fixed にしないと、下端をまたぐ画像が次のページ（捨てるページ）へ送られて消える（2026-12-01 に確かめた）。
  imageLayer: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, overflow: "hidden" },
  // ページ番号は下の余白（paddingBottom 48pt）の中に絶対位置で置く。本文の高さは変えない（decisions.md 2026-11-24 ①）。
  pageNumber: { position: "absolute", bottom: 22, left: 0, right: 0, textAlign: "center", fontSize: 9 },
  // チームの最初のページを数える印。絶対位置で、本文の流れに入れない。
  marker: { position: "absolute", fontSize: 1 },
  tocTitle: { fontSize: 18, fontWeight: 700, textAlign: "center", marginBottom: 14 },
  tocRow: { flexDirection: "row", borderBottomWidth: 0.5, borderBottomColor: "#bbbbbb", paddingVertical: 4, fontSize: 10 },
  tocTeam: { width: "35%", paddingRight: 8 },
  tocWork: { flex: 1, paddingRight: 8 },
  tocPage: { width: 30, textAlign: "right" },
  notes: { marginTop: 28, fontSize: 9, lineHeight: 1.7 },
  contact: { marginTop: 10, paddingLeft: 12 },
  cover: { fontFamily: FONT_FAMILY, padding: 50, color: "#000000", textAlign: "center" },
  coverYear: { fontSize: 16, marginTop: 120 },
  coverTitle: { fontSize: 30, fontWeight: 700, marginTop: 28 },
  coverDepartments: { fontSize: 15, marginTop: 72, lineHeight: 1.8 },
  coverFooter: { position: "absolute", bottom: 90, left: 50, right: 50 },
  coverDate: { fontSize: 14, marginBottom: 14 },
  coverSchool: { fontSize: 17, fontWeight: 700 },
  prefaceBody: { fontSize: 11, lineHeight: 2, marginTop: 14 },
  signature: { marginTop: 36, fontSize: 11, lineHeight: 1.8, textAlign: "right" },
  backSchool: { position: "absolute", bottom: 60, left: 50, right: 50, textAlign: "center", fontSize: 16, fontWeight: 700 },
});

type Section = { heading: string; body: string };

// 5-2-3 の順：はじめに・作品概要・自由な欄・開発環境・終わりに。画像は流れに入れず、紙面の上の位置に置く。
// 空の芯の欄は節ごと出さない。自由な欄は、保存の時点で見出しが空でないので、本文が空でも見出しは出す。
function sections(team: BookletTeam): Section[] {
  const core = (heading: string, body: string | null) => (body ? [{ heading, body }] : []);
  return [
    ...core("はじめに", team.introduction),
    ...core("作品概要", team.workOverview),
    ...team.extraSections.map((s) => ({ heading: s.heading, body: s.body })),
    ...core("開発環境", team.techStack),
    ...core("終わりに", team.closing),
  ];
}

function SectionView({ section }: { section: Section }) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionHeading}>{section.heading}</Text>
      <Text style={styles.body}>{section.body}</Text>
    </View>
  );
}

const japaneseDate = ({ year, month, day }: BookletFront["date"]) => `${year}年${month}月${day}日`;

function CoverPage({ front }: { front: BookletFront }) {
  return (
    <Page size="A4" style={styles.cover}>
      <Text style={styles.coverYear}>
        令和{front.fiscalYear - 2018}年度（{front.fiscalYear}年度）
      </Text>
      <Text style={styles.coverTitle}>卒業制作発表会</Text>
      <Text style={styles.coverTitle}>作品概要集</Text>
      {front.departments.length > 0 && <Text style={styles.coverDepartments}>{front.departments.join("\n")}</Text>}
      <View style={styles.coverFooter}>
        <Text style={styles.coverDate}>{[front.date, ...(front.otherDates ?? [])].map(japaneseDate).join("、")}</Text>
        <Text style={styles.coverSchool}>{SCHOOL_NAME}</Text>
      </View>
    </Page>
  );
}

function PrefacePage({ front }: { front: BookletFront }) {
  const { year, month, day } = front.date;
  return (
    <Page size="A4" style={styles.page}>
      <Text style={styles.tocTitle}>はじめに</Text>
      <Text style={styles.prefaceBody}>{front.preface.trim()}</Text>
      <View style={styles.signature} wrap={false}>
        <Text>
          {year}.{month}.{day}
        </Text>
        <Text>{COMMITTEE_NAME}</Text>
      </View>
    </Page>
  );
}

// 作品名が未設定のチームは、チーム名で埋めず空ける（目次にはチーム名の欄が別にある：decisions.md 2026-11-24 ②）。
function TocPage({ teams, date }: { teams: BookletTeam[]; date: BookletFront["date"] }) {
  return (
    <Page size="A4" style={styles.page}>
      <Text style={styles.tocTitle}>目次</Text>
      {teams.map((team, i) => (
        <View key={i} style={styles.tocRow} wrap={false}>
          <Text style={styles.tocTeam}>{team.teamName}</Text>
          <Text style={styles.tocWork}>{team.workTitle ?? ""}</Text>
          <Text style={styles.tocPage}>{i + 1}</Text>
        </View>
      ))}
      <View style={styles.notes} wrap={false}>
        <Text>◆本冊子中、全ての製品名又はサービス名は、各社の登録商標又は商標です。</Text>
        <Text>◆本冊子の記述は{japaneseDate(date)}現在のものです。</Text>
        <Text>◆本冊子へのお問い合わせは、下記にお寄せください。</Text>
        <View style={styles.contact}>
          {CONTACT_LINES.map((line) => (
            <Text key={line}>{line}</Text>
          ))}
        </View>
      </View>
    </Page>
  );
}

function BackCoverPage() {
  return (
    <Page size="A4" style={styles.cover}>
      <Text style={styles.backSchool}>{SCHOOL_NAME}</Text>
    </Page>
  );
}

// 概要ページの番号（null なら出さない：プレビュー）。
function PageNumber({ value }: { value: number | null }) {
  if (value === null) return null;
  return <Text fixed style={styles.pageNumber} render={() => String(value)} />;
}

// 1 チーム分。改ページありで組み、2 ページ目以降は組んだあとで捨てる（ファイル冒頭の注）。
function TeamPage({ team, pageNumber, onFirstPage }: { team: BookletTeam; pageNumber: number | null; onFirstPage: (pageNumber: number) => void }) {
  return (
    <Page size="A4" style={styles.page}>
      <Text
        style={styles.marker}
        render={({ pageNumber: raw }) => {
          onFirstPage(raw);
          return "";
        }}
      />
      <View style={styles.header}>
        <Text style={styles.title}>{team.workTitle ?? team.teamName}</Text>
        <Text style={styles.meta}>{team.className}</Text>
        <Text style={styles.meta}>{team.teamName}</Text>
        <Text style={styles.meta}>{team.memberNames.join("・")}</Text>
        <View style={styles.rule} />
      </View>
      {sections(team).map((s, i) => (
        <SectionView key={`${i}-${s.heading}`} section={s} />
      ))}
      {team.images.length > 0 && (
        <View fixed style={styles.imageLayer}>
          {team.images.map((image, i) => (
            // Buffer をそのまま渡す。{ data, format } の形で渡すと、@react-pdf/layout 5.2.0 の fetchImage が data.toString() を画像のキーにし、
            // @react-pdf/render 4.7.0 の drawImage が 1 回の描画の中で同じキーの画像を使い回すため、末尾近くの 1 バイトだけが違う画像が 1 枚にまとまる（再現はテストにある）。
            // 縮めた JPEG だけを保存している（summary-image.ts）。代替テキストは置かない（5-2-7：属性が正典に無い）。react-pdf の Image は HTML の img ではなく、PDF に alt は載らない。
            // eslint-disable-next-line jsx-a11y/alt-text
            <Image key={i} style={{ position: "absolute", left: image.x, top: image.y, width: image.width, height: image.height, objectFit: "contain" }} src={Buffer.from(image.data)} />
          ))}
        </View>
      )}
      <PageNumber value={pageNumber} />
    </Page>
  );
}

export type RenderedBooklet = {
  pdf: Buffer;
  // 表紙・はじめに・目次・裏表紙を含む。
  pageCount: number;
};

export async function renderSummaryBooklet(teams: BookletTeam[], front: BookletFront): Promise<RenderedBooklet> {
  registerFont();
  // starts[i] は、i 番目のチームの最初のページが、捨てる前の PDF の何ページ目か（1 始まり）。
  const starts = teams.map(() => 0);
  const rendered = await renderToBuffer(
    <Document title="概要集" language="ja">
      <CoverPage front={front} />
      {front.preface.trim() !== "" && <PrefacePage front={front} />}
      <TocPage teams={teams} date={front.date} />
      {teams.map((team, i) => (
        <TeamPage
          key={i}
          team={team}
          pageNumber={i + 1}
          onFirstPage={(pageNumber) => {
            starts[i] = pageNumber;
          }}
        />
      ))}
      <BackCoverPage />
    </Document>,
  );
  // 組んだあとに event loop を 1 回譲る。譲らないと、画像の Buffer の回収が次の生成まで遅れる
  // （開発 PC で測定：譲れば増えない。PR #348 の review thread。サーバーでの測定は H-53 ⑦）。
  await new Promise<void>((resolve) => setImmediate(resolve));
  return keepFirstPages(rendered, starts);
}

// チームより前のページ・各チームの 1 ページ目・裏表紙（最後のページ）だけを残す。
// 目印（TeamPage の marker）が一度も呼ばれず 0 のままなら、どのページを残すか分からないので失敗にする。
async function keepFirstPages(pdf: Buffer, starts: number[]): Promise<RenderedBooklet> {
  if (!starts.every((n, i) => n >= 2 && (i === 0 || n > starts[i - 1]))) throw new Error("概要集のページを数えられなかった");
  const source = await PDFDocument.load(pdf);
  const target = await PDFDocument.create();
  target.setTitle("概要集");
  target.setLanguage("ja");
  const indices = [...Array.from({ length: starts[0] - 1 }, (_, i) => i), ...starts.map((n) => n - 1), source.getPageCount() - 1];
  for (const page of await target.copyPages(source, indices)) target.addPage(page);
  return { pdf: Buffer.from(await target.save()), pageCount: indices.length };
}

// SC-10 のプレビュー：そのチームの 1 ページだけ（目次なし・ページ番号なし。番号は概要集の中の位置で決まるため）。
export async function renderSummaryPreview(team: BookletTeam): Promise<Buffer> {
  registerFont();
  const starts = [0];
  const pdf = await renderToBuffer(
    <Document title="概要のプレビュー" language="ja">
      <TeamPage team={team} pageNumber={null} onFirstPage={(n) => (starts[0] = n)} />
    </Document>,
  );
  const source = await PDFDocument.load(pdf);
  const target = await PDFDocument.create();
  target.setTitle("概要のプレビュー");
  target.setLanguage("ja");
  const [page] = await target.copyPages(source, [0]);
  target.addPage(page);
  return Buffer.from(await target.save());
}
