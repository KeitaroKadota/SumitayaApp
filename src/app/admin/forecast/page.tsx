import Link from "next/link";
import { requireAccess } from "@/utils/auth";
import {
  checkForecastPrereq,
  countSuggestionsByTab,
  getLatestForecastRun,
  listSuggestions,
  type SuggestionRow,
  type SuggestionTab,
} from "@/utils/forecastServer";
import { formatDate, formatDateTime, formatQuantity, formatYen } from "@/utils/format";
import { AI_REVIEW_SETTINGS } from "@/utils/forecastAiReview";
import { getAiUsage } from "@/utils/gemini";
import { todayJST } from "@/utils/jst";
import { AI_REVIEW_DECISIONS, isAiReviewDecision } from "@/utils/prompts/A-03";
import { SEND_METHODS, isSendMethod } from "@/utils/purchaseOrderRules";
import { AiBadge } from "@/components/AiDraft";
import { AiUsageNotice } from "@/components/AiUsageNotice";
import { Alert } from "@/components/Alert";
import { Badge } from "@/components/Badge";
import { EmptyState } from "@/components/EmptyState";
import { LinkButton } from "@/components/LinkButton";
import { createDraftsAction, runAiReviewAction, runForecastAction } from "./actions";
import { AiReviewForm, DraftCreateForm, ForecastRunForm } from "./ForecastForms";

// 予測の計算は数十秒かかることがある(A-03 7章「maxDuration を設定」)。AIの見直し(EV-17)も同じ上限の中で動く
export const maxDuration = 300;

const TABS: { key: SuggestionTab; label: string }[] = [
  { key: "purchase", label: "仕入先ごと" },
  { key: "production", label: "工場で作る候補" },
  { key: "no_supplier", label: "仕入先が未登録" },
  { key: "all", label: "すべての商品" },
];

// AIの判断での絞り込み(A-03 02 G01。none は AI未判定)
type AiFilter = "" | keyof typeof AI_REVIEW_DECISIONS | "none";
const AI_FILTERS: { key: AiFilter; label: string }[] = [
  { key: "", label: "すべて" },
  { key: "order", label: AI_REVIEW_DECISIONS.order },
  { key: "defer", label: AI_REVIEW_DECISIONS.defer },
  { key: "reduce", label: AI_REVIEW_DECISIONS.reduce },
  { key: "none", label: "未判定" },
];

// AIの判断の印(紫の AI の色。未判定は灰色。提案数0の行は出さない)
function AiDecisionCell({ row }: { row: SuggestionRow }) {
  if (row.suggestedQty === 0) return <span className="text-ink-muted">−</span>;
  if (!row.aiDecision) return <Badge tone="neutral">未判定</Badge>;
  return (
    <div className="flex flex-col gap-1">
      <span>
        <Badge tone="ai">
          <span aria-hidden="true">✦</span>
          {AI_REVIEW_DECISIONS[row.aiDecision]}
        </Badge>
      </span>
      {row.aiReason && <span className="text-xs text-ai">{row.aiReason}</span>}
    </div>
  );
}

