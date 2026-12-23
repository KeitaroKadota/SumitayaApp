import { requireAccess } from "@/utils/auth";
import { formatDate, formatDateShort, formatDateTime, formatQuantity } from "@/utils/format";
import {
  STOCKTAKE_ADMIN_URL,
  STOCKTAKE_STATUS_LABELS,
  countNeverCounted,
  getLatestRound,
  weekStartOf,
} from "@/utils/stocktake";
import { STOCKTAKE_RULES, scoreReasonText, type ScoreDetail } from "@/utils/stocktakeScoring";
import { todayJST } from "@/utils/jst";
import { addDays } from "@/utils/holidays";
import { Alert } from "@/components/Alert";
import { Badge } from "@/components/Badge";
import { EmptyState } from "@/components/EmptyState";
import { LinkButton } from "@/components/LinkButton";
import { SubmitButton } from "@/components/SubmitButton";
import { TABLE_BODY_ROW, TABLE_HEAD_CELL, TABLE_SCROLL_BOX } from "@/components/tableStyle";
import { selectStocktakeAction } from "./actions";

const SELECTED_MESSAGES: Record<string, { tone: "success" | "info" | "error"; text: string }> = {
  already: { tone: "info", text: "今週の対象はもう選んであります。" },
  no_candidates: { tone: "info", text: "数える候補の商品がありません（在庫の取り込みを確かめてください）。" },
  failed: { tone: "error", text: "対象を選べませんでした。時間をおいてもう一度お試しください。" },
};

// 点の内訳(色: ずれやすさ 赤・動き 藍・大事さ 淡い藍・久しぶり 黄)。最大の点は STOCKTAKE_RULES
const R = STOCKTAKE_RULES;
const PARTS: { key: "diff" | "movement" | "rank" | "idle"; label: string; max: number; color: string }[] = [
  { key: "diff", label: "ずれやすさ", max: R.maxDiff, color: "bg-danger" },
  { key: "movement", label: "動きの多さ", max: R.maxMovement, color: "bg-primary" },
  { key: "rank", label: "大事さ（ABC）", max: R.rankPoints.A, color: "bg-[#6C8CC4]" },
  { key: "idle", label: "久しぶり", max: R.maxIdle, color: "bg-warning" },
];
const MAX_TOTAL = PARTS.reduce((s, p) => s + p.max, 0);

function ScoreBar({ d }: { d: ScoreDetail }) {
  return (
    <div
      className="flex h-2.5 w-36 gap-px overflow-hidden rounded-sm bg-[#EEEDEA]"
      role="img"
      aria-label={PARTS.map((p) => `${p.label} ${Math.round(d[p.key])}点`).join("、")}
    >
      {PARTS.map((p) => (d[p.key] > 0 ? <span key={p.key} className={p.color} style={{ width: `${(d[p.key] / MAX_TOTAL) * 100}%` }} /> : null))}
    </div>
  );
}

const signed = (n: number) => (n > 0 ? `+${formatQuantity(n)}` : formatQuantity(n));

