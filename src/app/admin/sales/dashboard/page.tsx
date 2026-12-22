import Link from "next/link";
import { requireAccess } from "@/utils/auth";
import { listFestivals } from "@/utils/festivals";
import { getLatestForecastRun } from "@/utils/forecastServer";
import { formatDate, formatDateShort, formatDateTime, formatPercent, formatQuantity, formatYen } from "@/utils/format";
import {
  getForecastHorizonEnd,
  getInventoryAnalysis,
  listInventoryAnalysis,
  type AnalysisListKind,
  type AnalysisListRow,
  type GroupRow,
} from "@/utils/inventoryAnalysis";
import { INVENTORY_KPI_DEFAULTS, KPI_PAGE_SIZE, countNegativeStock, getKpiRows, hasKpiForDate, recordInventoryKpi, staleDaysOf } from "@/utils/inventoryKpi";
import { todayJST } from "@/utils/jst";
import { PRODUCT_CATEGORIES } from "@/utils/masterRules";
import { addDays } from "@/utils/salesPeriod";
import { Alert } from "@/components/Alert";
import { EmptyState } from "@/components/EmptyState";
import { LinkButton } from "@/components/LinkButton";
import { Pagination } from "@/components/Pagination";
import { SubmitButton } from "@/components/SubmitButton";
import { TABLE_BODY_ROW, TABLE_HEAD_CELL, TABLE_SCROLL_BOX } from "@/components/tableStyle";
import { RankMark } from "@/app/admin/sales/abc/RankMark";
import { recordKpiAgain } from "./actions";
import { TrendChart } from "./TrendChart";

const BASE = "/admin/sales/dashboard";
const RANGES = [30, 90, 365] as const;
type Tab = "overall" | AnalysisListKind;
type Cut = "rank" | "category" | "supplier";
const CUTS: { key: Cut; label: string }[] = [
  { key: "rank", label: "ABCランク別" },
  { key: "category", label: "分類別" },
  { key: "supplier", label: "仕入先別" },
];
// 滞留の長さの帯の色(黄→朱→灰。古いほど濃く)
const AGING: Record<"y1" | "y2" | "over" | "none", { label: string; color: string }> = {
  y1: { label: "180日〜1年", color: "#F2C66D" },
  y2: { label: "1〜2年", color: "#E0A100" },
  over: { label: "2年以上", color: "#C8442A" },
  none: { label: "売れた記録なし", color: "#8A857C" },
};
const TD = "px-3 py-2";
const TDR = "px-3 py-2 text-right tabular-nums";

// 在庫日数(在庫金額 ÷ 1日あたりの売上原価)。売上原価が0なら出せない
const stockDays = (value: number, cogs365: number) => (cogs365 > 0 ? Math.round(value / (cogs365 / 365)) : null);
// 大きな金額は「億・万円」で短く
const yenShort = (v: number) => {
  if (v >= 100_000_000) {
    const oku = Math.floor(v / 100_000_000);
    const man = Math.round((v % 100_000_000) / 10_000);
    return `${oku}億${man > 0 ? `${man.toLocaleString()}万` : ""}円`;
  }
  if (v >= 10_000) return `${Math.round(v / 10_000).toLocaleString()}万円`;
  return formatYen(v);
};

