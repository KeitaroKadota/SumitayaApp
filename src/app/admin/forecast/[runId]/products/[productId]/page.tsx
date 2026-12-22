import { notFound } from "next/navigation";
import { requireAccess } from "@/utils/auth";
import { FORECAST_DEFAULTS } from "@/utils/forecast";
import { getForecastDetail } from "@/utils/forecastServer";
import { formatDateShort, formatDateTime, formatQuantity } from "@/utils/format";
import { AI_REVIEW_DECISIONS } from "@/utils/prompts/A-03";
import { AiBadge } from "@/components/AiDraft";
import { Alert } from "@/components/Alert";
import { Badge } from "@/components/Badge";
import { LinkButton } from "@/components/LinkButton";
import { TABLE_BODY_ROW, TABLE_HEAD_CELL, TABLE_SCROLL_BOX } from "@/components/tableStyle";
import { RankMark } from "@/app/admin/sales/abc/RankMark";
import { ForecastWeeksChart } from "./ForecastWeeksChart";

const BASIS: Record<string, string> = { product: "この商品で計算", category: "同じ分類の商品で計算", store: "店全体で計算" };
const DESTINATION: Record<string, string> = { purchase: "仕入先へ発注", production: "工場で作る候補", no_supplier: "仕入先が未登録" };
const PILL = "rounded-full px-2.5 py-0.5 text-xs font-bold";

