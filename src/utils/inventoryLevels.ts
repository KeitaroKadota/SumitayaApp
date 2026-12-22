// 商品ごとの在庫(inventory_levels)の取り込み・一覧と、在庫数を引く関数(B-01 01 6.3・7.1・7.3、03 EV-05〜EV-08、
// 04 CH-08・CH-11・CH-12)。権限チェックはしない(呼ぶ側の画面・操作で済ませている前提)。
// 在庫数(quantity)は CROSS MALL の在庫CSVの値を正として、取り込むたびに上書きする。取り込みの間は B-03 の在庫の増減
// (src/utils/inventoryMovements.ts)が増減の数を足し引きする(理論在庫。B-03 01 7章)。
// 2026-12-14 追記: 置き場所は main＝ネット(CROSS MALL)と store＝店舗(POS。src/utils/storeStock.ts が書く)の2つ(B-01 01 13章)。
// CROSS MALL の取り込み(planParsedStocks・stocksToApply)と getStock は main だけを読み書きし、store の行には触らない。
import { query, type Sql, type TransactionSql } from "@/utils/db";
import type { ImportCounts } from "@/utils/csvImport/batches";
import type { CsvRow } from "@/utils/csvImport/engine";
import { resolveProductCodes } from "@/utils/masters";
import { escapeLike } from "@/utils/textNormalize";
import { DEFAULT_LOCATION_CODE } from "@/utils/crossmall/csvMapping";
import { STORE_LOCATION_CODE } from "@/utils/csvImport/kinds/storeStockColumns";
import { parseStockCsv, type ParsedStockCsv, type ParsedStockEntry } from "@/utils/crossmall/csvSource";
import type { NormalizedStock } from "@/utils/crossmall/types";
import { getReservedQuantity } from "@/utils/shipments";
import { SHIPPING_RULES } from "@/utils/shippingRules";
import { INVENTORY_KPI_DEFAULTS } from "@/utils/inventoryKpi";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// 【仮】1回に取り込める行数(00_仮決め一覧 B-01-仮-12)
export const STOCK_CSV_MAX_ROWS = 20_000;
// 1回の SQL で送る行数
const CHUNK_SIZE = 500;
// 確認の画面に返す行の数(区分ごと)
export const STOCK_PREVIEW_ROWS_PER_KIND = 200;
// 確認の画面に出す未登録の商品コードの数(CH-08「先頭10件」)
const UNKNOWN_CODES_SHOWN = 10;
// G05 は100件ずつ(02 G05)
export const INVENTORY_PAGE_SIZE = 100;
// CH-12 在庫の取り込みが古いとみなすまでの時間(【仮】00_仮決め一覧 B-01-仮-07。D-02 も同じ値を使う)
export const STOCK_STALE_HOURS = 24;

// ---- 取り込み(EV-05・EV-06) ----

// add: 在庫の行がまだ無い／update: 数が変わった／same: 変わらない／skip: 商品マスタに無い(登録しない)／error
export type StockPlanKind = "add" | "update" | "same" | "skip" | "error";

export type StockPlanEntry = ParsedStockEntry & {
  kind: StockPlanKind;
  productId: string | null;
  productName: string;
  previousQuantity: number | null;
};

export type StockImportPlan =
  | {
      ok: true;
      dataRowCount: number;
      unusedColumns: string[];
      entries: StockPlanEntry[];
      counts: ImportCounts;
      // 商品マスタと一致した品数
      matchedCount: number;
      // 前回から増えた・減った・0になった品数(EV-05 手順5)
      increased: number;
      decreased: number;
      becameZero: number;
      // 未登録の商品コード(先頭10件)
      unknownCodes: string[];
    }
  | { ok: false; error: string };

// EV-05 手順2〜5: 見出し・行のチェック、商品マスタを引く、今の在庫と比べる。確認と登録の両方で呼ぶ
export const planStockImport = async (header: string[], rows: CsvRow[]): Promise<StockImportPlan> => {
  const parsed = parseStockCsv(header, rows);
  if (!parsed.ok) return parsed;
  return planParsedStocks(parsed);
};

