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
import { FORECAST_DEFAULTS } from "@/utils/forecast";
import { AI_REVIEW_SETTINGS } from "@/utils/forecastAiReview";
import { getAiUsage } from "@/utils/gemini";
import { todayJST } from "@/utils/jst";
import { AI_REVIEW_DECISIONS, isAiReviewDecision } from "@/utils/prompts/A-03";
import { SEND_METHODS, isSendMethod } from "@/utils/purchaseOrderRules";
import { Alert } from "@/components/Alert";
import { Badge } from "@/components/Badge";
import { EmptyState } from "@/components/EmptyState";
import { LinkButton } from "@/components/LinkButton";
import { TABLE_BODY_ROW, TABLE_HEAD_CELL, TABLE_SCROLL_BOX } from "@/components/tableStyle";
import { RankMark } from "../sales/abc/RankMark";
import { createDraftsAction, runAiReviewAction, runForecastAction } from "./actions";
import { AiReviewForm, DraftCreateForm, ForecastCalcToggle, ForecastRunForm } from "./ForecastForms";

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

// 表の理由は短い言葉にする(くわしい理由は G02。03 EV-01 手順7)
const shortReason = (reason: string): string =>
  reason.includes("在庫が足りています")
    ? "在庫が足りている"
    : reason.includes("C ランク")
      ? "C・予測0"
      : reason.includes("予測の分はある")
        ? "予測の分あり"
        : "発注点以下";

