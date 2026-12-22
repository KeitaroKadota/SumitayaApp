// 在庫の分析(A-05 01 の 11章。2026-12-22 角田さん決定で追加。G01 案5 の「在庫の分析」のタブ)。
// 記録(inventory_kpi_daily)には残さず、画面を開いたときにその場で計算する。権限チェックはしない(呼ぶ側で済ませている前提)。
// 在庫数が INVENTORY_KPI_DEFAULTS.placeholderMinQty 以上の商品(お取り寄せの仮の在庫の見込み)は、どの計算にも入れない(A-05-仮-09)。
import { query, type Sql } from "@/utils/db";
import type { AbcRank } from "@/utils/abc";
import { INVENTORY_KPI_DEFAULTS, KPI_PAGE_SIZE } from "@/utils/inventoryKpi";
import { OPEN_PO_STATUSES } from "@/utils/purchaseOrderRules";
import { addDays } from "@/utils/salesPeriod";

// 分析に使う予測の回と、次の祭り(画面から渡す)
export type AnalysisContext = {
  today: string;
  runId: string | null;
  // 次の祭りの最終日(予測の範囲に入っているときだけ。入っていなければ null)
  festivalEnd: string | null;
};

// 商品ごとの土台(在庫・売上・発注残・予測)。sql は postgres.js の sql
const base = (sql: Sql, c: AnalysisContext) => {
  const k = INVENTORY_KPI_DEFAULTS;
  const from365 = addDays(c.today, -k.turnoverDays + 1);
  const from90 = addDays(c.today, -k.stockoutSalesDays + 1);
  const before = addDays(c.today, -k.stagnantDays);
  return sql`
    inv0 as (select product_id, sum(quantity)::int as raw from inventory_levels group by product_id),
    inv as (select product_id, greatest(raw, 0) as qty from inv0 where raw < ${k.placeholderMinQty}),
    s as (
      select product_id,
             max(sales_date) filter (where quantity > 0) as last_sold,
             coalesce(sum(quantity) filter (where sales_date >= ${from365}::date), 0) as qty_365,
             coalesce(sum(quantity) filter (where quantity > 0 and sales_date >= ${from90}::date), 0) as sold90,
             coalesce(sum(amount_incl_tax) filter (where sales_date >= ${from90}::date), 0) as amount90
      from sales_daily where product_id is not null and sales_date <= ${c.today}::date group by product_id
    ),
    po as (
      select l.product_id, sum(greatest(l.quantity - l.received_qty, 0))::int as q
      from purchase_order_lines l join purchase_orders o on o.id = l.purchase_order_id
      where o.status = any(${OPEN_PO_STATUSES}::text[]) and l.product_id is not null group by l.product_id
    ),
    f as (
      select product_id, sum(forecast_qty)::int as f12,
             coalesce(sum(forecast_qty) filter (where week_start <= ${c.festivalEnd}::date), 0)::int as ffest
      from demand_forecasts where run_id = ${c.runId}::uuid group by product_id
    ),
    b as (
      select pr.id, pr.product_code, pr.name, pr.abc_rank, pr.category_code, pr.main_supplier_id, pr.is_in_house,
             case when pr.cost_price > 0 then pr.cost_price end as cost,
             inv.qty, s.last_sold, coalesce(s.qty_365, 0) as qty_365, coalesce(s.sold90, 0) as sold90, coalesce(s.amount90, 0) as amount90,
             coalesce(po.q, 0) as on_order, f.f12, coalesce(f.ffest, 0) as ffest,
             (inv.qty >= 1 and (s.last_sold <= ${before}::date
               or (s.last_sold is null and (pr.created_at at time zone 'Asia/Tokyo')::date <= ${before}::date))) as stagnant,
             (pr.is_active and not pr.is_in_house and coalesce(s.sold90, 0) > 0) as target,
             (${c.today}::date - s.last_sold) as idle_days
      from products pr join inv on inv.product_id = pr.id
      left join s on s.product_id = pr.id
      left join po on po.product_id = pr.id
      left join f on f.product_id = pr.id
    )`;
};

export type GroupRow = { key: string | null; label: string; items: number; value: number; cogs365: number; stagnantValue: number; target: number; stockout: number };
export type InventoryAnalysis = {
  placeholderCount: number;
  aTarget: number;
  aStockout: number;
  groups: { rank: GroupRow[]; category: GroupRow[]; supplier: GroupRow[] };
  aging: { key: "y1" | "y2" | "over" | "none"; count: number; value: number }[];
  overstock: { count: number; value: number; hasForecast: boolean };
  shortage: { count: number; aCount: number; ordered: number; notOrdered: number; amount90: number };
  festival: { count: number; inHouse: number; purchase: number } | null;
};