// EV-05 手順4・5(CSV・API の共通): 整えた在庫を商品マスタ・今の在庫と比べて分ける。API の取り込み(EV-09)からも呼ぶ
export const planParsedStocks = async (parsed: Extract<ParsedStockCsv, { ok: true }>): Promise<StockImportPlan> => {
  // 手順4 CH-08 商品コードで商品マスタを引く(読み替えの表も見る)
  const codes = [...new Set(parsed.entries.filter((e) => e.stock).map((e) => e.productCode))];
  const products = await resolveProductCodes("crossmall", codes);

  // 手順5 今の在庫
  const productIds = [...new Set([...products.values()].map((p) => p.id))];
  const levelRows =
    productIds.length === 0
      ? []
      : await query(
          (sql) => sql<{ product_id: string; quantity: number; allocated_quantity: number | null; available_quantity: number | null }[]>`
            select product_id, quantity, allocated_quantity, available_quantity from inventory_levels
            where location_code = ${DEFAULT_LOCATION_CODE} and product_id = any(${productIds}::uuid[])`,
          { timeoutMs: 30_000 }
        );
  const levels = new Map(levelRows.map((l) => [l.product_id, l]));

  // 読み替えで2つのコードが同じ商品になった場合は、2回目をエラーにする(CH-11)
  const firstLineByProduct = new Map<string, number>();
  const entries: StockPlanEntry[] = parsed.entries.map((e) => {
    if (!e.stock) return { ...e, kind: "error", productId: null, productName: "", previousQuantity: null };
    const product = products.get(e.productCode);
    if (!product) return { ...e, kind: "skip", productId: null, productName: "", previousQuantity: null };
    const first = firstLineByProduct.get(product.id);
    if (first !== undefined)
      return {
        ...e,
        stock: null,
        errors: [`${first}行目と同じ商品です（読み替えのコード）`],
        kind: "error",
        productId: product.id,
        productName: product.name,
        previousQuantity: null,
      };
    firstLineByProduct.set(product.id, e.line);
    const current = levels.get(product.id);
    const base = { ...e, productId: product.id, productName: product.name, previousQuantity: current?.quantity ?? null };
    if (!current) return { ...base, kind: "add" };
    const same =
      current.quantity === e.stock.quantity &&
      current.allocated_quantity === e.stock.allocatedQuantity &&
      current.available_quantity === e.stock.availableQuantity;
    return { ...base, kind: same ? "same" : "update" };
  });

  const count = (k: StockPlanKind) => entries.filter((e) => e.kind === k).length;
  const matched = entries.filter((e) => e.stock && e.productId && e.kind !== "error");
  const unknownCodes = [...new Set(entries.filter((e) => e.kind === "skip").map((e) => e.productCode))];
  return {
    ok: true,
    dataRowCount: parsed.dataRowCount,
    unusedColumns: parsed.unusedColumns,
    entries,
    counts: { add: count("add"), change: count("update"), same: count("same"), delete: 0, skip: count("skip"), error: count("error") },
    matchedCount: matched.length,
    increased: matched.filter((e) => e.previousQuantity !== null && e.stock!.quantity > e.previousQuantity).length,
    decreased: matched.filter((e) => e.previousQuantity !== null && e.stock!.quantity < e.previousQuantity).length,
    becameZero: matched.filter((e) => e.stock!.quantity === 0 && e.previousQuantity !== 0).length,
    unknownCodes: unknownCodes.slice(0, UNKNOWN_CODES_SHOWN),
  };
};

// 確認の画面に返す行(エラー → 更新 → 新規 → 未登録 の順に、区分ごとに最大200行)
export type StockPreviewRow = {
  line: number;
  kind: StockPlanKind;
  productCode: string;
  productName: string;
  detail: string;
  warning: string | null;
};

export const previewStockRows = (entries: StockPlanEntry[]): StockPreviewRow[] =>
  (["error", "update", "add", "skip"] as const).flatMap((kind) =>
    entries
      .filter((e) => e.kind === kind)
      .slice(0, STOCK_PREVIEW_ROWS_PER_KIND)
      .map((e) => ({
        line: e.line,
        kind: e.kind,
        productCode: e.productCode,
        productName: e.productName,
        detail:
          e.kind === "error"
            ? e.errors.join("／")
            : e.kind === "skip"
              ? "商品マスタに無いため登録しません"
              : `在庫数 ${e.previousQuantity ?? "（なし）"} → ${e.stock?.quantity ?? ""}`,
        warning: e.warnings.length > 0 ? e.warnings.join("／") : null,
      }))
  );

const chunks = <T>(list: T[]): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += CHUNK_SIZE) out.push(list.slice(i, i + CHUNK_SIZE));
  return out;
};

