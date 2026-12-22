import Link from "next/link";
import { requireAccess } from "@/utils/auth";
import { SALES_CHANNELS, type SalesChannel } from "@/utils/csvImport/kinds/salesColumns";
import { formatDate, formatDateShort, formatPercent, formatQuantity, formatYen } from "@/utils/format";
import { todayJST } from "@/utils/jst";
import { SALES_UNITS, getSalesOverview, parseSalesFilter, type SalesFilter, type SalesUnit } from "@/utils/salesData";
import { yearMonthLabel } from "@/utils/salesPeriod";
import { countUnlinkedSalesCodes } from "@/utils/salesRelink";
import { Alert } from "@/components/Alert";
import { EmptyState } from "@/components/EmptyState";
import { Field } from "@/components/Field";
import { LinkButton } from "@/components/LinkButton";
import { Select } from "@/components/Select";
import { SubmitButton } from "@/components/SubmitButton";
import { TextInput } from "@/components/TextInput";
import { relinkSales } from "./actions";
import { ProductBarsChart, type ProductBar } from "./ProductBarsChart";
import { SalesConditions } from "./SalesConditions";
import { Legend, SalesTrendChart, type TrendPoint } from "./SalesTrendChart";
import { CHANNEL_COLORS, tileYen } from "./salesChart";

// 表示のしかた(04 CH-13。2026-12-22): タブ(期間別・商品別)と、商品別のグラフの並べ方(売上・数量)
type SalesView = "period" | "products";
type SalesMetric = "amount" | "qty";
// 商品別のグラフに出す数(02 G01 の見直し)
const CHART_PRODUCTS = 10;

// 表の行の見出し(月は YYYY年M月、週・日は MM/DD（曜）。週は月曜の日付)
const bucketLabel = (bucket: string, unit: SalesUnit) => (unit === "month" ? yearMonthLabel(bucket.slice(0, 7)) : formatDateShort(bucket));
const unitLabel = (unit: SalesUnit) => `${SALES_UNITS[unit]}ごと`;

// グラフの横の目盛り(期間が多いときは間引く。月は1月と最初だけ年を付ける)
const tickLabel = (bucket: string, unit: SalesUnit, i: number, step: number): string => {
  if (i % step !== 0) return "";
  const month = Number(bucket.slice(5, 7));
  if (unit === "month") return i === 0 || month === 1 ? `${bucket.slice(0, 4)}年${month}月` : `${month}月`;
  return `${month}/${Number(bucket.slice(8, 10))}`;
};
const pointTitle = (bucket: string, unit: SalesUnit) =>
  unit === "month" ? yearMonthLabel(bucket.slice(0, 7)) : unit === "week" ? `${formatDate(bucket)}からの週` : formatDate(bucket);

// 条件・表示のしかたを引き継いだ URL(02 G01 の見直し。03 EV-08 の注)
const salesHref = (f: SalesFilter, view: SalesView, metric: SalesMetric) => {
  const p = new URLSearchParams({ from: f.from, to: f.to, unit: f.unit });
  if (f.channel) p.set("channel", f.channel);
  if (f.q) p.set("q", f.q);
  if (view !== "period") p.set("view", view);
  if (metric !== "amount") p.set("metric", metric);
  return `/admin/sales?${p.toString()}`;
};

// 表: 10行分の高さで中をスクロール(見出しの行は残す)・1行おきに薄い灰色(02 G01 の見直し)
const SCROLL_BOX = "max-h-[408px] overflow-auto rounded-lg border border-line bg-surface";
// 表の見出しの行は淡い藍(00_画面共通ルール 5.4 の 9。2026-12-22)
const HEAD_CELL = "sticky top-0 z-[1] border-b border-[#C9D5E8] bg-primary-soft px-3 py-2 text-primary";
const BODY_ROW = "border-b border-line last:border-b-0 even:bg-[#F4F4F3]";