// どの表も同じ列幅(固定の幅。商品名は残りの幅で折り返す)
function SuggestionTable({ rows, runId, selectable }: { rows: SuggestionRow[]; runId: string; selectable: boolean }) {
  return (
    <div className={TABLE_SCROLL_BOX}>
      <table className="w-full table-fixed text-sm">
        <colgroup>
          {selectable && <col className="w-20" />}
          <col className="w-28" />
          <col />
          <col className="w-16" />
          <col className="w-16" />
          <col className="w-16" />
          <col className="w-16" />
          <col className="w-16" />
          <col className="w-28" />
          <col className="w-56" />
        </colgroup>
        <thead className="text-left">
          <tr>
            {selectable && <th className={TABLE_HEAD_CELL}>選ぶ</th>}
            <th className={TABLE_HEAD_CELL}>コード</th>
            <th className={TABLE_HEAD_CELL}>商品名</th>
            <th className={TABLE_HEAD_CELL}>ランク</th>
            <th className={`${TABLE_HEAD_CELL} text-right`}>在庫</th>
            <th className={`${TABLE_HEAD_CELL} text-right`}>発注残</th>
            <th className={`${TABLE_HEAD_CELL} text-right`}>発注点</th>
            <th className={`${TABLE_HEAD_CELL} text-right`}>提案数</th>
            <th className={TABLE_HEAD_CELL}>理由</th>
            <th className={TABLE_HEAD_CELL}>AIの判断</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const muted = r.suggestedQty === 0;
            return (
              <tr key={r.id} className={`${TABLE_BODY_ROW} align-top ${muted ? "text-ink-muted" : ""}`}>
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
                <td className="px-3 py-2 break-all tabular-nums">{r.productCode}</td>
                <td className="px-3 py-2 break-words">
                  <Link href={`/admin/forecast/${runId}/products/${r.productId}`} className="font-bold text-primary hover:underline">
                    {r.productName}
                  </Link>
                </td>
                <td className="px-3 py-2">{r.abcRank ? <RankMark rank={r.abcRank} size={20} /> : "−"}</td>
                <td className="px-3 py-2 text-right tabular-nums">{formatQuantity(r.onHandQty)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{formatQuantity(r.onOrderQty)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{formatQuantity(r.reorderPoint)}</td>
                <td className="px-3 py-2 text-right font-bold tabular-nums">{formatQuantity(r.suggestedQty)}</td>
                <td className="px-3 py-2 text-xs" title={r.reason}>
                  {shortReason(r.reason)}
                  {r.tooMany && (
                    <span className="mt-1 block">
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

// G01 予測と発注の提案(A-03 EV-01。2026-12-22 に 02 の「G01 の見直し（2026-12-22）」の形にした)
export default async function ForecastPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  // 手順1
  await requireAccess("sales", "/admin/forecast");
  const today = todayJST();
  const str = (k: string) => (typeof params[k] === "string" ? (params[k] as string) : null);
  const tabParam = str("tab") ?? "";
  const tab: SuggestionTab = TABS.some((t) => t.key === tabParam) ? (tabParam as SuggestionTab) : "purchase";
  // 手順7 提案0の商品も出すか(?zero=1)
  const includeZero = str("zero") === "1";

  // 手順2・3 予測する期間・使うデータ・CH-01 の警告
  const prereq = await checkForecastPrereq(today);
  // 手順4・5 最新の回と提案
  const run = await getLatestForecastRun();
  const allRows = run ? await listSuggestions(run.id, tab, today, includeZero) : [];
  const counts = run ? await countSuggestionsByTab(run.id) : { production: 0, no_supplier: 0 };
  // 手順6 AIの残り回数(回数は全機能で共有)
  const usage = await getAiUsage();
  const review = run?.summary.aiReview ?? null;

  const calculated = str("calculated");
  const reviewed = str("reviewed");

  // AIの判断での絞り込み(提案数1以上の商品だけが対象。「すべて」のときは絞らない)
  const aiParam = str("ai") ?? "";
  const aiFilter: AiFilter = aiParam === "none" || isAiReviewDecision(aiParam) ? aiParam : "";
  const rows = aiFilter
    ? allRows.filter((r) => r.suggestedQty > 0 && (aiFilter === "none" ? !r.aiDecision : r.aiDecision === aiFilter))
    : allRows;
  const hrefOf = (o: { tab?: SuggestionTab; ai?: AiFilter; zero?: boolean }) => {
    const u = new URLSearchParams({ tab: o.tab ?? tab });
    const ai = o.ai === undefined ? aiFilter : o.ai;
    if (ai) u.set("ai", ai);
    if (o.zero ?? includeZero) u.set("zero", "1");
    return `/admin/forecast?${u}`;
  };

  // 提案のまとめ(そのタブの、AIの絞り込み前の提案数1以上)
  const positive = allRows.filter((r) => r.suggestedQty > 0);
  const amountOf = (list: SuggestionRow[]) => list.reduce((s, r) => s + r.suggestedQty * (r.costPrice ?? 0), 0);
  const aiCount = (k: keyof typeof AI_REVIEW_DECISIONS | null) => positive.filter((r) => r.aiDecision === k).length;

  // 仕入先ごとにまとめ、提案の金額の多い順に並べる(同じなら仕入先名の順)
  const groupMap = new Map<string, SuggestionRow[]>();
  for (const r of rows) groupMap.set(r.supplierId ?? "", [...(groupMap.get(r.supplierId ?? "") ?? []), r]);
  const groups = [...groupMap.entries()].sort(
    ([, a], [, b]) => amountOf(b) - amountOf(a) || (a[0].supplierName ?? "").localeCompare(b[0].supplierName ?? "", "ja")
  );
  const canSubmit = tab === "purchase" && rows.some((r) => r.suggestedQty > 0 && !r.orderNo);

  const lastRunText = run
    ? `最後の計算: ${formatDateTime(run.createdAt)}（毎朝、新しい売上・在庫が取り込まれていれば自動で計算します）`
    : "まだ予測を計算していません";

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col items-start gap-2.5">
        <div className="flex items-center gap-3">
          <span className="h-7 w-1.5 rounded-sm bg-accent" aria-hidden="true" />
          <h1 className="text-2xl font-bold">予測と発注の提案</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <LinkButton href="/admin/forecast/festivals">祭礼カレンダー</LinkButton>
          <LinkButton href="/admin/purchase-orders">発注の一覧</LinkButton>
        </div>
      </div>

      {/* 計算はたたむ(予測は毎朝自動で動く)。誤りがあるとき・まだ計算していないときは開いておく */}
      <ForecastCalcToggle lastRunText={lastRunText} defaultOpen={!run || prereq.errors.length > 0}>
        <p className="text-sm">
          予測する期間 {FORECAST_DEFAULTS.weeks}週（{formatDate(prereq.start)}〜{formatDate(prereq.end)}）
        </p>
        <p className="text-sm text-ink-muted">
          使うデータ: 売上 {prereq.salesFirst && prereq.salesLast ? `${formatDate(prereq.salesFirst)}〜${formatDate(prereq.salesLast)}` : "なし"} / 在庫{" "}
          {prereq.inventoryAsOf ? `${formatDateTime(prereq.inventoryAsOf)} 取り込み` : "なし"}
        </p>
        <p className="text-xs text-ink-muted">
          予測と実績のずれは、次の計算で自動で補正します（直近8週の実績÷予測。0.7〜1.3倍）。発注が要りそうな商品があれば、タスクでお知らせします。
        </p>
        <ForecastRunForm action={runForecastAction} disabled={prereq.errors.length > 0} />
      </ForecastCalcToggle>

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

      {!run ? (
        <EmptyState message="まだ予測を計算していません。「予測を計算する」を押してください。" />
      ) : (
        <>
          {/* 提案のまとめ(数字のタイル)と AI の小さなカード */}
          <div className="flex flex-wrap gap-3">
            <Stat label="発注の提案" value={`${formatQuantity(positive.length)}品`} sub={`${formatQuantity(run.summary.products ?? 0)}商品を計算`} />
            <Stat label="金額（税抜）" value={formatYen(amountOf(positive), "excluded")} sub="提案数 × 原価" />
            <Stat
              label="AIの判断"
              value={`今週発注 ${formatQuantity(aiCount("order"))}`}
              sub={`${AI_REVIEW_DECISIONS.defer} ${formatQuantity(aiCount("defer"))}・${AI_REVIEW_DECISIONS.reduce} ${formatQuantity(aiCount("reduce"))}・未判定 ${formatQuantity(aiCount(null))}`}
              ai
            />
            {/* AIによる見直し(A-03 01 13章、03 EV-17) */}
            <section className="flex min-w-[260px] flex-[1.4_1_0] flex-col gap-1.5 rounded-lg border border-[#CDBEEB] bg-ai-soft px-4 py-3">
              <h2 className="text-xs font-bold text-ai">
                <span aria-hidden="true">✦</span> AIによる見直し
              </h2>
              <p className="text-xs leading-relaxed">
                提案を「{AI_REVIEW_DECISIONS.order}・{AI_REVIEW_DECISIONS.defer}・{AI_REVIEW_DECISIONS.reduce}」に分けます（数量は変えません）。毎週月曜の朝に自動。
                {review ? `前回: ${formatDateTime(review.at)}${review.stopped ? `（${review.stopped}）` : ""}` : "この回はまだ見直していません。"}
              </p>
              <p className="text-xs text-ink-muted">
                {usage.state === "stopped"
                  ? "AIは今は使えません（回数の上限・設定など）。"
                  : `AIの残り: 本日あと${usage.remaining}回（問い合わせと共有。${AI_REVIEW_SETTINGS.reserveCalls}回以下のときは見直しません）`}
              </p>
              <AiReviewForm action={runAiReviewAction} disabled={usage.state === "stopped"} />
            </section>
          </div>

          {/* 主役のカード: 発注の提案 */}
          <section className="overflow-hidden rounded-lg border border-line bg-surface">
            <h2 className="flex flex-wrap items-center justify-between gap-2 bg-primary px-5 py-3 font-bold text-white">
              <span>発注の提案</span>
              <span className="text-xs font-normal opacity-90">{includeZero ? "提案0の商品も出しています" : "提案数1以上の商品だけ"}</span>
            </h2>
            <nav className="flex flex-wrap gap-1 border-b border-line px-3" aria-label="表示する提案">
              {TABS.map((t) => {
                const n = t.key === "production" ? counts.production : t.key === "no_supplier" ? counts.no_supplier : null;
                const current = tab === t.key;
                return (
                  <Link
                    key={t.key}
                    href={hrefOf({ tab: t.key, ai: "" })}
                    aria-current={current ? "page" : undefined}
                    className={`-mb-px inline-flex min-h-11 items-center border-b-[3px] px-5 font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                      current ? "border-primary text-primary" : "border-transparent text-ink-muted hover:text-ink"
                    }`}
                  >
                    {n !== null ? `${t.label}（${formatQuantity(n)}）` : t.label}
                  </Link>
                );
              })}
            </nav>
            <div className="flex flex-col gap-3 p-5">
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-sm font-bold text-ai">AIの判断</span>
                <nav className="inline-flex overflow-hidden rounded-md border border-line-strong text-sm" aria-label="AIの判断で絞り込む">
                  {AI_FILTERS.map((f, i) => (
                    <Link
                      key={f.key || "all"}
                      href={hrefOf({ ai: f.key })}
                      aria-current={aiFilter === f.key ? "true" : undefined}
                      className={`inline-flex min-h-9 items-center px-3 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary ${
                        i > 0 ? "border-l border-line-strong" : ""
                      } ${aiFilter === f.key ? "bg-ai font-bold text-white" : "bg-surface text-ink hover:bg-canvas"}`}
                    >
                      {f.label}
                    </Link>
                  ))}
                </nav>
                <Link
                  href={hrefOf({ zero: !includeZero })}
                  role="checkbox"
                  aria-checked={includeZero}
                  className="ml-auto inline-flex items-center gap-2 text-sm hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                >
                  <span
                    className={`inline-flex size-4 items-center justify-center rounded-sm border-2 text-[11px] leading-none ${
                      includeZero ? "border-primary bg-primary text-white" : "border-line-strong bg-surface"
                    }`}
                    aria-hidden="true"
                  >
                    {includeZero ? "✓" : ""}
                  </span>
                  提案0の商品も出す
                </Link>
              </div>
              {aiFilter && tab === "purchase" && (
                <p className="text-xs text-ink-muted">※絞り込んでいる間は、表に出ている商品だけが発注の下書きの対象です。</p>
              )}

              {rows.length === 0 ? (
                <EmptyState message={aiFilter ? "この判断の商品はありません。" : "この区分の提案はありません。"} />
              ) : tab === "purchase" ? (
                <DraftCreateForm action={createDraftsAction} canSubmit={canSubmit}>
                  {groups.map(([supplierId, list]) => {
                    const head = list[0];
                    const method = head.supplierOrderMethod && isSendMethod(head.supplierOrderMethod) ? SEND_METHODS[head.supplierOrderMethod] : null;
                    const lead = head.supplierLeadTime !== null ? `${head.supplierLeadTime}日` : `${FORECAST_DEFAULTS.defaultLeadTimeDays}日（既定）`;
                    return (
                      <details key={supplierId} open className="group flex flex-col gap-2">
                        <summary className="flex cursor-pointer list-none flex-wrap items-center gap-2.5 rounded-lg border border-line bg-canvas px-3 py-2.5 [&::-webkit-details-marker]:hidden">
                          <span className="text-xs group-open:rotate-90" aria-hidden="true">
                            ▶
                          </span>
                          <span className="font-bold">{head.supplierName ?? "（仕入先なし）"}</span>
                          <span className="text-xs text-ink-muted">
                            リードタイム {lead}
                            {method ? `・${method}` : ""}
                          </span>
                          <span className="ml-auto text-sm tabular-nums">
                            提案 <b>{formatQuantity(list.filter((r) => r.suggestedQty > 0).length)}</b>品　<b>{formatYen(amountOf(list), "excluded")}</b>
                          </span>
                        </summary>
                        <div className="mt-2">
                          <SuggestionTable rows={list} runId={run.id} selectable />
                        </div>
                      </details>
                    );
                  })}
                </DraftCreateForm>
              ) : (
                <SuggestionTable rows={rows} runId={run.id} selectable={false} />
              )}
              <p className="text-xs text-ink-muted">商品名を押すと、予測の詳細（判断の理由）を開きます。理由の上にマウスを乗せると、くわしい理由が出ます。</p>
            </div>
          </section>

          {(run.summary.unlinkedSalesCodes ?? 0) > 0 && (
            <p className="rounded-md border border-warning-line bg-warning-soft px-3 py-2 text-sm text-warning">
              マスタに無い商品の売上 {formatQuantity(run.summary.unlinkedSalesCodes ?? 0)}件は、予測に入っていません。
            </p>
          )}
        </>
      )}
    </div>
  );
}

// 提案のまとめの数字のタイル
function Stat({ label, value, sub, ai = false }: { label: string; value: string; sub: string; ai?: boolean }) {
  return (
    <div className="flex min-w-[180px] flex-1 flex-col gap-0.5 rounded-lg border border-line bg-surface px-4 py-3">
      <span className={`text-xs ${ai ? "font-bold text-ai" : "text-ink-muted"}`}>{label}</span>
      <span className={`text-[22px] font-bold tabular-nums ${ai ? "text-ai" : ""}`}>{value}</span>
      <span className="text-xs text-ink-muted">{sub}</span>
    </div>
  );
}