// EV-06 手順2・3: 一致した商品ごとに在庫を上書きする(呼ぶ側のトランザクションの中で動かす)。
// previous_quantity に今の quantity を移し、synced_at を今にする。CSVに出てこなかった商品の在庫は変えない。
// API の取り込み(EV-09)からも同じ関数を呼ぶ。上書きした品数を返す
export const applyStocks = async (
  tx: TransactionSql,
  stocks: (NormalizedStock & { productId: string })[]
): Promise<number> => {
  let saved = 0;
  for (const chunk of chunks(stocks)) {
    const records = JSON.stringify(
      chunk.map((s) => ({
        product_id: s.productId,
        location_code: s.locationCode,
        quantity: s.quantity,
        allocated_quantity: s.allocatedQuantity,
        available_quantity: s.availableQuantity,
      }))
    );
    const rows = await tx<{ id: string }[]>`
      insert into inventory_levels (product_id, location_code, quantity, allocated_quantity, available_quantity, synced_at)
      select d.product_id, d.location_code, d.quantity, d.allocated_quantity, d.available_quantity, now()
      from jsonb_to_recordset(${records}::text::jsonb) as d (
        product_id uuid, location_code text, quantity integer, allocated_quantity integer, available_quantity integer
      )
      on conflict (product_id, location_code) do update set
        previous_quantity = inventory_levels.quantity,
        quantity = excluded.quantity,
        allocated_quantity = excluded.allocated_quantity,
        available_quantity = excluded.available_quantity,
        synced_at = excluded.synced_at
      returning id`;
    saved += rows.length;
  }
  return saved;
};

// 確認の結果から、登録する在庫(一致した商品の行)を取り出す
export const stocksToApply = (entries: StockPlanEntry[]): (NormalizedStock & { productId: string })[] =>
  entries.flatMap((e) =>
    e.stock && e.productId && (e.kind === "add" || e.kind === "update" || e.kind === "same")
      ? [{ ...e.stock, productId: e.productId }]
      : []
  );

// ---- 一覧(EV-07) ----

// 2026-12-14 追記: 店舗(store)・ネット(main)・合計を並べる(B-01 02 G05 の 0.7 追記、【仮】B-01-仮-42)。
// 店舗・ネットのどちらかに在庫の行がある商品を出す。引当済み・販売可能・前回との差はネットの値
export type InventoryListItem = {
  productId: string;
  productCode: string;
  name: string;
  // 店舗の在庫(行が無ければ null)
  storeQuantity: number | null;
  // ネット(CROSS MALL)の在庫(行が無ければ null)
  quantity: number | null;
  // 合計(無いほうは0として足す)
  totalQuantity: number;
  allocatedQuantity: number | null;
  availableQuantity: number | null;
  previousQuantity: number | null;
};

// 在庫の状態(2026-12-22 G05 の見直し。合計の数で分ける)。900以上は A-05 と同じ「仮の数の見込み」(A-05-仮-09)
export const STOCK_STATES = ["negative", "zero", "normal", "placeholder"] as const;
export type StockState = (typeof STOCK_STATES)[number];
export const isStockState = (v: string): v is StockState => (STOCK_STATES as readonly string[]).includes(v);
const PH = INVENTORY_KPI_DEFAULTS.placeholderMinQty;
const stateCond = (sql: Sql, state: StockState | "") => {
  const t = sql`(coalesce(m.quantity, 0) + coalesce(s.quantity, 0))`;
  if (state === "negative") return sql`and ${t} < 0`;
  if (state === "zero") return sql`and ${t} = 0`;
  if (state === "normal") return sql`and ${t} between 1 and ${PH - 1}`;
  if (state === "placeholder") return sql`and ${t} >= ${PH}`;
  return sql``;
};

export type InventoryFilter = { q: string; category: string; state: StockState | "" };

// EV-07 手順2: products に inventory_levels の main・store をそれぞれ結んで読む。商品コード順に100件。
// 状態(マイナス・0・1〜899・900以上)は合計の数で絞る(前の「在庫0のみ」は state=zero)
export const listInventory = async (
  filter: InventoryFilter,
  page: number
): Promise<{ total: number; items: InventoryListItem[] }> => {
  const like = filter.q ? `%${escapeLike(filter.q)}%` : null;
  const from = (sql: Sql) => sql`
    from products p
    left join inventory_levels m on m.product_id = p.id and m.location_code = ${DEFAULT_LOCATION_CODE}
    left join inventory_levels s on s.product_id = p.id and s.location_code = ${STORE_LOCATION_CODE}
    where (m.id is not null or s.id is not null)
      ${filter.category ? sql`and p.category_code = ${filter.category}` : sql``}
      ${stateCond(sql, filter.state)}
      ${like ? sql`and (p.product_code ilike ${like} or p.name ilike ${like} or p.jan_code ilike ${like})` : sql``}`;
  const countRows = await query((sql) => sql<{ n: number }[]>`select count(*)::int as n ${from(sql)}`);
  const rows = await query(
    (sql) => sql<
      {
        product_id: string;
        product_code: string;
        name: string;
        store_quantity: number | null;
        quantity: number | null;
        allocated_quantity: number | null;
        available_quantity: number | null;
        previous_quantity: number | null;
      }[]
    >`
      select p.id as product_id, p.product_code, p.name, s.quantity as store_quantity, m.quantity,
             m.allocated_quantity, m.available_quantity, m.previous_quantity
      ${from(sql)}
      order by p.product_code limit ${INVENTORY_PAGE_SIZE} offset ${(page - 1) * INVENTORY_PAGE_SIZE}`
  );
  return {
    total: countRows[0]?.n ?? 0,
    items: rows.map((r) => ({
      productId: r.product_id,
      productCode: r.product_code,
      name: r.name,
      storeQuantity: r.store_quantity,
      quantity: r.quantity,
      totalQuantity: (r.store_quantity ?? 0) + (r.quantity ?? 0),
      allocatedQuantity: r.allocated_quantity,
      availableQuantity: r.available_quantity,
      previousQuantity: r.previous_quantity,
    })),
  };
};