function SuggestionTable({ rows, runId, selectable }: { rows: SuggestionRow[]; runId: string; selectable: boolean }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-line bg-surface">
      <table className="w-full text-sm">
        <thead className="border-b border-line bg-canvas text-left">
          <tr>
            {selectable && <th className="px-3 py-2">選ぶ</th>}
            <th className="px-3 py-2">コード</th>
            <th className="px-3 py-2">商品名</th>
            <th className="px-3 py-2">ランク</th>
            <th className="px-3 py-2 text-right">在庫</th>
            <th className="px-3 py-2 text-right">発注残</th>
            <th className="px-3 py-2 text-right">発注点</th>
            <th className="px-3 py-2 text-right">提案数</th>
            <th className="px-3 py-2">理由</th>
            <th className="min-w-48 px-3 py-2">AIの判断</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const muted = r.suggestedQty === 0;
            return (
              <tr key={r.id} className={`border-b border-line last:border-b-0 align-top ${muted ? "text-ink-muted" : ""}`}>
                {selectable && (
                  <td className="px-3 py-2">
                    {r.orderNo ? (
                      <span className="text-xs">下書き {r.orderNo}</span>
                    ) : (
                      <input
                        type="checkbox"
                        name="sid"
                        value={r.id}
                        defaultChecked={r.suggestedQty > 0}
                        disabled={r.suggestedQty === 0}
                        aria-label={`${r.productCode} を選ぶ`}
                        className="size-5 accent-primary"
                      />
                    )}
                  </td>
                )}
                <td className="px-3 py-2 tabular-nums">{r.productCode}</td>
                <td className="px-3 py-2">
                  <Link href={`/admin/forecast/${runId}/products/${r.productId}`} className="font-bold text-primary hover:underline">
                    {r.productName}
                  </Link>
                </td>
                <td className="px-3 py-2">{r.abcRank ?? "−"}</td>
                <td className="px-3 py-2 text-right tabular-nums">{formatQuantity(r.onHandQty)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{formatQuantity(r.onOrderQty)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{formatQuantity(r.reorderPoint)}</td>
                <td className="px-3 py-2 text-right font-bold tabular-nums">{formatQuantity(r.suggestedQty)}</td>
                <td className="px-3 py-2 text-xs">
                  {r.reason}
                  {r.tooMany && (
                    <span className="ml-1">
                      <Badge tone="warning">多すぎるかもしれません</Badge>
                    </span>
                  )}
                </td>
                <td className="px-3 py-2">
                  <AiDecisionCell row={r} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// G01 予測と発注の提案(A-03 EV-01)
export default async function ForecastPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  // 手順1
  await requireAccess("sales", "/admin/forecast");
  const today = todayJST();
  const tabParam = typeof params.tab === "string" ? params.tab : "";
  const tab: SuggestionTab = TABS.some((t) => t.key === tabParam) ? (tabParam as SuggestionTab) : "purchase";

  // 手順2・3 予測する期間・使うデータ・CH-01 の警告
  const prereq = await checkForecastPrereq(today);
  // 手順4・5 最新の回と提案
  const run = await getLatestForecastRun();
  const allRows = run ? await listSuggestions(run.id, tab, today) : [];
  const counts = run ? await countSuggestionsByTab(run.id) : { production: 0, no_supplier: 0 };
  // AIの残り回数(A-03 02 G01 の「AIで見直す」。回数は全機能で共有)
  const usage = await getAiUsage();
  const review = run?.summary.aiReview ?? null;

  const str = (k: string) => (typeof params[k] === "string" ? (params[k] as string) : null);
  const calculated = str("calculated");
  const reviewed = str("reviewed");

  // AIの判断での絞り込み(提案数1以上の商品だけが対象。「すべて」のときは絞らない)
  const aiParam = str("ai") ?? "";
  const aiFilter: AiFilter = aiParam === "none" || isAiReviewDecision(aiParam) ? aiParam : "";
  const rows = aiFilter
    ? allRows.filter((r) => r.suggestedQty > 0 && (aiFilter === "none" ? !r.aiDecision : r.aiDecision === aiFilter))
    : allRows;
  const filterHref = (key: AiFilter) => `/admin/forecast?tab=${tab}${key ? `&ai=${key}` : ""}`;

  // 仕入先ごとにまとめる(仕入先ごとのタブ)
  const groups = new Map<string, SuggestionRow[]>();
  for (const r of rows) groups.set(r.supplierId ?? "", [...(groups.get(r.supplierId ?? "") ?? []), r]);
  const canSubmit = tab === "purchase" && rows.some((r) => r.suggestedQty > 0 && !r.orderNo);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold">予測と発注の提案</h1>
        <div className="flex flex-wrap gap-2">
          <LinkButton href="/admin/forecast/festivals">祭礼カレンダー</LinkButton>
          <LinkButton href="/admin/purchase-orders">発注</LinkButton>
        </div>
      </div>
      {/* 0.5 自動で動くことの説明(A-03 01 12.3) */}
      <p className="text-sm text-ink-muted">
        予測は、毎朝、新しい売上・在庫が取り込まれていれば自動で計算し直します。予測と実績のずれは、次の計算で自動で補正します（直近8週の実績÷予測。0.7〜1.3倍）。発注が要りそうな商品があれば、タスクでお知らせします。
      </p>

      {calculated !== null && (
        <Alert tone="success">
          {formatQuantity(Number(calculated))}商品を計算しました。発注が要る {formatQuantity(Number(str("need")))}・工場で作る候補{" "}
          {formatQuantity(Number(str("production")))}
          {Number(str("failed")) > 0 ? `（計算できなかった商品 ${formatQuantity(Number(str("failed")))}）` : ""}
        </Alert>
      )}
      {reviewed !== null && (
        <Alert tone="success">
          AIで {formatQuantity(Number(reviewed))}品を見直しました。
          {str("reviewStopped") ? "一部の商品は見直せなかったため、AI未判定のままです。" : ""}
        </Alert>
      )}

      <section className="flex flex-col gap-3 rounded-lg border border-line bg-surface p-5">
        <h2 className="text-lg font-bold">計算する</h2>
        <p className="text-sm">
          予測する期間 12週（{formatDate(prereq.start)}〜{formatDate(prereq.end)}）
        </p>
        <p className="text-sm text-ink-muted">
          使うデータ: 売上 {prereq.salesFirst && prereq.salesLast ? `${formatDate(prereq.salesFirst)}〜${formatDate(prereq.salesLast)}` : "なし"} / 在庫{" "}
          {prereq.inventoryAsOf ? `${formatDateTime(prereq.inventoryAsOf)} 取り込み` : "なし"}
        </p>
        {prereq.errors.map((e) => (
          <Alert key={e} tone="error">
            {e}
          </Alert>
        ))}
        {prereq.warnings.map((w) => (
          <Alert key={w} tone="warning">
            {w}
          </Alert>
        ))}
        <ForecastRunForm action={runForecastAction} disabled={prereq.errors.length > 0} />
      </section>

      {!run ? (
        <EmptyState message="まだ予測を計算していません。「予測を計算する」を押してください。" />
      ) : (
        <>
          <p className="text-sm">
            前回の計算: {formatDateTime(run.createdAt)}（{run.createdByName ?? "−"}） 商品 {formatQuantity(run.summary.products ?? 0)} / 発注が要る{" "}
            {formatQuantity(run.summary.needOrder ?? 0)} / 工場で作る候補 {formatQuantity(run.summary.production ?? 0)}
          </p>
          {(run.summary.unlinkedSalesCodes ?? 0) > 0 && (
            <p className="text-sm text-ink-muted">マスタに無い商品の売上 {formatQuantity(run.summary.unlinkedSalesCodes ?? 0)}件は予測に入っていません。</p>
          )}

          {/* AIによる見直し(A-03 01 13章、02 G01、03 EV-17) */}
          <section className="flex flex-col gap-2 rounded-lg border-l-4 border-ai bg-ai-soft p-4">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <AiBadge />
              <h2 className="font-bold">AIによる見直し</h2>
            </div>
            <p className="text-sm">
              提案数が1以上の商品を、AIが売れ方・在庫・祭りの時期から見て「{AI_REVIEW_DECISIONS.order}・{AI_REVIEW_DECISIONS.defer}・
              {AI_REVIEW_DECISIONS.reduce}」に分けます。毎週月曜の朝に自動で見直します。<span className="font-bold">数量は計算のまま変えません</span>
              （「減らす」でも提案数は計算の数です）。発注するかどうかは、内容を確かめてから決めてください。
            </p>
            {review ? (
              <p className="text-sm">
                前回の見直し: {formatDateTime(review.at)}　{AI_REVIEW_DECISIONS.order} {formatQuantity(review.order)} / {AI_REVIEW_DECISIONS.defer}{" "}
                {formatQuantity(review.defer)} / {AI_REVIEW_DECISIONS.reduce} {formatQuantity(review.reduce)} / 未判定 {formatQuantity(review.notJudged)}
                {review.stopped ? `（${review.stopped}）` : ""}
              </p>
            ) : (
              <p className="text-sm text-ink-muted">この予測の回は、まだAIで見直していません。</p>
            )}
            <AiUsageNotice usage={usage} />
            <p className="text-xs text-ink-muted">
              ※AIの回数は問い合わせと共有です。残りが {AI_REVIEW_SETTINGS.reserveCalls}回以下のときは、問い合わせのために残して見直しません。
            </p>
            <AiReviewForm action={runAiReviewAction} disabled={usage.state === "stopped"} />
          </section>

          <nav className="flex flex-wrap gap-2" aria-label="表示する提案">
            {TABS.map((t) => {
              const n = t.key === "production" ? counts.production : t.key === "no_supplier" ? counts.no_supplier : null;
              return (
                <LinkButton key={t.key} href={`/admin/forecast?tab=${t.key}`} variant={tab === t.key ? "primary" : "secondary"}>
                  {n !== null ? `${t.label}（${formatQuantity(n)}）` : t.label}
                </LinkButton>
              );
            })}
          </nav>
          <nav className="flex flex-wrap items-center gap-2" aria-label="AIの判断で絞り込む">
            <span className="text-sm font-bold text-ai">AIの判断:</span>
            {AI_FILTERS.map((f) => (
              <LinkButton key={f.key || "all"} href={filterHref(f.key)} variant={aiFilter === f.key ? "primary" : "secondary"}>
                {f.label}
              </LinkButton>
            ))}
          </nav>
          {aiFilter && tab === "purchase" && (
            <p className="text-xs text-ink-muted">※絞り込んでいる間は、表に出ている商品だけが発注の下書きの対象です。</p>
          )}

          {rows.length === 0 ? (
            <EmptyState message={aiFilter ? "この判断の商品はありません。" : "この区分の提案はありません。"} />
          ) : tab === "purchase" ? (
            <DraftCreateForm action={createDraftsAction} canSubmit={canSubmit}>
              {[...groups.entries()].map(([supplierId, list]) => {
                const head = list[0];
                const amount = list.reduce((s, r) => s + r.suggestedQty * (r.costPrice ?? 0), 0);
                const method = head.supplierOrderMethod && isSendMethod(head.supplierOrderMethod) ? SEND_METHODS[head.supplierOrderMethod] : null;
                return (
                  <details key={supplierId} open className="flex flex-col gap-2">
                    <summary className="cursor-pointer font-bold">
                      {head.supplierName ?? "（仕入先なし）"}（リードタイム {head.supplierLeadTime ?? "−"}日{method ? `・${method}` : ""}） 提案{" "}
                      {formatQuantity(list.filter((r) => r.suggestedQty > 0).length)}品 {formatYen(amount, "excluded")}
                    </summary>
                    <SuggestionTable rows={list} runId={run.id} selectable />
                  </details>
                );
              })}
            </DraftCreateForm>
          ) : (
            <SuggestionTable rows={rows} runId={run.id} selectable={false} />
          )}
          <p className="text-xs text-ink-muted">（商品名をクリックすると、予測の詳細（判断の理由）を開きます）</p>
        </>
      )}
    </div>
  );
}