// G01 売上の一覧(A-01 EV-08)
export default async function SalesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  // 手順1
  await requireAccess("sales", "/admin/sales");
  // 手順2 CH-13
  const { filter, adjusted } = parseSalesFilter(params, todayJST());
  const view: SalesView = params.view === "products" ? "products" : "period";
  const metric: SalesMetric = params.metric === "qty" ? "qty" : "amount";

  // 手順3〜5
  let overview: Awaited<ReturnType<typeof getSalesOverview>> | null = null;
  let unlinked = 0;
  let loadError = false;
  try {
    overview = await getSalesOverview(filter);
    unlinked = await countUnlinkedSalesCodes();
  } catch (e) {
    console.error("売上を読み込めませんでした:", e instanceof Error ? e.message : e);
    loadError = true;
  }

  const str = (k: string) => (typeof params[k] === "string" ? (params[k] as string) : null);
  const relinked = str("relinked");

  // 表示の条件の札
  const chips = [
    `${filter.from.replaceAll("-", "/")}〜${filter.to.replaceAll("-", "/")}`,
    unitLabel(filter.unit),
    `販路: ${filter.channel ? SALES_CHANNELS[filter.channel] : "すべて"}`,
    ...(filter.q ? [`商品: ${filter.q}`] : []),
  ];

  // 手順6 期間別のグラフ(古い期間が左)
  const trendPoints: TrendPoint[] = [];
  if (overview) {
    const asc = [...overview.periods].sort((a, b) => a.bucket.localeCompare(b.bucket));
    const step = Math.max(1, Math.ceil(asc.length / 12));
    asc.forEach((p, i) =>
      trendPoints.push({
        tick: tickLabel(p.bucket, filter.unit, i, step),
        title: pointTitle(p.bucket, filter.unit),
        byChannel: p.byChannel,
        total: p.total,
      })
    );
  }
  // 手順7 商品別のグラフ(上位100の中から、売上か数量の多い順に10)
  const productBars: ProductBar[] = overview
    ? [...overview.products]
        .sort((a, b) => (metric === "qty" ? b.quantity - a.quantity : b.amountInclTax - a.amountInclTax))
        .slice(0, CHART_PRODUCTS)
        .map((p) => ({
          code: p.code,
          name: p.linked ? (p.name ?? p.code) : `（マスタに無い）${p.name ?? p.code}`,
          value: metric === "qty" ? p.quantity : p.amountInclTax,
          shares: metric === "qty" ? p.quantityShares : p.shares,
        }))
    : [];
  // A-01-仮-15 店舗は月ごとのまとめを1日に入れているので、週・日のときに注意を出す
  const showStoreNote = filter.unit !== "month" && (filter.channel === "" || filter.channel === "store");

  const tiles = overview ? (
    <>
      <Tile label="売上（税込）" value={tileYen(overview.totals.amountInclTax)} title={formatYen(overview.totals.amountInclTax, "included")} />
      <Tile label="数量" value={formatQuantity(overview.totals.quantity, "点")} />
      <Tile label="明細" value={formatQuantity(overview.totals.lineCount, "件")} />
    </>
  ) : null;

  return (
    <div className="flex flex-col gap-4">
      {/* 見出しとボタン(00_画面共通ルール 5.4。2026-12-22) */}
      <div className="flex flex-col items-start gap-2.5">
        <div className="flex items-center gap-3">
          <span className="h-7 w-1.5 rounded-sm bg-accent" aria-hidden="true" />
          <h1 className="text-2xl font-bold">売上</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <LinkButton href="/admin/sales/import" variant="primary">
            売上を取り込む
          </LinkButton>
          <LinkButton href="/admin/sales/import/history">取り込みの記録</LinkButton>
        </div>
      </div>

      {relinked !== null && (
        <Alert tone="success">
          {formatQuantity(Number(str("before")))}件のうち {formatQuantity(Number(relinked))}件を結び付けました。残り{" "}
          {formatQuantity(Number(str("remaining")))}件はマスタにありません。
        </Alert>
      )}
      {str("relink_failed") && <Alert tone="error">結び付けをやり直せませんでした。もう一度お試しください。</Alert>}
      {adjusted && <Alert tone="warning">表示の条件が正しくないため、直近12か月・月ごとで表示しています（期間は3年以内、日ごとは92日以内）。</Alert>}

      <SalesConditions chips={chips} defaultOpen={adjusted} tiles={tiles}>
        <form method="get" className="flex flex-wrap items-end gap-3 rounded-lg border border-line bg-surface p-4">
          <Field id="from" label="期間（始め）">
            <TextInput id="from" name="from" type="date" defaultValue={filter.from} className="w-44" />
          </Field>
          <Field id="to" label="期間（終わり）">
            <TextInput id="to" name="to" type="date" defaultValue={filter.to} className="w-44" />
          </Field>
          <Field id="unit" label="まとめ方">
            <Select id="unit" name="unit" defaultValue={filter.unit} className="w-28">
              {(Object.keys(SALES_UNITS) as SalesUnit[]).map((u) => (
                <option key={u} value={u}>
                  {unitLabel(u)}
                </option>
              ))}
            </Select>
          </Field>
          <Field id="channel" label="販路">
            <Select id="channel" name="channel" defaultValue={filter.channel} className="w-36">
              <option value="">すべて</option>
              {(Object.keys(SALES_CHANNELS) as SalesChannel[]).map((c) => (
                <option key={c} value={c}>
                  {SALES_CHANNELS[c]}
                </option>
              ))}
            </Select>
          </Field>
          <Field id="q" label="商品">
            <TextInput id="q" name="q" defaultValue={filter.q} placeholder="コード・名前" className="w-40" />
          </Field>
          {view !== "period" && <input type="hidden" name="view" value={view} />}
          {metric !== "amount" && <input type="hidden" name="metric" value={metric} />}
          <SubmitButton pendingText="表示中…">表示</SubmitButton>
        </form>
      </SalesConditions>

      {overview && (
        <p className="text-xs text-ink-muted">
          取り込んである期間:{" "}
          {overview.coverage.length === 0
            ? "まだ売上がありません"
            : overview.coverage
                .map(
                  (c) =>
                    `${SALES_CHANNELS[c.channel]} ${yearMonthLabel(c.firstMonth)}〜${yearMonthLabel(c.lastMonth)}${
                      c.missing.length > 0 ? `（${c.missing.map(yearMonthLabel).join("・")} が無い）` : ""
                    }`
                )
                .join(" / ")}
        </p>
      )}

      {/* 主役のカード(藍の帯の見出し)。中にタブと、グラフ・表 */}
      <section className="overflow-hidden rounded-lg border border-line bg-surface">
        <h2 className="bg-primary px-5 py-3 font-bold text-white">売上（税込）</h2>
        <nav className="flex flex-wrap gap-1 border-b border-line px-3" aria-label="表示の切り替え">
          <TabLink href={salesHref(filter, "period", metric)} current={view === "period"}>
            期間別
          </TabLink>
          <TabLink href={salesHref(filter, "products", metric)} current={view === "products"}>
            商品別
          </TabLink>
        </nav>

        <div className="flex flex-col gap-4 p-5">
          {loadError || !overview ? (
            <Alert tone="error">売上を読み込めませんでした。時間をおいてもう一度お試しください。</Alert>
          ) : view === "period" ? (
            overview.periods.length === 0 ? (
              <EmptyState message="この条件の売上はありません。" action={<LinkButton href="/admin/sales/import">売上を取り込む</LinkButton>} />
            ) : (
              <>
                {showStoreNote && (
                  <Alert tone="warning">
                    店舗の売上は、月ごとのまとめをその月の1日に入れています。「週ごと」「日ごと」では、店舗は毎月1日（を含む週）にだけ出ます。店舗とネットを比べるときは「月ごと」で見てください。
                  </Alert>
                )}
                <SalesTrendChart points={trendPoints} channels={overview.channels} />
                <section className="flex flex-col gap-2">
                  <h2 className="font-bold">売上（円・税込）</h2>
                  <div className={SCROLL_BOX}>
                    <table className="w-full text-sm">
                      <thead className="text-left">
                        <tr>
                          <th className={HEAD_CELL}>{unitLabel(filter.unit)}</th>
                          {overview.channels.map((c) => (
                            <th key={c} className={`${HEAD_CELL} text-right`}>
                              <span className="inline-flex items-center gap-1.5">
                                <span className="inline-block size-2.5 rounded-sm" style={{ background: CHANNEL_COLORS[c] }} aria-hidden="true" />
                                {SALES_CHANNELS[c]}
                              </span>
                            </th>
                          ))}
                          <th className={`${HEAD_CELL} text-right`}>合計</th>
                        </tr>
                      </thead>
                      <tbody>
                        {overview.periods.map((p) => (
                          <tr key={p.bucket} className={BODY_ROW}>
                            <td className="px-3 py-2 whitespace-nowrap tabular-nums">{bucketLabel(p.bucket, filter.unit)}</td>
                            {overview.channels.map((c) => (
                              <td key={c} className="px-3 py-2 text-right tabular-nums">
                                {p.byChannel[c] !== undefined ? formatQuantity(p.byChannel[c] as number) : "−"}
                              </td>
                            ))}
                            <td className="px-3 py-2 text-right font-bold tabular-nums">{formatQuantity(p.total)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              </>
            )
          ) : overview.products.length === 0 ? (
            <EmptyState message="この条件の売上はありません。" action={<LinkButton href="/admin/sales/import">売上を取り込む</LinkButton>} />
          ) : (
            <>
              <section className="flex flex-col gap-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-bold">
                    {metric === "qty" ? "数量" : "売上"}の多い商品 上位{CHART_PRODUCTS}（販路の内訳）
                  </h2>
                  <div className="flex flex-wrap items-center gap-3">
                    <nav className="inline-flex overflow-hidden rounded-md border border-line-strong text-sm" aria-label="グラフの並べ方">
                      <MetricLink href={salesHref(filter, "products", "amount")} current={metric === "amount"}>
                        売上
                      </MetricLink>
                      <MetricLink href={salesHref(filter, "products", "qty")} current={metric === "qty"}>
                        数量
                      </MetricLink>
                    </nav>
                    <Legend channels={overview.channels} />
                  </div>
                </div>
                <ProductBarsChart rows={productBars} unit={metric === "qty" ? "点" : "円"} />
                {metric === "qty" && <p className="text-xs text-ink-muted">※売上の多い上位100の中から、数量の多い順に並べています。</p>}
              </section>
              <section className="flex flex-col gap-2">
                <h2 className="font-bold">商品別（売上の多い順・上位100）</h2>
                <div className={SCROLL_BOX}>
                  <table className="w-full text-sm">
                    <thead className="text-left">
                      <tr>
                        <th className={HEAD_CELL}>コード</th>
                        <th className={HEAD_CELL}>商品名</th>
                        <th className={`${HEAD_CELL} text-right`}>数量</th>
                        <th className={`${HEAD_CELL} text-right`}>売上（円・税込）</th>
                        <th className={HEAD_CELL}>販路の内訳</th>
                      </tr>
                    </thead>
                    <tbody>
                      {overview.products.map((p) => (
                        <tr key={p.code} className={BODY_ROW}>
                          <td className="px-3 py-2 tabular-nums">{p.code}</td>
                          <td className={`px-3 py-2 ${p.linked ? "" : "text-ink-muted"}`}>
                            {p.linked ? p.name : `（マスタに無い）${p.name ?? ""}`}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums">{formatQuantity(p.quantity)}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{formatQuantity(p.amountInclTax)}</td>
                          <td className="px-3 py-2 text-xs">
                            {p.shares.map((s) => `${SALES_CHANNELS[s.channel]} ${formatPercent(s.ratio)}`).join("・")}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </>
          )}
        </div>
      </section>

      {unlinked > 0 && (
        <form action={relinkSales} className="flex flex-wrap items-center gap-3">
          <Alert tone="warning" className="flex-1">
            マスタに無い商品コード {formatQuantity(unlinked)}件
          </Alert>
          <SubmitButton variant="secondary" pendingText="結び付け中…">
            商品の結び付けをやり直す
          </SubmitButton>
        </form>
      )}
    </div>
  );
}

// 合計の数字のタイル(02 G01 の見直し)。title は乗せたときに出す正確な値
function Tile({ label, value, title }: { label: string; value: string; title?: string }) {
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-0.5 rounded-lg border border-line bg-surface px-4 py-3" title={title}>
      <div className="text-xs text-ink-muted">{label}</div>
      <div className="text-[22px] font-bold tabular-nums">{value}</div>
    </div>
  );
}

// タブ(下線)。条件はリンクの URL で引き継ぐ
function TabLink({ href, current, children }: { href: string; current: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      aria-current={current ? "page" : undefined}
      className={`-mb-px inline-flex min-h-11 items-center border-b-[3px] px-5 font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
        current ? "border-primary text-primary" : "border-transparent text-ink-muted hover:text-ink"
      }`}
    >
      {children}
    </Link>
  );
}

// 商品別のグラフの「売上／数量」の切り替え
function MetricLink({ href, current, children }: { href: string; current: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      aria-current={current ? "true" : undefined}
      className={`inline-flex min-h-9 items-center px-3 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary ${
        current ? "bg-primary text-white" : "bg-surface text-ink hover:bg-canvas"
      }`}
    >
      {children}
    </Link>
  );
}