// G02 商品ごとの予測の詳細(判断の理由)(A-03 EV-04)。2026-12-22 案2: 左に週ごとの予測、右に判断
export default async function ForecastDetailPage({ params }: { params: Promise<{ runId: string; productId: string }> }) {
  const { runId, productId } = await params;
  // 手順1
  await requireAccess("sales", `/admin/forecast/${runId}/products/${productId}`);
  // 手順2・3
  const d = await getForecastDetail(runId, productId);
  if (!d) notFound();
  const s = d.suggestion;
  const g = d.weeks[0];
  const range = FORECAST_DEFAULTS.growthRange;
  const clamped = (r: number) => (r === range.max ? "上限" : r === range.min ? "下限" : null);

  // 手順4 「判断」の段(replenishment_suggestions の理由と途中の数から組み立てる)
  type Step = { label: string; expr: string; value: string; hi?: boolean };
  const steps: Step[] = [];
  if (s) {
    const available = s.onHandQty + s.onOrderQty;
    const rank = s.abcRank ?? "B";
    const safetyWeeks = FORECAST_DEFAULTS.safetyWeeks[rank];
    steps.push({ label: "届くまでに売れる数", expr: `リードタイム ${s.leadTimeDays}日 の予測`, value: formatQuantity(s.leadTimeDemand) });
    steps.push({
      label: "安全在庫（余裕の分）",
      expr: `1週あたりの予測 × ${safetyWeeks.toFixed(1)}週（${s.abcRank ? `${s.abcRank}ランク` : "ランク無し＝B"}）`,
      value: formatQuantity(s.safetyStock),
    });
    steps.push({ label: "発注点", expr: `① ${s.leadTimeDemand} ＋ ② ${s.safetyStock}`, value: formatQuantity(s.reorderPoint) });
    steps.push({ label: "使える在庫", expr: `在庫 ${s.onHandQty} ＋ 発注残 ${s.onOrderQty}`, value: formatQuantity(available) });
    steps.push({ label: "発注するか", expr: s.reason, value: s.suggestedQty > 0 ? "する" : "しない", hi: true });
    if (s.suggestedQty > 0)
      steps.push({
        label: "提案数",
        expr:
          `（リードタイム＋次の発注まで ${s.reviewWeeks}週）の予測 ＋ 安全在庫 ${s.safetyStock} − 使える在庫 ${available}` +
          `${s.orderLot && s.orderLot > 1 ? ` → 発注の単位 ${s.orderLot} に切り上げ` : ""}${s.minOrderQty ? `（最低の発注数 ${s.minOrderQty}）` : ""}`,
        value: formatQuantity(s.suggestedQty),
        hi: true,
      });
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col items-start gap-2.5">
        <div className="flex items-center gap-3">
          <span className="h-7 w-1.5 rounded-sm bg-accent" aria-hidden="true" />
          <h1 className="text-2xl font-bold">
            {d.product.name}（{d.product.code}）
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {s?.abcRank && <RankMark rank={s.abcRank} />}
          {s && <span className={`${PILL} bg-primary-soft text-primary`}>{DESTINATION[s.destination]}</span>}
          <span className={`${PILL} bg-[#EEEDEA] text-ink`}>仕入先 {d.supplierName ?? "−"}</span>
          {s && <span className={`${PILL} bg-[#EEEDEA] text-ink`}>リードタイム {s.leadTimeDays}日</span>}
          <span className="text-xs text-ink-muted">{formatDateTime(d.runCreatedAt)} の計算</span>
        </div>
        <LinkButton href="/admin/forecast">予測と発注の提案へ</LinkButton>
      </div>
      {d.tooLargeWeeks.length > 0 && (
        <Alert tone="warning">予測が大きすぎるかもしれません（{d.tooLargeWeeks.map(formatDateShort).join("・")} の週。去年の同じ時期の最大の週の3倍を超えています）</Alert>
      )}

      <div className="flex flex-wrap items-start gap-4">
        {/* 左: 週ごとの予測(グラフ＋表) */}
        <section className="flex-[999_1_560px] overflow-hidden rounded-lg border border-line bg-surface">
          <h2 className="bg-primary px-5 py-3 font-bold text-white">週ごとの予測（{d.weeks.length}週）</h2>
          <div className="flex flex-col gap-4 px-5 py-4">
            <div className="overflow-x-auto">
              <ForecastWeeksChart
                weeks={d.weeks.map((w) => ({
                  label: formatDateShort(w.weekStart).slice(0, 5),
                  base: w.baseQty,
                  forecast: w.forecastQty,
                  festival: w.festivalName,
                }))}
                leadWeeks={s ? Math.ceil(s.leadTimeDays / 7) : 0}
                reviewWeeks={s ? Math.ceil(s.reviewWeeks) : 0}
              />
            </div>
            <div className={TABLE_SCROLL_BOX}>
              <table className="w-full text-sm">
                <thead className="text-left">
                  <tr>
                    <th className={TABLE_HEAD_CELL}>週（月曜）</th>
                    <th className={`${TABLE_HEAD_CELL} text-right`}>去年の実績</th>
                    <th className={`${TABLE_HEAD_CELL} text-right`}>基準</th>
                    <th className={TABLE_HEAD_CELL}>祭り</th>
                    <th className={`${TABLE_HEAD_CELL} text-right`}>伸び率</th>
                    <th className={`${TABLE_HEAD_CELL} text-right`}>補正</th>
                    <th className={`${TABLE_HEAD_CELL} text-right`}>予測</th>
                  </tr>
                </thead>
                <tbody>
                  {d.weeks.map((w) => (
                    <tr key={w.weekStart} className={TABLE_BODY_ROW}>
                      <td className="px-3 py-2 whitespace-nowrap tabular-nums">{formatDateShort(w.weekStart)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{w.method === "last_year" ? formatQuantity(w.lastYearActual) : "−"}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{w.baseQty.toFixed(1)}</td>
                      <td className="px-3 py-2">
                        {w.festivalName
                          ? `${w.festivalName}${w.shiftDays !== FORECAST_DEFAULTS.lastYearShiftDays ? `（${w.shiftDays - FORECAST_DEFAULTS.lastYearShiftDays}日ずらし）` : ""}${w.festivalFactor !== 1 ? ` ×${w.festivalFactor.toFixed(2)}` : ""}`
                          : "−"}
                      </td>
                      <td className="px-3 py-2 text-right whitespace-nowrap tabular-nums">
                        {w.growthRate.toFixed(2)}
                        {clamped(w.growthRate) && (
                          <span className="ml-1">
                            <Badge tone="warning">{clamped(w.growthRate)}</Badge>
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">{w.biasFactor.toFixed(2)}</td>
                      <td className="px-3 py-2 text-right font-bold tabular-nums">
                        {formatQuantity(w.forecastQty)}
                        {d.tooLargeWeeks.includes(w.weekStart) && <span className="ml-1 text-warning">⚠</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {g && (
              <div className="flex flex-col gap-0.5 text-sm text-ink">
                {g.method === "last_year" ? (
                  <>
                    <p>
                      伸び率: {g.growthBasis === "product" ? `直近12週 ${formatQuantity(d.growthRecent)} ÷ 去年の同じ12週 ${formatQuantity(d.growthLastYear)} ＝ ` : ""}
                      {g.growthRate.toFixed(2)}（{BASIS[g.growthBasis]}）
                      {clamped(g.growthRate) && `。${range.min.toFixed(1)}〜${range.max.toFixed(1)} の${clamped(g.growthRate)}で止めています`}
                    </p>
                    <p>
                      補正: {d.biasForecast > 0 ? `直近8週の実績 ${formatQuantity(d.biasActual)} ÷ 予測 ${formatQuantity(d.biasForecast)} ＝ ` : "比べる予測が無いため "}
                      {g.biasFactor.toFixed(2)}
                    </p>
                  </>
                ) : (
                  <p>去年の記録が無いため、直近8週の1週あたりの平均（{g.baseQty.toFixed(1)}）を毎週の予測にしています。</p>
                )}
              </div>
            )}
          </div>
        </section>

        {/* 右: 判断とAI */}
        <aside className="flex flex-[1_1_320px] flex-col gap-4 lg:max-w-[380px]">
          {s ? (
            <section className="overflow-hidden rounded-lg border border-line bg-surface">
              <h2 className="border-b border-line px-4 py-3 font-bold">
                {s.suggestedQty > 0 ? `なぜ ${formatQuantity(s.suggestedQty)} を提案するか` : "なぜ発注しないか"}
              </h2>
              <ol className="flex flex-col gap-2 p-3">
                {steps.map((st, i) => (
                  <li
                    key={st.label}
                    className={`flex items-center gap-3 rounded-lg border px-3 py-2.5 ${st.hi ? "border-primary bg-primary-soft" : "border-line bg-surface"}`}
                  >
                    <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-bold text-white">{i + 1}</span>
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-bold">{st.label}</div>
                      <div className="text-xs text-ink-muted">{st.expr}</div>
                    </div>
                    <span className="text-xl font-bold text-primary tabular-nums">{st.value}</span>
                  </li>
                ))}
              </ol>
            </section>
          ) : (
            <section className="rounded-lg border border-line bg-surface p-4 text-sm text-ink-muted">この商品の発注の判断はありません。</section>
          )}

          {/* AIの判断と理由(A-03 01 13章、02 G02)。数量は計算のまま */}
          {s && s.suggestedQty > 0 && (
            <section className="flex flex-col gap-1 rounded-lg border-l-4 border-ai bg-ai-soft p-4 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <AiBadge />
                <h2 className="font-bold">AIの判断</h2>
                {s.aiDecision ? <Badge tone="ai">{AI_REVIEW_DECISIONS[s.aiDecision]}</Badge> : <Badge tone="neutral">未判定</Badge>}
                {s.aiReviewedAt && <span className="text-xs text-ink-muted">（{formatDateTime(s.aiReviewedAt)} 見直し）</span>}
              </div>
              {s.aiDecision ? (
                <>
                  {s.aiReason && <p className="text-ai">{s.aiReason}</p>}
                  <p className="text-xs text-ink-muted">数量は計算の提案数（{formatQuantity(s.suggestedQty)}）のままです。内容を確かめてから決めてください。</p>
                </>
              ) : (
                <p className="text-ink-muted">まだAIで見直していないか、AIの答えにこの商品がありませんでした。</p>
              )}
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}