const num = (v: unknown) => Number(v ?? 0);

// 分析のまとめ(タイル・タブの数字)
export const getInventoryAnalysis = async (c: AnalysisContext, categoryLabel: (code: string) => string): Promise<InventoryAnalysis> =>
  query(
    async (sql) => {
      const [head] = await sql<
        {
          placeholder: number;
          a_target: number;
          a_stockout: number;
          y1_n: number;
          y1_v: string;
          y2_n: number;
          y2_v: string;
          over_n: number;
          over_v: string;
          none_n: number;
          none_v: string;
          os_n: number;
          os_v: string;
          so_n: number;
          so_a: number;
          so_ordered: number;
          so_amount: string;
          fe_n: number;
          fe_in: number;
        }[]
      >`
        with ${base(sql, c)}
        select
          (select count(*)::int from inv0 where raw >= ${INVENTORY_KPI_DEFAULTS.placeholderMinQty}) as placeholder,
          count(*) filter (where target and abc_rank = 'A')::int as a_target,
          count(*) filter (where target and abc_rank = 'A' and qty <= 0)::int as a_stockout,
          count(*) filter (where stagnant and idle_days < 365)::int as y1_n,
          coalesce(sum(qty::bigint * cost) filter (where stagnant and idle_days < 365), 0) as y1_v,
          count(*) filter (where stagnant and idle_days >= 365 and idle_days < 730)::int as y2_n,
          coalesce(sum(qty::bigint * cost) filter (where stagnant and idle_days >= 365 and idle_days < 730), 0) as y2_v,
          count(*) filter (where stagnant and idle_days >= 730)::int as over_n,
          coalesce(sum(qty::bigint * cost) filter (where stagnant and idle_days >= 730), 0) as over_v,
          count(*) filter (where stagnant and last_sold is null)::int as none_n,
          coalesce(sum(qty::bigint * cost) filter (where stagnant and last_sold is null), 0) as none_v,
          count(*) filter (where f12 is not null and qty > f12)::int as os_n,
          coalesce(sum((qty - f12)::bigint * cost) filter (where f12 is not null and qty > f12), 0) as os_v,
          count(*) filter (where target and qty <= 0)::int as so_n,
          count(*) filter (where target and qty <= 0 and abc_rank = 'A')::int as so_a,
          count(*) filter (where target and qty <= 0 and on_order > 0)::int as so_ordered,
          coalesce(sum(amount90) filter (where target and qty <= 0), 0) as so_amount,
          count(*) filter (where ffest > qty + on_order)::int as fe_n,
          count(*) filter (where ffest > qty + on_order and is_in_house)::int as fe_in
        from b`;
      const groupRows = await sql<
        { dim: number; rank: AbcRank | null; category_code: string | null; supplier_id: string | null; supplier_name: string | null; items: number; value: string; cogs: string; stagnant_value: string; target: number; stockout: number }[]
      >`
        with ${base(sql, c)}
        select case when grouping(b.abc_rank) = 0 then 0 when grouping(b.category_code) = 0 then 1 else 2 end as dim,
               b.abc_rank as rank, b.category_code, b.main_supplier_id as supplier_id, max(su.name) as supplier_name,
               count(*) filter (where qty > 0)::int as items,
               coalesce(sum(qty::bigint * cost), 0) as value,
               coalesce(sum(qty_365::bigint * cost), 0) as cogs,
               coalesce(sum(qty::bigint * cost) filter (where stagnant), 0) as stagnant_value,
               count(*) filter (where target)::int as target,
               count(*) filter (where target and qty <= 0)::int as stockout
        from b left join suppliers su on su.id = b.main_supplier_id
        group by grouping sets ((b.abc_rank), (b.category_code), (b.main_supplier_id))`;
      const toGroup = (r: (typeof groupRows)[number], key: string | null, label: string): GroupRow => ({
        key,
        label,
        items: r.items,
        value: num(r.value),
        cogs365: num(r.cogs),
        stagnantValue: num(r.stagnant_value),
        target: r.target,
        stockout: r.stockout,
      });
      const byValue = (a: GroupRow, b: GroupRow) => b.value - a.value;
      const rank = groupRows
        .filter((r) => r.dim === 0)
        .map((r) => toGroup(r, r.rank, r.rank ? `${r.rank}ランク` : "ランク無し"))
        .sort((a, b) => (a.key ?? "Z").localeCompare(b.key ?? "Z"));
      const category = groupRows
        .filter((r) => r.dim === 1)
        .map((r) => toGroup(r, r.category_code, r.category_code ? categoryLabel(r.category_code) : "未分類"))
        .sort(byValue);
      const supplier = groupRows
        .filter((r) => r.dim === 2)
        .map((r) => toGroup(r, r.supplier_id, r.supplier_name ?? "仕入先が未登録"))
        .sort(byValue);
      const h = head;
      return {
        placeholderCount: h.placeholder,
        aTarget: h.a_target,
        aStockout: h.a_stockout,
        groups: { rank, category, supplier },
        aging: [
          { key: "y1", count: h.y1_n, value: num(h.y1_v) },
          { key: "y2", count: h.y2_n, value: num(h.y2_v) },
          { key: "over", count: h.over_n, value: num(h.over_v) },
          { key: "none", count: h.none_n, value: num(h.none_v) },
        ],
        overstock: { count: h.os_n, value: num(h.os_v), hasForecast: !!c.runId },
        shortage: { count: h.so_n, aCount: h.so_a, ordered: h.so_ordered, notOrdered: h.so_n - h.so_ordered, amount90: num(h.so_amount) },
        festival: c.festivalEnd ? { count: h.fe_n, inHouse: h.fe_in, purchase: h.fe_n - h.fe_in } : null,
      };
    },
    { timeoutMs: 60_000 }
  );

