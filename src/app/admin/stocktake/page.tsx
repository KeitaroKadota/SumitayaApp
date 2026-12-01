import { requireAccess } from "@/utils/auth";
import { formatDate, formatDateTime, formatQuantity } from "@/utils/format";
import { STOCKTAKE_ADMIN_URL, STOCKTAKE_STATUS_LABELS, getLatestRound, weekStartOf } from "@/utils/stocktake";
import { STOCKTAKE_RULES, scoreReasonText } from "@/utils/stocktakeScoring";
import { todayJST } from "@/utils/jst";
import { Alert } from "@/components/Alert";
import { Badge } from "@/components/Badge";
import { EmptyState } from "@/components/EmptyState";
import { SubmitButton } from "@/components/SubmitButton";
import { selectStocktakeAction } from "./actions";

const SELECTED_MESSAGES: Record<string, { tone: "success" | "info" | "error"; text: string }> = {
  already: { tone: "info", text: "今週の対象はもう選んであります。" },
  no_candidates: { tone: "info", text: "数える候補の商品がありません（在庫の取り込みを確かめてください）。" },
  failed: { tone: "error", text: "対象を選べませんでした。時間をおいてもう一度お試しください。" },
};

// G01 循環棚卸の一覧(B-04 02 G01。最小限の版は一番新しい回だけを出す。01 10章)
export default async function StocktakeAdminPage({ searchParams }: PageProps<"/admin/stocktake">) {
  await requireAccess("inventory", STOCKTAKE_ADMIN_URL);
  const { selected } = await searchParams;
  const selectedText = typeof selected === "string" ? selected : "";

  let round: Awaited<ReturnType<typeof getLatestRound>> = null;
  let loadFailed = false;
  try {
    round = await getLatestRound();
  } catch (e) {
    console.error("循環棚卸の一覧を読めませんでした:", e instanceof Error ? e.message : e);
    loadFailed = true;
  }
  const thisWeek = weekStartOf(todayJST());
  const hasThisWeek = round?.roundStart === thisWeek;
  const rows = round?.rows ?? [];
  const counted = rows.filter((r) => r.status !== "planned").length;
  const matched = rows.filter((r) => r.status === "matched").length;
  const adjusted = rows.filter((r) => r.status === "adjusted").length;
  const message = /^\d+$/.test(selectedText)
    ? { tone: "success" as const, text: `今週の対象を ${selectedText} 品選び、担当者にタスクを出しました。` }
    : SELECTED_MESSAGES[selectedText];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold">循環棚卸</h1>
        <form action={selectStocktakeAction}>
          <SubmitButton pendingText="選んでいます…" disabled={hasThisWeek}>
            今週の対象を選ぶ
          </SubmitButton>
        </form>
      </div>
      <p className="text-sm text-ink-muted">
        毎週月曜の朝に、帳簿と実物がずれやすい商品を {STOCKTAKE_RULES.itemsPerRound} 品選び、担当者にタスクで知らせます（過去の差・出荷の多さ・ABC区分・前に数えてからの日数で点数を付けます）。「今週の対象を選ぶ」は、自動で選ばれなかったときの予備です。
      </p>
      {message && <Alert tone={message.tone}>{message.text}</Alert>}
      {loadFailed ? (
        <Alert tone="error">データを読み込めませんでした。時間をおいてもう一度お試しください。</Alert>
      ) : !round ? (
        <EmptyState message="まだ棚卸の対象がありません。" />
      ) : (
        <section className="flex flex-col gap-3 rounded-lg border border-line bg-surface p-5">
          <h2 className="text-lg font-bold">
            {formatDate(round.roundStart)}の週　{formatQuantity(rows.length)}品：数えた {counted}／一致 {matched}／差あり {adjusted}
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-line bg-canvas text-left">
                <tr>
                  <th className="px-3 py-2">商品コード</th>
                  <th className="px-3 py-2">商品名</th>
                  <th className="px-3 py-2 text-right">点</th>
                  <th className="px-3 py-2">選ばれた理由</th>
                  <th className="px-3 py-2 text-right">帳簿</th>
                  <th className="px-3 py-2 text-right">実数</th>
                  <th className="px-3 py-2 text-right">差</th>
                  <th className="px-3 py-2">状態</th>
                  <th className="px-3 py-2">数えた人・日時・メモ</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="border-b border-line align-top last:border-b-0">
                    <td className="px-3 py-2 font-mono">{r.productCode}</td>
                    <td className="px-3 py-2">{r.productName}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{r.score}</td>
                    <td className="px-3 py-2 text-xs text-ink-muted">{scoreReasonText(r.detail)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{r.bookQuantity ?? ""}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{r.countedQuantity ?? ""}</td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {r.difference === null ? "" : r.difference > 0 ? `+${r.difference}` : r.difference}
                    </td>
                    <td className="px-3 py-2">
                      <Badge tone={r.status === "adjusted" ? "warning" : r.status === "matched" ? "success" : "neutral"}>
                        {STOCKTAKE_STATUS_LABELS[r.status]}
                      </Badge>
                    </td>
                    <td className="px-3 py-2 text-xs">
                      {r.countedByName ?? ""}
                      {r.countedAt ? ` ${formatDateTime(r.countedAt)}` : ""}
                      {r.note ? <div className="text-ink-muted">{r.note}</div> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {adjusted > 0 && <p className="text-sm text-ink-muted">※ 差ありの商品は、CROSS MALL の画面で在庫を直してください。</p>}
        </section>
      )}
    </div>
  );
}