// G05 の状態ごとの品数(2026-12-22)。filter の状態は使わず、検索・分類だけで数える
export const countInventoryStates = async (filter: { q: string; category: string }): Promise<Record<StockState, number>> => {
  const like = filter.q ? `%${escapeLike(filter.q)}%` : null;
  const [r] = await query(
    (sql) => sql<Record<StockState, number>[]>`
      with t as (
        select coalesce(m.quantity, 0) + coalesce(s.quantity, 0) as q
        from products p
        left join inventory_levels m on m.product_id = p.id and m.location_code = ${DEFAULT_LOCATION_CODE}
        left join inventory_levels s on s.product_id = p.id and s.location_code = ${STORE_LOCATION_CODE}
        where (m.id is not null or s.id is not null)
          ${filter.category ? sql`and p.category_code = ${filter.category}` : sql``}
          ${like ? sql`and (p.product_code ilike ${like} or p.name ilike ${like} or p.jan_code ilike ${like})` : sql``}
      )
      select count(*) filter (where q < 0)::int as negative, count(*) filter (where q = 0)::int as zero,
             count(*) filter (where q between 1 and ${PH - 1})::int as normal, count(*) filter (where q >= ${PH})::int as placeholder
      from t`
  );
  return r ?? { negative: 0, zero: 0, normal: 0, placeholder: 0 };
};

// EV-07 手順3: 在庫の時点(その置き場所の synced_at の最も新しい時刻)。まだ取り込んでいなければ null。
// 置き場所を分けたので、既定はネット(main)だけを見る(店舗の取り込みで CROSS MALL の時点が新しく見えないように。B-01 01 13章)
export const getLatestStockSyncedAt = async (locationCode: string = DEFAULT_LOCATION_CODE): Promise<Date | null> => {
  const rows = await query(
    (sql) => sql<{ at: Date | null }[]>`select max(synced_at) as at from inventory_levels where location_code = ${locationCode}`
  );
  return rows[0]?.at ?? null;
};

// CH-12 在庫の取り込みが古すぎるか(24時間を超えたら true)。D-02 も同じ基準を使う
export const isStockStale = (syncedAt: Date, now: Date = new Date()): boolean =>
  now.getTime() - syncedAt.getTime() > STOCK_STALE_HOURS * 60 * 60 * 1000;

// 在庫の時点から何日たったか(「◯日前の在庫です」の表示。1日未満は 0)
export const stockAgeDays = (syncedAt: Date, now: Date = new Date()): number =>
  Math.floor((now.getTime() - syncedAt.getTime()) / (24 * 60 * 60 * 1000));

// ---- ほかの機能が使う関数(EV-08) ----

export type StockInfo = {
  quantity: number;
  // 引き当て可能な数(CSVに無ければ null。D-02 は null なら quantity を使う)
  available: number | null;
  // 在庫の時点(取り込んだ時刻)
  syncedAt: Date;
};

// D-02 在庫数を引く。まだ取り込んでいなければ null(「在庫数が分かりません」。0 とは言わない)
export const getStock = async (productId: string): Promise<StockInfo | null> => {
  if (!UUID_PATTERN.test(productId)) return null;
  const rows = await query(
    (sql) => sql<{ quantity: number; available_quantity: number | null; synced_at: Date }[]>`
      select quantity, available_quantity, synced_at from inventory_levels
      where product_id = ${productId} and location_code = ${DEFAULT_LOCATION_CODE}`
  );
  const r = rows[0];
  if (!r) return null;
  // B-02 0.6: CSVに引き当て可能な数が無いときは、このシステムで出荷待ちに確保した数を引いた「売れる在庫」を返す
  // (在庫を管理していない商品〔999以上〕は引かない。B-02 01 10.3、【仮】B-02-仮-25)
  if (r.available_quantity === null && r.quantity < SHIPPING_RULES.unmanagedStockMin) {
    const reserved = await getReservedQuantity(productId);
    if (reserved > 0) return { quantity: r.quantity, available: r.quantity - reserved, syncedAt: r.synced_at };
  }
  return { quantity: r.quantity, available: r.available_quantity, syncedAt: r.synced_at };
};