// G01 循環棚卸の一覧(B-04 02 G01。最小限の版は一番新しい回だけを出す。01 10章)
// 2026-12-23 G01 の見直し(案2): タイル4つ、左に藍の帯のカード(点の内訳の帯つきの表)、右に差ありと選び方
export default async function StocktakeAdminPage({ searchParams }: PageProps<"/admin/stocktake">) {
  await requireAccess("inventory", STOCKTAKE_ADMIN_URL);
  const { selected } = await searchParams;
  const selectedText = typeof selected === "string" ? selected : "";

  let round: Awaited<ReturnType<typeof getLatestRound>> = null;
  let never: { never: number; total: number } | null = null;
  let loadFailed = false;
  try {
    [round, never] = await Promise.all([getLatestRound(), countNeverCounted()]);
  } catch (e) {
    console.error("循環棚卸の一覧を読めませんでした:", e instanceof Error ? e.message : e);
    loadFailed = true;
  }
  const thisWeek = weekStartOf(todayJST());
  const hasThisWeek = round?.roundStart === thisWeek;
  const rows = round?.rows ?? [];
  const counted = rows.filter((r) => r.status !== "planned").length;
  const matched = rows.filter((r) => r.status === "matched").length;
  const adjustedRows = rows.filter((r) => r.status === "adjusted");
  const message = /^\d+$/.test(selectedText)
    ? { tone: "success" as const, text: `今週の対象を ${selectedText} 品選び、担当者にタスクを出しました。` }
    : SELECTED_MESSAGES[selectedText];
  const due = round ? addDays(round.roundStart, R.dueOffsetDays) : null;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col items-start gap-2.5">
        <div className="flex items-center gap-3">
          <span className="h-7 w-1.5 rounded-sm bg-accent" aria-hidden="true" />
          <h1 className="text-2xl font-bold">循環棚卸</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <form action={selectStocktakeAction}>
            <SubmitButton variant="secondary" pendingText="選んでいます…" disabled={hasThisWeek}>
              {hasThisWeek ? "今週の対象を選ぶ（選び済み）" : "今週の対象を選ぶ"}
            </SubmitButton>
          </form>
          <LinkButton href="/admin/inventory">在庫の一覧へ</LinkButton>
          <span className="text-xs text-ink-muted">
            毎週月曜の朝に、ずれやすい商品を {R.itemsPerRound} 品選び、担当者にタスクで知らせます。「今週の対象を選ぶ」は、自動で選ばれなかったときの予備です
          </span>
        </div>
      </div>
      {message && <Alert tone={message.tone}>{message.text}</Alert>}

      {loadFailed ? (
        <Alert tone="error">データを読み込めませんでした。時間をおいてもう一度お試しください。</Alert>
      ) : !round ? (
        <EmptyState message="まだ棚卸の対象がありません。" />
      ) : (
        <>
          {/* タイル */}
          <div className="flex flex-wrap gap-3">
            <Stat
              label={`${formatDateShort(round.roundStart)}の週の対象`}
              value={`${formatQuantity(rows.length)}品`}
              sub={hasThisWeek ? `期限 ${due ? formatDateShort(due) : "−"}` : "今週の分はまだ選んでいません"}
            />
            <Stat
              label="数えた"
              value={`${formatQuantity(counted)} / ${formatQuantity(rows.length)}品`}
              sub={counted < rows.length ? `残り ${formatQuantity(rows.length - counted)}品` : "全部数え終わりました"}
              tone={counted < rows.length ? "warning" : "success"}
            />
            <Stat
              label="差あり"
              value={`${formatQuantity(adjustedRows.length)}品`}
              sub={adjustedRows.length > 0 ? "CROSS MALL で直してください" : `一致 ${formatQuantity(matched)}品`}
              tone={adjustedRows.length > 0 ? "warning" : ""}
            />
            <Stat
              label="一度も数えていない商品"
              value={never ? `${formatQuantity(never.never)}品` : "−"}
              sub={never ? `ネットの在庫 全${formatQuantity(never.total)}品のうち` : ""}
            />
          </div>

          <div className="flex flex-wrap items-start gap-4">
            {/* 主役: 対象の表 */}
            <section className="min-w-0 flex-[999_1_560px] overflow-hidden rounded-lg border border-line bg-surface">
              <h2 className="flex flex-wrap items-center justify-between gap-2 bg-primary px-5 py-3 font-bold text-white">
                <span>
                  {formatDate(round.roundStart)}の週　{formatQuantity(rows.length)}品
                </span>
                <span className="text-xs font-normal opacity-90">点の高い順</span>
              </h2>
              <div className="flex flex-col gap-3 p-5">
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-muted">
                  {PARTS.map((p) => (
                    <span key={p.key} className="inline-flex items-center gap-1.5">
                      <span className={`inline-block size-2.5 rounded-sm ${p.color}`} aria-hidden="true" />
                      {p.label}（最大{p.max}点）
                    </span>
                  ))}
                </div>
                <div className={TABLE_SCROLL_BOX}>
                  <table className="w-full text-sm">
                    <thead className="text-left whitespace-nowrap">
                      <tr>
                        <th className={TABLE_HEAD_CELL}>商品コード</th>
                        <th className={TABLE_HEAD_CELL}>商品名・選ばれた理由</th>
                        <th className={`${TABLE_HEAD_CELL} text-right`}>点</th>
                        <th className={TABLE_HEAD_CELL}>点の内訳</th>
                        <th className={`${TABLE_HEAD_CELL} text-right`}>帳簿</th>
                        <th className={`${TABLE_HEAD_CELL} text-right`}>実数</th>
                        <th className={`${TABLE_HEAD_CELL} text-right`}>差</th>
                        <th className={TABLE_HEAD_CELL}>状態</th>
                        <th className={TABLE_HEAD_CELL}>数えた人・日時</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((r) => (
                        <tr key={r.id} className={`${TABLE_BODY_ROW} align-top`}>
                          <td className="px-3 py-2 tabular-nums">{r.productCode}</td>
                          <td className="px-3 py-2">
                            {r.productName}
                            <span className="block text-xs text-ink-muted">{scoreReasonText(r.detail)}</span>
                          </td>
                          <td className="px-3 py-2 text-right font-bold tabular-nums">{r.score}</td>
                          <td className="px-3 py-2 pt-3">
                            <ScoreBar d={r.detail} />
                          </td>
                          <td className={`px-3 py-2 text-right tabular-nums ${(r.bookQuantity ?? 0) < 0 ? "font-bold text-danger" : ""}`}>
                            {r.bookQuantity === null ? "" : formatQuantity(r.bookQuantity)}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums">{r.countedQuantity === null ? "" : formatQuantity(r.countedQuantity)}</td>
                          <td className={`px-3 py-2 text-right tabular-nums ${r.difference ? "font-bold text-danger" : ""}`}>
                            {r.difference === null ? "" : signed(r.difference)}
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap">
                            <Badge tone={r.status === "adjusted" ? "warning" : r.status === "matched" ? "success" : "neutral"}>
                              {STOCKTAKE_STATUS_LABELS[r.status]}
                            </Badge>
                          </td>
                          <td className="min-w-32 px-3 py-2 text-xs">
                            {r.countedByName ?? ""}
                            {r.countedAt ? ` ${formatDateTime(r.countedAt)}` : ""}
                            {r.note ? <div className="text-ink-muted">{r.note}</div> : null}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="text-xs text-ink-muted">帳簿・実数・差は、数えたときに入ります（数える人には帳簿の数を見せません）。</p>
              </div>
            </section>

            {/* 脇: 差あり・選び方 */}
            <aside className="flex min-w-0 flex-[1_1_320px] flex-col gap-3.5 lg:max-w-[360px]">
              {adjustedRows.length > 0 ? (
                <section className="flex flex-col gap-2 rounded-lg border border-warning-line bg-warning-soft p-4 text-sm">
                  <h2 className="font-bold text-warning">差あり {formatQuantity(adjustedRows.length)}品 — CROSS MALL で直す</h2>
                  <ul className="flex flex-col gap-1.5">
                    {adjustedRows.map((r) => (
                      <li key={r.id} className="tabular-nums">
                        {r.productName}（{r.productCode}）
                        <span className="block text-xs">
                          帳簿 {formatQuantity(r.bookQuantity ?? 0)} → 実数 {formatQuantity(r.countedQuantity ?? 0)}（{signed(r.difference ?? 0)}）
                        </span>
                      </li>
                    ))}
                  </ul>
                  <p className="text-xs text-ink-muted">このシステムから CROSS MALL の在庫は直せません。CROSS MALL の画面で実数に直してください。</p>
                </section>
              ) : (
                <section className="flex flex-col gap-1.5 rounded-lg border border-line bg-surface p-4 text-sm">
                  <h2 className="font-bold">差あり</h2>
                  <p className="text-ink-muted">{counted > 0 ? "今のところ、差のある商品はありません。" : "数えた結果が入ると、差のある商品がここに出ます。"}</p>
                </section>
              )}
              <section className="flex flex-col gap-2 rounded-lg border border-line bg-surface p-4 text-sm">
                <h2 className="font-bold">選び方（点数）</h2>
                <ul className="flex flex-col gap-1.5">
                  {PARTS.map((p) => (
                    <li key={p.key} className="flex items-center gap-2">
                      <span className={`inline-block size-2.5 rounded-sm ${p.color}`} aria-hidden="true" />
                      <span className="flex-1">{p.label}</span>
                      <b className="tabular-nums">最大{p.max}点</b>
                    </li>
                  ))}
                </ul>
                <p className="text-xs text-ink-muted">
                  ずれやすさは過去の棚卸の差、動きの多さは直近{R.movementDays}日の出荷の回数、大事さは ABC区分（A {R.rankPoints.A}・B {R.rankPoints.B}・C{" "}
                  {R.rankPoints.C}・区分なし {R.rankPoints.none}）、久しぶりは前に数えてからの日数です。ずれやすさは、数えた結果がたまるほど効きます。直近
                  {R.recentCountedDays}日に数えた商品は選びません。
                </p>
              </section>
            </aside>
          </div>
        </>
      )}
    </div>
  );
}

// 数字のタイル
function Stat({ label, value, sub, tone = "" }: { label: string; value: string; sub: string; tone?: "warning" | "success" | "" }) {
  const box = tone === "warning" ? "border-warning-line bg-warning-soft" : tone === "success" ? "border-success bg-success-soft" : "border-line bg-surface";
  const ink = tone === "warning" ? "text-warning" : tone === "success" ? "text-success" : "";
  return (
    <div className={`flex min-w-[200px] flex-1 flex-col gap-0.5 rounded-lg border px-4 py-3 ${box}`}>
      <span className={`text-xs ${tone ? `font-bold ${ink}` : "text-ink-muted"}`}>{label}</span>
      <span className={`text-[22px] font-bold tabular-nums ${ink}`}>{value}</span>
      <span className="text-xs text-ink-muted">{sub}</span>
    </div>
  );
}