// G01 在庫の指標(A-05 EV-01・EV-03。2026-12-22 案5: 上に指標のタイル、下は問いごとのタブの「在庫の分析」。01 の 11章)
export default async function InventoryKpiPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  // 手順1
  await requireAccess("sales", BASE);
  const today = todayJST();
  // CH-03 表示の条件(だめなら既定)
  const rangeParam = Number(params.range);
  const range = (RANGES as readonly number[]).includes(rangeParam) ? rangeParam : 30;
  const tab: Tab = (["stagnant", "stockout", "overstock", "festival"] as const).find((t) => t === params.tab) ?? "overall";
  const cut: Cut = CUTS.find((c) => c.key === params.cut)?.key ?? "rank";
  const pageNum = Number(params.page);
  const page = Number.isInteger(pageNum) && pageNum >= 1 ? pageNum : 1;
  const url = (p: { range?: number; tab?: Tab; cut?: Cut; page?: number }) =>
    `${BASE}?${new URLSearchParams({ tab: p.tab ?? tab, cut: p.cut ?? cut, range: String(p.range ?? range), page: String(p.page ?? 1) })}`;

  // 手順2 今日の記録が無ければ記録する(失敗しても画面は出す)
  let recordFailed = false;
  try {
    if (!(await hasKpiForDate(today))) {
      const r = await recordInventoryKpi(today);
      if (!r.ok && r.reason !== "在庫数がありません") recordFailed = true;
    }
  } catch (e) {
    console.error("在庫の指標を記録できませんでした:", e instanceof Error ? e.message : e);
    recordFailed = true;
  }

  // 手順3・4
  const { latest, trend } = await getKpiRows(today, range);
  const title = (
    <div className="flex items-center gap-3">
      <span className="h-7 w-1.5 rounded-sm bg-accent" aria-hidden="true" />
      <h1 className="text-2xl font-bold">在庫の指標</h1>
    </div>
  );
  // 手順5 記録が1件も無い
  if (!latest)
    return (
      <div className="flex flex-col gap-4">
        {title}
        {recordFailed && <Alert tone="error">今日の数字を記録できませんでした。</Alert>}
        <EmptyState message="在庫を取り込むと、ここに指標が出ます（B-01）。" action={<LinkButton href="/admin/inventory/import">在庫を取り込む</LinkButton>} />
      </div>
    );

  // 分析(01 の 11章): 予測の回・次の祭り(予測の範囲に入っているときだけ数える)
  const run = await getLatestForecastRun();
  const horizonEnd = await getForecastHorizonEnd(run?.id ?? null);
  const nextFestival = (await listFestivals(today, addDays(today, 400))).find((f) => f.isHeld) ?? null;
  const festivalInRange = !!nextFestival && !!horizonEnd && nextFestival.endDate <= horizonEnd;
  const ctx = { today, runId: run?.id ?? null, festivalEnd: festivalInRange && nextFestival ? nextFestival.endDate : null };
  const [analysis, negative, list] = await Promise.all([
    getInventoryAnalysis(ctx, (code) => PRODUCT_CATEGORIES[code] ?? code),
    countNegativeStock(),
    tab === "overall" ? Promise.resolve(null) : listInventoryAnalysis(ctx, tab, page),
  ]);

  const k = INVENTORY_KPI_DEFAULTS;
  const stale = staleDaysOf(latest.inventoryAsOf, today);
  const days = stockDays(latest.totalValue, latest.cogs365);
  const aRate = analysis.aTarget > 0 ? analysis.aStockout / analysis.aTarget : null;
  const agingTotal = analysis.aging.reduce((s, a) => s + a.value, 0);
  const agingCount = analysis.aging.reduce((s, a) => s + a.count, 0);
  const str = (key: string) => (typeof params[key] === "string" ? (params[key] as string) : null);
  const productLink = (productId: string, label: string) =>
    run ? (
      <Link href={`/admin/forecast/${run.id}/products/${productId}`} className="font-bold text-primary hover:underline">
        {label}
      </Link>
    ) : (
      label
    );

  // 数字の注意(1つの枠にまとめる)
  const notes: string[] = [];
  if (analysis.placeholderCount > 0)
    notes.push(
      `在庫が ${k.placeholderMinQty} 以上の商品 ${formatQuantity(analysis.placeholderCount)}件は、お取り寄せの仮の在庫とみなし、指標と分析から外しています。`
    );
  if (latest.missingCostCount > 0) notes.push(`原価が未登録の商品 ${formatQuantity(latest.missingCostCount)}件は、金額に入っていません。`);
  if (negative > 0) notes.push(`在庫がマイナスの商品 ${formatQuantity(negative)}件は、0として数えています。`);
  if (latest.kpiDate !== today) notes.push(`今日の記録がないため、${formatDate(latest.kpiDate)} の数字を出しています。`);
  if (stale !== null && stale >= k.staleDays) notes.push(`在庫数が ${stale} 日前のものです。`);
  if (trend.some((t) => t.kpiDate < "2026-12-22"))
    notes.push("推移のうち 2026/12/21 までの記録は、仮の在庫を外す前の計算のため、金額が大きく出ています。");

  const TABS: { key: Tab; label: string; count: string }[] = [
    { key: "overall", label: "全体", count: "" },
    { key: "stagnant", label: "滞留", count: `${formatQuantity(agingCount)}品` },
    { key: "stockout", label: "欠品", count: `${formatQuantity(analysis.shortage.count)}品` },
    { key: "overstock", label: "多すぎる在庫", count: `${formatQuantity(analysis.overstock.count)}品` },
    { key: "festival", label: "次の祭りへの備え", count: analysis.festival ? `${formatQuantity(analysis.festival.count)}品` : "−" },
  ];
  const groups = analysis.groups[cut];
  const groupTotal = groups.reduce((s, g) => s + g.value, 0);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col items-start gap-2.5">
        {title}
        <div className="flex flex-wrap items-center gap-3">
          <form action={recordKpiAgain}>
            <SubmitButton variant="secondary" pendingText="記録中…">
              今日の数字を記録し直す
            </SubmitButton>
          </form>
          <span className="text-xs text-ink-muted">
            {formatDate(latest.kpiDate)} の記録・在庫は {latest.inventoryAsOf ? `${formatDateTime(latest.inventoryAsOf)} 時点` : "−"}
          </span>
        </div>
      </div>

      {str("recorded") && <Alert tone="success">今日の数字を記録し直しました。</Alert>}
      {(recordFailed || str("record_failed")) && <Alert tone="error">今日の数字を記録できませんでした。</Alert>}

      {/* 指標のタイル */}
      <div className="flex flex-wrap gap-3">
        <Kpi label="在庫金額（原価・税抜）" value={yenShort(latest.totalValue)} sub={`${formatQuantity(latest.totalQty)}個`} />
        <Kpi label="在庫日数（何日分の在庫か）" value={days !== null ? `${formatQuantity(days)}日` : "−"} sub="在庫金額 ÷ 1日あたりの売上原価" />
        <Kpi
          label="在庫回転率（大きいほど良い）"
          value={latest.turnover !== null ? `${latest.turnover.toFixed(2)} 回転` : "−"}
          sub={latest.kpiDays < k.turnoverDays ? `記録 ${formatQuantity(latest.kpiDays)}日分の平均で計算` : "直近365日"}
        >
          <TurnoverBar value={latest.turnover} />
        </Kpi>
        <Kpi
          label="滞留在庫金額（小さいほど良い）"
          value={yenShort(latest.stagnantValue)}
          sub={`${k.stagnantDays}日以上売れていない ${formatQuantity(latest.stagnantCount)}品${
            latest.totalValue > 0 ? `・在庫金額の ${Math.round((latest.stagnantValue / latest.totalValue) * 100)}％` : ""
          }`}
        />
        <Kpi
          label="欠品率（小さいほど良い）"
          value={latest.stockoutRate !== null ? formatPercent(latest.stockoutRate) : "−"}
          sub={`対象 ${formatQuantity(latest.targetCount)}品中 ${formatQuantity(latest.stockoutCount)}品${
            aRate !== null ? `。Aランクだけなら ${formatPercent(aRate)}（${formatQuantity(analysis.aTarget)}品中 ${formatQuantity(analysis.aStockout)}品）` : ""
          }`}
        />
      </div>

      {notes.length > 0 && (
        <div className="flex flex-col gap-0.5 rounded-lg border border-warning-line bg-warning-soft px-4 py-2.5 text-sm text-warning">
          <strong>数字の注意（{notes.length}件）</strong>
          {notes.map((n) => (
            <span key={n}>・{n}</span>
          ))}
        </div>
      )}

      {/* 在庫の分析(問いごとのタブ) */}
      <section className="overflow-hidden rounded-lg border border-line bg-surface">
        <h2 className="flex flex-wrap items-center justify-between gap-2 bg-primary px-5 py-3 font-bold text-white">
          <span>在庫の分析</span>
          <span className="text-xs font-normal opacity-90">タブで切り替え</span>
        </h2>
        <nav className="flex flex-wrap gap-1 border-b border-line px-3" aria-label="分析の切り替え">
          {TABS.map((t) => {
            const current = tab === t.key;
            return (
              <Link
                key={t.key}
                href={url({ tab: t.key })}
                aria-current={current ? "page" : undefined}
                className={`-mb-px inline-flex min-h-11 items-center gap-1.5 border-b-[3px] px-3.5 font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                  current ? "border-primary text-primary" : "border-transparent text-ink-muted hover:text-ink"
                }`}
              >
                {t.label}
                {t.count && <span className="text-xs font-normal">{t.count}</span>}
              </Link>
            );
          })}
        </nav>

        <div className="flex flex-col gap-4 p-5">
          {tab === "overall" && (
            <>
              <div className="flex flex-col gap-2">
                <div className="flex flex-wrap items-center gap-3">
                  <h3 className="font-bold">切り口ごとの在庫</h3>
                  <span className="text-xs text-ink-muted">どこにお金が寝ているか</span>
                  <Segment items={CUTS.map((c) => ({ label: c.label, href: url({ cut: c.key }), current: c.key === cut }))} label="切り口" />
                </div>
                {groups.length === 0 ? (
                  <EmptyState message="在庫のある商品がありません。" />
                ) : (
                  <GroupTable rows={groups} total={groupTotal} cut={cut} />
                )}
                <p className="text-xs text-ink-muted">在庫日数・回転率は、今の在庫金額と直近365日の売上原価で出しています。</p>
              </div>
              <div className="flex flex-col gap-2">
                <div className="flex flex-wrap items-center gap-3">
                  <h3 className="font-bold">推移</h3>
                  <Segment items={RANGES.map((r) => ({ label: r === 365 ? "1年" : `${r}日`, href: url({ range: r }), current: range === r }))} label="期間" />
                </div>
                <div className="grid gap-3 md:grid-cols-2">
                  <TrendChart
                    title="在庫金額（原価・税抜）"
                    points={trend.map((t) => ({ date: t.kpiDate, value: t.totalValue }))}
                    format={(v) => formatYen(Math.round(v))}
                  />
                  <TrendChart title="欠品率" points={trend.map((t) => ({ date: t.kpiDate, value: t.stockoutRate }))} format={(v) => formatPercent(v)} />
                </div>
              </div>
            </>
          )}

          {tab === "stagnant" && (
            <div className="flex flex-col gap-2 rounded-lg border border-line p-4">
              <h3 className="font-bold">滞留の長さ（最後に売れてから）</h3>
              {agingTotal > 0 && (
                <div className="flex h-5 gap-0.5 overflow-hidden rounded" aria-hidden="true">
                  {analysis.aging
                    .filter((a) => a.value > 0)
                    .map((a) => (
                      <span key={a.key} style={{ width: `${(a.value / agingTotal) * 100}%`, background: AGING[a.key].color }} />
                    ))}
                </div>
              )}
              <ul className="flex flex-col gap-1 text-sm">
                {analysis.aging.map((a) => (
                  <li key={a.key} className="flex justify-between gap-3">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: AGING[a.key].color }} aria-hidden="true" />
                      {AGING[a.key].label}
                    </span>
                    <strong className="tabular-nums">
                      {yenShort(a.value)}（{formatQuantity(a.count)}品）
                    </strong>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {tab === "stockout" && (
            <Summary
              big={`${formatQuantity(analysis.shortage.count)}品`}
              lines={[
                `うち Aランク ${formatQuantity(analysis.shortage.aCount)}品・発注済み ${formatQuantity(analysis.shortage.ordered)}品・発注していない ${formatQuantity(analysis.shortage.notOrdered)}品`,
                `欠品中の商品の直近${k.stockoutSalesDays}日の売上（税込）: ${formatYen(analysis.shortage.amount90)}`,
              ]}
            />
          )}

          {tab === "overstock" &&
            (analysis.overstock.hasForecast ? (
              <Summary
                big={`${formatQuantity(analysis.overstock.count)}品・${yenShort(analysis.overstock.value)}`}
                lines={["予測の12週分を超える在庫の分だけを数えた金額（原価・税抜）です。売れ残りやすい在庫の目安です。"]}
              />
            ) : (
              <Alert tone="info">予測がまだ無いため、出せません（予測と発注の提案で計算すると出ます）。</Alert>
            ))}

          {tab === "festival" &&
            (!nextFestival ? (
              <Alert tone="info">これからの祭りが祭礼カレンダーに登録されていません。</Alert>
            ) : !festivalInRange ? (
              <Alert tone="info">
                次の祭りは {nextFestival.name}（{formatDateShort(nextFestival.startDate)}〜）です。予測の範囲（{horizonEnd ? `${formatDateShort(horizonEnd)} まで` : "まだ予測がありません"}
                ）より先のため、まだ出せません。祭りが予測の12週に入ると出ます。
              </Alert>
            ) : (
              analysis.festival && (
                <Summary
                  big={`${formatQuantity(analysis.festival.count)}品`}
                  lines={[
                    `${nextFestival.name}（${formatDateShort(nextFestival.startDate)}〜${formatDateShort(nextFestival.endDate)}）までの予測に対して、在庫と発注残で足りない商品です。`,
                    `うち 工場で作る商品 ${formatQuantity(analysis.festival.inHouse)}品・仕入先へ発注 ${formatQuantity(analysis.festival.purchase)}品`,
                  ]}
                />
              )
            ))}

          {list && (list.rows.length === 0 ? <EmptyState message="当てはまる商品はありません。" /> : <ListTable kind={tab as AnalysisListKind} rows={list.rows} link={productLink} />)}
          {list && <Pagination total={list.total} page={page} pageSize={KPI_PAGE_SIZE} hrefOf={(p) => url({ page: p })} />}
        </div>
      </section>
      <p className="text-xs text-ink-muted">在庫の金額はすべて原価（税抜）です。</p>
    </div>
  );
}

function Kpi({ label, value, sub, children }: { label: string; value: string; sub: string; children?: React.ReactNode }) {
  return (
    <div className="flex min-w-[190px] flex-1 flex-col gap-0.5 rounded-lg border border-line bg-surface px-4 py-3">
      <span className="text-xs text-ink-muted">{label}</span>
      <span className="text-[22px] font-bold tabular-nums">{value}</span>
      <span className="text-xs text-ink-muted">{sub}</span>
      {children}
    </div>
  );
}

// 回転率の棒(0〜目標の少し先まで。基準の位置に印)
function TurnoverBar({ value }: { value: number | null }) {
  const k = INVENTORY_KPI_DEFAULTS;
  const max = k.turnoverTarget * 1.2;
  const pos = (v: number) => `${Math.min(Math.max(v / max, 0), 1) * 100}%`;
  return (
    <div className="mt-1">
      <div className="relative h-2 rounded bg-[#EEEDEA]">
        <div className="h-2 rounded bg-primary" style={{ width: pos(value ?? 0) }} />
        <span className="absolute -top-1 h-4 w-0.5 bg-ink-muted" style={{ left: pos(k.turnoverBaseline) }} aria-hidden="true" />
      </div>
      <div className="mt-0.5 flex justify-between text-[11px] text-ink-muted">
        <span>0</span>
        <span>
          基準 {k.turnoverBaseline.toFixed(2)} → 目標 {k.turnoverTarget.toFixed(2)}
        </span>
      </div>
    </div>
  );
}

function Segment({ items, label }: { items: { label: string; href: string; current: boolean }[]; label: string }) {
  return (
    <nav aria-label={label} className="inline-flex overflow-hidden rounded-md border border-line-strong text-sm">
      {items.map((it, i) => (
        <Link
          key={it.label}
          href={it.href}
          aria-current={it.current ? "page" : undefined}
          className={`inline-flex min-h-9 items-center px-3 ${i > 0 ? "border-l border-line-strong" : ""} ${
            it.current ? "bg-primary font-bold text-white" : "text-primary hover:bg-primary-soft"
          }`}
        >
          {it.label}
        </Link>
      ))}
    </nav>
  );
}

function Summary({ big, lines }: { big: string; lines: string[] }) {
  return (
    <div className="flex flex-col gap-1 rounded-lg border border-line p-4 text-sm">
      <span className="text-[22px] font-bold tabular-nums">{big}</span>
      {lines.map((l) => (
        <span key={l} className="text-ink-muted">
          {l}
        </span>
      ))}
    </div>
  );
}

function GroupTable({ rows, total, cut }: { rows: GroupRow[]; total: number; cut: Cut }) {
  return (
    <div className={TABLE_SCROLL_BOX}>
      <table className="w-full text-sm">
        <thead className="text-left">
          <tr>
            <th className={TABLE_HEAD_CELL}>{cut === "rank" ? "ランク" : cut === "category" ? "分類" : "仕入先"}</th>
            <th className={`${TABLE_HEAD_CELL} text-right`}>品数</th>
            <th className={`${TABLE_HEAD_CELL} text-right`}>在庫金額</th>
            <th className={TABLE_HEAD_CELL}>在庫金額の割合</th>
            <th className={`${TABLE_HEAD_CELL} text-right`}>在庫日数</th>
            <th className={`${TABLE_HEAD_CELL} text-right`}>回転率</th>
            <th className={`${TABLE_HEAD_CELL} text-right`}>滞留金額</th>
            <th className={`${TABLE_HEAD_CELL} text-right`}>欠品率</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((g) => {
            const share = total > 0 ? g.value / total : 0;
            const d = stockDays(g.value, g.cogs365);
            return (
              <tr key={g.key ?? "none"} className={TABLE_BODY_ROW}>
                <td className={TD}>
                  <span className="inline-flex items-center gap-2">
                    {cut === "rank" && (g.key === "A" || g.key === "B" || g.key === "C") && <RankMark rank={g.key} size={20} />}
                    {g.label}
                  </span>
                </td>
                <td className={TDR}>{formatQuantity(g.items)}</td>
                <td className={TDR}>{yenShort(g.value)}</td>
                <td className={TD}>
                  <span className="inline-flex items-center gap-2">
                    <span className="inline-block h-2 w-24 rounded bg-[#EEEDEA]">
                      <span className="block h-2 rounded bg-primary" style={{ width: `${share * 100}%` }} />
                    </span>
                    <span className="tabular-nums">{Math.round(share * 100)}％</span>
                  </span>
                </td>
                <td className={TDR}>{d !== null ? `${formatQuantity(d)}日` : "−"}</td>
                <td className={TDR}>{g.value > 0 ? (g.cogs365 / g.value).toFixed(2) : "−"}</td>
                <td className={TDR}>{yenShort(g.stagnantValue)}</td>
                <td className={TDR}>{g.target > 0 ? formatPercent(g.stockout / g.target) : "−"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function ListTable({
  kind,
  rows,
  link,
}: {
  kind: AnalysisListKind;
  rows: AnalysisListRow[];
  link: (productId: string, label: string) => React.ReactNode;
}) {
  const heads: Record<AnalysisListKind, [string, boolean][]> = {
    stagnant: [["在庫", true], ["原価（円）", true], ["金額（円）", true], ["最後に売れた日", false]],
    stockout: [["在庫", true], [`直近${INVENTORY_KPI_DEFAULTS.stockoutSalesDays}日の販売数`, true], ["発注残", true]],
    overstock: [["在庫", true], ["12週の予測", true], ["多い分", true], ["多い分の金額（円）", true]],
    festival: [["在庫", true], ["発注残", true], ["祭りまでの予測", true], ["足りない数", true], ["行き先", false]],
  };
  return (
    <div className={TABLE_SCROLL_BOX}>
      <table className="w-full text-sm">
        <thead className="text-left">
          <tr>
            <th className={TABLE_HEAD_CELL}>コード</th>
            <th className={TABLE_HEAD_CELL}>商品名</th>
            <th className={TABLE_HEAD_CELL}>ランク</th>
            {heads[kind].map(([h, right]) => (
              <th key={h} className={`${TABLE_HEAD_CELL} ${right ? "text-right" : ""}`}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.productId} className={TABLE_BODY_ROW}>
              <td className={`${TD} tabular-nums`}>{r.productCode}</td>
              <td className={TD}>{link(r.productId, r.name)}</td>
              <td className={TD}>{r.abcRank ? <RankMark rank={r.abcRank} size={20} /> : "−"}</td>
              <td className={TDR}>{formatQuantity(r.qty)}</td>
              {kind === "stagnant" && (
                <>
                  <td className={TDR}>{r.cost ? formatQuantity(r.cost) : "未登録"}</td>
                  <td className={TDR}>{formatQuantity(r.value)}</td>
                  <td className={`${TD} whitespace-nowrap tabular-nums`}>
                    {r.lastSold ? `${formatDate(r.lastSold)}（${formatQuantity(r.idleDays ?? 0)}日前）` : "売れた記録なし"}
                  </td>
                </>
              )}
              {kind === "stockout" && (
                <>
                  <td className={TDR}>{formatQuantity(r.sold90)}</td>
                  <td className={`${TDR} ${r.onOrder > 0 ? "" : "font-bold text-danger"}`}>{r.onOrder > 0 ? formatQuantity(r.onOrder) : "発注していない"}</td>
                </>
              )}
              {kind === "overstock" && (
                <>
                  <td className={TDR}>{formatQuantity(r.f12 ?? 0)}</td>
                  <td className={TDR}>{formatQuantity(r.excess)}</td>
                  <td className={TDR}>{formatQuantity(r.excessValue)}</td>
                </>
              )}
              {kind === "festival" && (
                <>
                  <td className={TDR}>{formatQuantity(r.onOrder)}</td>
                  <td className={TDR}>{formatQuantity(r.ffest)}</td>
                  <td className={`${TDR} font-bold text-danger`}>{formatQuantity(r.shortageQty)}</td>
                  <td className={TD}>{r.isInHouse ? "工場で作る" : "仕入先へ発注"}</td>
                </>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