// ---- タブの一覧(50件ずつ) ----

export type AnalysisListKind = "stagnant" | "stockout" | "overstock" | "festival";
export type AnalysisListRow = {
  productId: string;
  productCode: string;
  name: string;
  abcRank: AbcRank | null;
  qty: number;
  cost: number | null;
  value: number;
  lastSold: string | null;
  idleDays: number | null;
  sold90: number;
  onOrder: number;
  f12: number | null;
  excess: number;
  excessValue: number;
  ffest: number;
  shortageQty: number;
  isInHouse: boolean;
};

export const listInventoryAnalysis = async (c: AnalysisContext, kind: AnalysisListKind, page: number): Promise<{ total: number; rows: AnalysisListRow[] }> =>
  query(
    async (sql) => {
      const where =
        kind === "stagnant"
          ? sql`stagnant`
          : kind === "stockout"
            ? sql`target and qty <= 0`
            : kind === "overstock"
              ? sql`f12 is not null and qty > f12`
              : sql`ffest > qty + on_order`;
      const order =
        kind === "stagnant"
          ? sql`qty::bigint * coalesce(cost, 0) desc`
          : kind === "stockout"
            ? sql`(abc_rank = 'A') desc, sold90 desc`
            : kind === "overstock"
              ? sql`(qty - f12)::bigint * coalesce(cost, 0) desc`
              : sql`(ffest - qty - on_order) desc`;
      const rows = await sql<
        {
          id: string;
          product_code: string;
          name: string;
          abc_rank: AbcRank | null;
          qty: number;
          cost: number | null;
          last_sold: string | null;
          idle_days: number | null;
          sold90: number;
          on_order: number;
          f12: number | null;
          ffest: number;
          is_in_house: boolean;
          total: string;
        }[]
      >`
        with ${base(sql, c)}
        select id, product_code, name, abc_rank, qty, cost, last_sold::text as last_sold, idle_days, sold90::int as sold90, on_order, f12, ffest,
               is_in_house, count(*) over () as total
        from b where ${where}
        order by ${order}, product_code
        limit ${KPI_PAGE_SIZE} offset ${(page - 1) * KPI_PAGE_SIZE}`;
      return {
        total: num(rows[0]?.total),
        rows: rows.map((r) => {
          const excess = r.f12 !== null ? Math.max(r.qty - r.f12, 0) : 0;
          return {
            productId: r.id,
            productCode: r.product_code,
            name: r.name,
            abcRank: r.abc_rank,
            qty: r.qty,
            cost: r.cost,
            value: r.qty * (r.cost ?? 0),
            lastSold: r.last_sold,
            idleDays: r.idle_days,
            sold90: r.sold90,
            onOrder: r.on_order,
            f12: r.f12,
            excess,
            excessValue: excess * (r.cost ?? 0),
            ffest: r.ffest,
            shortageQty: Math.max(r.ffest - r.qty - r.on_order, 0),
            isInHouse: r.is_in_house,
          };
        }),
      };
    },
    { timeoutMs: 60_000 }
  );

// 予測の範囲の最後の日(最後の週の日曜)。予測が無ければ null
export const getForecastHorizonEnd = async (runId: string | null): Promise<string | null> => {
  if (!runId) return null;
  const [r] = await query(
    (sql) => sql<{ last: string | null }[]>`select max(week_start)::text as last from demand_forecasts where run_id = ${runId}::uuid`
  );
  return r?.last ? addDays(r.last, 6) : null;
};
