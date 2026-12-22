// 在庫の引当・出荷指示・送り状データ(B-02 01 10章 版0.6、03 EV-11〜EV-15、04 CH-21〜CH-27)。サーバーだけで使う。
// 権限チェックはしない(呼ぶ側の画面・操作で requireAccess("orders") を済ませている前提)。
// このシステムの引当は「出荷待ちの注文で確保した数」を持つだけで、CROSS MALL の在庫(inventory_levels.quantity)は書き換えない。
// 売れる在庫 = 在庫数 − 確保済み(出荷待ち＋出荷済みで、まだ次の在庫CSVを取り込んでいない分)。
// スクロール360から出す注文(B-02 のルール scroll360_only)は対象にしない(スクロール360への出荷の依頼は作らない。2026-11-08 決定)。
import { query, transaction, type Sql, type SqlFragment, type SqlLike } from "@/utils/db";
import { DEFAULT_LOCATION_CODE } from "@/utils/crossmall/csvMapping";
import { SHOP_LABELS, type Shop } from "@/utils/crossmall/types";
import { addDays } from "@/utils/holidays";
import { combineDateTimeJST, todayJST } from "@/utils/jst";
import {
  SHIPPING_RULES,
  decideAllocation,
  decideSlipType,
  decideTimeCode,
  isSlipType,
  type AllocationItem,
  type ShipmentStatus,
  type SlipOrder,
  type SlipType,
  type StockForAllocation,
  slipAddressProblem,
} from "@/utils/shippingRules";
import { completeTasksBySource, createTask } from "@/utils/tasks";

export const SHIPPING_URL = "/admin/orders/shipping";
// 印刷の画面は /print で終わるパスにする(管理画面の左メニューを出さないため。AdminSidebar)
export const PICKING_URL = "/admin/orders/shipping/print";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const validShipmentIds = (ids: string[]): string[] => [...new Set(ids.filter((id) => UUID_PATTERN.test(id)))];

// 1つのトランザクションで2人が同時に引き当てないための鍵
const ALLOCATION_LOCK = "B-02 shipments allocation";

// ---- 確保済みの数(売れる在庫の計算。D-02 も使う) ----

// 商品ごとの確保済みの数: 出荷待ち＋出荷済みで、まだ次の在庫CSVを取り込んでいない(出荷した時刻が在庫の時点より後の)分
const reservedSql = (sql: SqlLike, productIds: string[] | null) => sql<{ product_id: string; n: number }[]>`
  select si.product_id, sum(si.quantity)::int as n
  from shipment_items si
  join shipments s on s.id = si.shipment_id
  left join inventory_levels l on l.product_id = si.product_id and l.location_code = ${DEFAULT_LOCATION_CODE}
  where si.product_id is not null
    ${productIds ? sql`and si.product_id = any(${productIds}::uuid[])` : sql``}
    and (s.status = 'allocated' or (s.status = 'shipped' and (l.synced_at is null or s.shipped_at > l.synced_at)))
  group by si.product_id`;

// D-02 など: その商品の確保済みの数(無ければ 0)
export const getReservedQuantity = async (productId: string): Promise<number> => {
  if (!UUID_PATTERN.test(productId)) return 0;
  const rows = await query((sql) => reservedSql(sql, [productId]));
  return rows[0]?.n ?? 0;
};

// ---- EV-11 引き当てる(受注CSVの登録の後・在庫CSVの登録の後・毎朝の定期処理・G03 の「引き当て直す」) ----

export type AllocationResult = {
  // 新しく確保した注文・在庫不足の注文・引当を解いた注文・CROSS MALL で出荷済みになった注文の数
  allocated: number;
  short: number;
  released: number;
  autoShipped: number;
};

type TargetOrder = {
  id: string;
  import_batch_id: string | null;
  payment_method: string | null;
  raw_row: unknown;
};

type TargetItem = {
  order_id: string;
  line_no: number;
  product_id: string | null;
  product_code: string;
  product_name: string;
  option_text: string | null;
  quantity: number;
};

export const runShipmentAllocation = async (): Promise<AllocationResult> => {
  const from = combineDateTimeJST(addDays(todayJST(), -(SHIPPING_RULES.targetDays - 1)), "00:00");
  return transaction(
    async (tx) => {
      await tx`select pg_advisory_xact_lock(hashtext(${ALLOCATION_LOCK}))`;

      // 手順1: CROSS MALL で出荷済みになった注文(出荷日が入った)は、出荷済みにする
      const autoShipped = await tx<{ id: string }[]>`
        update shipments s set status = 'shipped', shipped_at = now()
        from orders o
        where o.id = s.order_id and s.status = 'allocated' and o.shipped_on is not null
        returning s.id`;

      // 手順2: 出荷できなくなった注文の引当を解く(CH-21。行は「引当を解いた」で残す)
      const released = await tx<{ id: string }[]>`
        update shipments s set status = 'cancelled', cancelled_at = now(),
          cancel_reason = case
            when o.is_cancelled then 'キャンセルされました'
            when o.exception_status = 'open' then '例外注文になりました'
            when exists (select 1 from order_exceptions e where e.order_id = o.id and e.rule_code = 'scroll360_only' and e.still_matches)
              then 'スクロール360から出す注文です'
            else '受注を取り込み直したため、引き当て直します'
          end
        from orders o
        where o.id = s.order_id and s.status = 'allocated'
          and (o.is_cancelled or o.exception_status = 'open'
               or exists (select 1 from order_exceptions e where e.order_id = o.id and e.rule_code = 'scroll360_only' and e.still_matches)
               or (s.csv_exported_at is null and o.import_batch_id is distinct from s.order_import_batch_id))
        returning s.id`;

      // 手順3: 在庫不足の印は毎回作り直す(在庫が入れば確保できるため)
      await tx`delete from shipments where status = 'short'`;

      // 手順4: 対象の注文(CH-21)。お届け希望日の近い順 → 注文日時の古い順に確保する
      const orders = await tx<TargetOrder[]>`
        select o.id, o.import_batch_id, o.payment_method, o.raw_row
        from orders o
        where not o.is_cancelled and o.shipped_on is null and o.exception_status <> 'open'
          and o.ordered_at >= ${from}
          and not exists (select 1 from order_exceptions e where e.order_id = o.id and e.rule_code = 'scroll360_only' and e.still_matches)
          and not exists (select 1 from shipments s where s.order_id = o.id and s.status in ('allocated', 'shipped'))
        order by o.requested_delivery_date asc nulls last, o.ordered_at, o.crossmall_order_no`;
      const result: AllocationResult = { allocated: 0, short: 0, released: released.length, autoShipped: autoShipped.length };
      if (orders.length === 0) return result;

      const orderIds = orders.map((o) => o.id);
      const items = await tx<TargetItem[]>`
        select order_id, line_no, product_id, product_code, product_name, option_text, quantity
        from order_items where order_id = any(${orderIds}::uuid[]) and quantity > 0
        order by order_id, line_no`;
      const productIds = [...new Set(items.map((i) => i.product_id).filter((p): p is string => Boolean(p)))];
      const stockRows =
        productIds.length > 0
          ? await tx<{ product_id: string; quantity: number }[]>`
              select product_id, quantity from inventory_levels
              where location_code = ${DEFAULT_LOCATION_CODE} and product_id = any(${productIds}::uuid[])`
          : [];
      const stocks = new Map<string, StockForAllocation>(stockRows.map((r) => [r.product_id, { quantity: r.quantity }]));
      const reservedRows = productIds.length > 0 ? await reservedSql(tx, productIds) : [];
      const reserved = new Map(reservedRows.map((r) => [r.product_id, r.n]));

      // 手順5: 注文ごとに、全部の明細を確保できるかを決める(CH-22〜CH-24)
      const itemsByOrder = new Map<string, TargetItem[]>();
      for (const i of items) itemsByOrder.set(i.order_id, [...(itemsByOrder.get(i.order_id) ?? []), i]);
      const shipmentRows: {
        order_id: string;
        status: "allocated" | "short";
        short_reason: string | null;
        slip_type: SlipType;
        delivery_time_code: string | null;
        order_import_batch_id: string | null;
      }[] = [];
      for (const o of orders) {
        const list = itemsByOrder.get(o.id) ?? [];
        if (list.length === 0) continue;
        const allocItems: AllocationItem[] = list.map((i) => ({
          lineNo: i.line_no,
          productId: i.product_id,
          productCode: i.product_code,
          quantity: i.quantity,
        }));
        const decision = decideAllocation(allocItems, stocks, reserved);
        if (decision.ok) {
          for (const i of list) if (i.product_id) reserved.set(i.product_id, (reserved.get(i.product_id) ?? 0) + i.quantity);
          result.allocated += 1;
        } else result.short += 1;
        shipmentRows.push({
          order_id: o.id,
          status: decision.ok ? "allocated" : "short",
          short_reason: decision.ok ? null : decision.reason.slice(0, 1000),
          slip_type: decideSlipType(o.raw_row, o.payment_method),
          delivery_time_code: decideTimeCode(o.raw_row),
          order_import_batch_id: o.import_batch_id,
        });
      }
      if (shipmentRows.length === 0) return result;

      // 手順6: 出荷指示と明細を書く
      const saved = await tx<{ id: string; order_id: string }[]>`
        insert into shipments (order_id, status, short_reason, slip_type, delivery_time_code, order_import_batch_id, allocated_at)
        select d.order_id, d.status, d.short_reason, d.slip_type, d.delivery_time_code, d.order_import_batch_id,
               case when d.status = 'allocated' then now() else null end
        from jsonb_to_recordset(${JSON.stringify(shipmentRows)}::text::jsonb) as d (
          order_id uuid, status text, short_reason text, slip_type text, delivery_time_code text, order_import_batch_id uuid
        )
        returning id, order_id`;
      const shipmentByOrder = new Map(saved.map((s) => [s.order_id, s.id]));
      const itemRows = items
        .filter((i) => shipmentByOrder.has(i.order_id))
        .map((i) => ({
          shipment_id: shipmentByOrder.get(i.order_id),
          line_no: i.line_no,
          product_id: i.product_id,
          product_code: i.product_code,
          product_name: i.product_name,
          option_text: i.option_text,
          quantity: i.quantity,
        }));
      if (itemRows.length > 0) {
        await tx`
          insert into shipment_items (shipment_id, line_no, product_id, product_code, product_name, option_text, quantity)
          select d.shipment_id, d.line_no, d.product_id, d.product_code, d.product_name, d.option_text, d.quantity
          from jsonb_to_recordset(${JSON.stringify(itemRows)}::text::jsonb) as d (
            shipment_id uuid, line_no integer, product_id uuid, product_code text, product_name text, option_text text,
            quantity integer
          )`;
      }
      return result;
    },
    { timeoutMs: 55_000 }
  );
};

// ---- タスク(B-02 01 10.5) ----

const TASK_TYPE = "shipment_check";
const TASK_SOURCE_FEATURE = "B-02";
const TASK_SOURCE_ID = "shipping";

// shortNoMaster・shipped7days は G03 のタイル用(2026-12-22 G03 の見直し)
export type ShipmentCounts = {
  allocated: number;
  short: number;
  shippedToday: number;
  exportedWaiting: number;
  shortNoMaster: number;
  shipped7days: number;
};

export const countShipments = async (): Promise<ShipmentCounts> => {
  const [r] = await query(
    (sql) => sql<ShipmentCounts[]>`
      select count(*) filter (where status = 'allocated')::int as allocated,
             count(*) filter (where status = 'short')::int as short,
             count(*) filter (where status = 'shipped'
                              and (shipped_at at time zone 'Asia/Tokyo')::date = ${todayJST()}::date)::int as "shippedToday",
             count(*) filter (where status = 'allocated' and csv_exported_at is not null)::int as "exportedWaiting",
             count(*) filter (where status = 'short' and short_reason like '商品マスタに無い商品%')::int as "shortNoMaster",
             count(*) filter (where status = 'shipped' and shipped_at >= now() - interval '7 days')::int as "shipped7days"
      from shipments`
  );
  return r ?? { allocated: 0, short: 0, shippedToday: 0, exportedWaiting: 0, shortNoMaster: 0, shipped7days: 0 };
};

// 出荷待ち・在庫不足の数で、タスクを出し直す(1件だけ)。どちらも0件なら完了にする。失敗してもエラーにしない
export const syncShipmentTask = async (): Promise<ShipmentCounts | null> => {
  try {
    const c = await countShipments();
    if (c.allocated === 0 && c.short === 0) {
      await completeTasksBySource(TASK_SOURCE_FEATURE, TASK_SOURCE_ID, { types: [TASK_TYPE], note: "出荷待ち・在庫不足の注文が0件になりました" });
      return c;
    }
    await createTask({
      type: TASK_TYPE,
      title: `【出荷】出荷待ち ${c.allocated} 件・在庫不足 ${c.short} 件`,
      body:
        "エージェントが、例外の無い注文の在庫を確保し、出荷指示を作りました。出荷指示の画面でピッキングリストを印刷し、送り状のCSVを出力してください。" +
        (c.short > 0 ? "在庫が足りない注文は、入荷の予定を確かめてお客様への連絡を検討してください。" : ""),
      assigneeFeatureKey: "orders",
      sourceFeature: TASK_SOURCE_FEATURE,
      sourceId: TASK_SOURCE_ID,
      linkUrl: SHIPPING_URL,
    });
    return c;
  } catch (e) {
    console.error("出荷指示のタスクを出せませんでした:", e instanceof Error ? e.message : e);
    return null;
  }
};

// 引き当てて、タスクを出し直す(受注・在庫の取り込みの後に呼ぶ。失敗してもエラーにしない)
export const allocateAndSyncTask = async (): Promise<AllocationResult | null> => {
  let result: AllocationResult | null = null;
  try {
    result = await runShipmentAllocation();
  } catch (e) {
    console.error("在庫を引き当てられませんでした:", e instanceof Error ? e.message : e);
  }
  await syncShipmentTask();
  return result;
};

// ---- 毎朝の定期処理(00_共通設計 7.1 の4番目。B-02 例外注文の調べ直しの後) ----

export const SHIPMENT_ALLOCATION_JOB = "shipment_allocation";

export const runShipmentAllocationJob = async (): Promise<Record<string, unknown>> => {
  const r = await runShipmentAllocation();
  const counts = await syncShipmentTask();
  return { ...r, waiting: counts?.allocated ?? null, shortTotal: counts?.short ?? null };
};

// ---- G03 一覧(EV-12) ----

export type ShipmentItemView = {
  lineNo: number;
  productId: string | null;
  productCode: string;
  productName: string;
  optionText: string | null;
  quantity: number;
  // 在庫数(在庫の行が無ければ null)と、売れる在庫(在庫数 − 確保済み)
  stock: number | null;
  sellable: number | null;
};

export type ShipmentView = {
  id: string;
  orderId: string;
  status: ShipmentStatus;
  shortReason: string | null;
  slipType: SlipType;
  deliveryTimeCode: string | null;
  allocatedAt: Date | null;
  csvExportedAt: Date | null;
  csvExportCount: number;
  shippedAt: Date | null;
  shippedByName: string | null;
  cancelledAt: Date | null;
  cancelReason: string | null;
  shop: Shop;
  crossmallOrderNo: string;
  shopOrderNo: string | null;
  orderedAt: Date;
  requestedDeliveryDate: string | null;
  customerName: string;
  shipName: string;
  shipPostalCode: string | null;
  shipAddress1: string | null;
  shipPhone: string | null;
  items: ShipmentItemView[];
};

type ShipmentRow = {
  id: string;
  order_id: string;
  status: ShipmentStatus;
  short_reason: string | null;
  slip_type: string;
  delivery_time_code: string | null;
  allocated_at: Date | null;
  csv_exported_at: Date | null;
  csv_export_count: number;
  shipped_at: Date | null;
  shipped_by_name: string | null;
  cancelled_at: Date | null;
  cancel_reason: string | null;
  shop: Shop;
  crossmall_order_no: string;
  shop_order_no: string | null;
  ordered_at: Date;
  requested_delivery_date: string | null;
  customer_name: string;
  ship_name: string;
  ship_postal_code: string | null;
  ship_address1: string | null;
  ship_phone: string | null;
};

const loadShipments = async (where: (sql: Sql) => SqlFragment, order: "plan" | "recent"): Promise<ShipmentView[]> => {
  const rows = await query(
    (sql) => sql<ShipmentRow[]>`
      select s.id, s.order_id, s.status, s.short_reason, s.slip_type, s.delivery_time_code, s.allocated_at,
             s.csv_exported_at, s.csv_export_count, s.shipped_at,
             nullif(trim(concat_ws(' ', e.last_name, e.first_name)), '') as shipped_by_name,
             s.cancelled_at, s.cancel_reason,
             o.shop, o.crossmall_order_no, o.shop_order_no, o.ordered_at,
             to_char(o.requested_delivery_date, 'YYYY-MM-DD') as requested_delivery_date,
             o.customer_name, o.ship_name, o.ship_postal_code, o.ship_address1, o.ship_phone
      from shipments s
      join orders o on o.id = s.order_id
      left join employees e on e.id = s.shipped_by
      where ${where(sql)}
      ${order === "plan"
        ? sql`order by o.requested_delivery_date asc nulls last, o.ordered_at, o.crossmall_order_no`
        : sql`order by coalesce(s.shipped_at, s.cancelled_at, s.updated_at) desc`}
      limit ${SHIPPING_RULES.listLimit}`
  );
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const items = await query(
    (sql) => sql<
      {
        shipment_id: string;
        line_no: number;
        product_id: string | null;
        product_code: string;
        product_name: string;
        option_text: string | null;
        quantity: number;
        stock: number | null;
      }[]
    >`
      select si.shipment_id, si.line_no, si.product_id, si.product_code, si.product_name, si.option_text, si.quantity,
             l.quantity as stock
      from shipment_items si
      left join inventory_levels l on l.product_id = si.product_id and l.location_code = ${DEFAULT_LOCATION_CODE}
      where si.shipment_id = any(${ids}::uuid[])
      order by si.shipment_id, si.line_no`
  );
  const productIds = [...new Set(items.map((i) => i.product_id).filter((p): p is string => Boolean(p)))];
  const reservedRows = productIds.length > 0 ? await query((sql) => reservedSql(sql, productIds)) : [];
  const reserved = new Map(reservedRows.map((r) => [r.product_id, r.n]));
  return rows.map((r) => ({
    id: r.id,
    orderId: r.order_id,
    status: r.status,
    shortReason: r.short_reason,
    slipType: isSlipType(r.slip_type) ? r.slip_type : "takkyubin",
    deliveryTimeCode: r.delivery_time_code,
    allocatedAt: r.allocated_at,
    csvExportedAt: r.csv_exported_at,
    csvExportCount: r.csv_export_count,
    shippedAt: r.shipped_at,
    shippedByName: r.shipped_by_name,
    cancelledAt: r.cancelled_at,
    cancelReason: r.cancel_reason,
    shop: r.shop,
    crossmallOrderNo: r.crossmall_order_no,
    shopOrderNo: r.shop_order_no,
    orderedAt: r.ordered_at,
    requestedDeliveryDate: r.requested_delivery_date,
    customerName: r.customer_name,
    shipName: r.ship_name,
    shipPostalCode: r.ship_postal_code,
    shipAddress1: r.ship_address1,
    shipPhone: r.ship_phone,
    items: items
      .filter((i) => i.shipment_id === r.id)
      .map((i) => ({
        lineNo: i.line_no,
        productId: i.product_id,
        productCode: i.product_code,
        productName: i.product_name,
        optionText: i.option_text,
        quantity: i.quantity,
        stock: i.stock,
        sellable: i.stock === null || !i.product_id ? null : i.stock - (reserved.get(i.product_id) ?? 0),
      })),
  }));
};

// 状態ごとの一覧。出荷待ち・在庫不足は出荷する順、出荷済み・引当を解いたものは直近7日の新しい順
export const listShipments = (status: ShipmentStatus): Promise<ShipmentView[]> => {
  if (status === "allocated" || status === "short") return loadShipments((sql) => sql`s.status = ${status}`, "plan");
  const since = combineDateTimeJST(addDays(todayJST(), -6), "00:00");
  return loadShipments(
    (sql) => sql`s.status = ${status} and coalesce(s.shipped_at, s.cancelled_at) >= ${since}`,
    "recent"
  );
};

// ---- G04 ピッキングリスト(EV-13) ----

export type PickingTotal = { productCode: string; productName: string; optionText: string | null; quantity: number; orderCount: number };

// 出荷待ちの注文と、商品ごとの合計(商品コード順)
export const getPickingList = async (): Promise<{ shipments: ShipmentView[]; totals: PickingTotal[] }> => {
  const shipments = await listShipments("allocated");
  const totals = new Map<string, PickingTotal>();
  for (const s of shipments) {
    for (const i of s.items) {
      const key = `${i.productCode}\u0000${i.optionText ?? ""}`;
      const cur = totals.get(key);
      if (cur) {
        cur.quantity += i.quantity;
        cur.orderCount += 1;
      } else totals.set(key, { productCode: i.productCode, productName: i.productName, optionText: i.optionText, quantity: i.quantity, orderCount: 1 });
    }
  }
  return {
    shipments,
    totals: [...totals.values()].sort((a, b) => (a.productCode < b.productCode ? -1 : a.productCode > b.productCode ? 1 : 0)),
  };
};

// ---- EV-14 出荷済みにする ----

// 出荷待ちのものだけを出荷済みにする(CH-21)。出荷済みにした数を返す
export const markShipmentsShipped = async (ids: string[], by: string): Promise<number> => {
  const valid = validShipmentIds(ids);
  if (valid.length === 0) return 0;
  const rows = await query(
    (sql) => sql<{ id: string }[]>`
      update shipments set status = 'shipped', shipped_at = now(), shipped_by = ${by}
      where id = any(${valid}::uuid[]) and status = 'allocated'
      returning id`
  );
  return rows.length;
};

// ---- EV-15 送り状CSV ----

export type SlipTarget = SlipOrder & { shipmentId: string; problem: string | null };

// 選んだ出荷待ちの注文を、送り状の形で読む(出荷待ちでないものは除く)
export const loadSlipTargets = async (ids: string[]): Promise<SlipTarget[]> => {
  const valid = validShipmentIds(ids);
  if (valid.length === 0) return [];
  const rows = await query(
    (sql) => sql<
      {
        id: string;
        slip_type: string;
        delivery_time_code: string | null;
        crossmall_order_no: string;
        shop: Shop;
        shop_order_no: string | null;
        requested_delivery_date: string | null;
        ship_name: string;
        ship_postal_code: string | null;
        ship_prefecture: string | null;
        ship_address1: string | null;
        ship_address2: string | null;
        ship_phone: string | null;
        total: number;
        tax: number;
      }[]
    >`
      select s.id, s.slip_type, s.delivery_time_code, o.crossmall_order_no, o.shop, o.shop_order_no,
             to_char(o.requested_delivery_date, 'YYYY-MM-DD') as requested_delivery_date,
             o.ship_name, o.ship_postal_code, o.ship_prefecture, o.ship_address1, o.ship_address2, o.ship_phone, o.total, o.tax
      from shipments s join orders o on o.id = s.order_id
      where s.id = any(${valid}::uuid[]) and s.status = 'allocated'
      order by o.requested_delivery_date asc nulls last, o.ordered_at, o.crossmall_order_no`
  );
  if (rows.length === 0) return [];
  const items = await query(
    (sql) => sql<{ shipment_id: string; product_code: string; product_name: string; quantity: number }[]>`
      select shipment_id, product_code, product_name, quantity from shipment_items
      where shipment_id = any(${rows.map((r) => r.id)}::uuid[]) order by shipment_id, line_no`
  );
  return rows.map((r) => ({
    shipmentId: r.id,
    // CH-27 届け先がそろっているか
    problem: slipAddressProblem({
      shipName: r.ship_name,
      shipPostalCode: r.ship_postal_code,
      shipAddress1: r.ship_address1,
      shipPhone: r.ship_phone,
    }),
    crossmallOrderNo: r.crossmall_order_no,
    shopLabel: SHOP_LABELS[r.shop],
    shopOrderNo: r.shop_order_no,
    slipType: isSlipType(r.slip_type) ? r.slip_type : "takkyubin",
    deliveryTimeCode: r.delivery_time_code,
    requestedDeliveryDate: r.requested_delivery_date,
    shipName: r.ship_name,
    shipPostalCode: r.ship_postal_code,
    shipPrefecture: r.ship_prefecture,
    shipAddress1: r.ship_address1,
    shipAddress2: r.ship_address2,
    shipPhone: r.ship_phone,
    total: r.total,
    tax: r.tax,
    items: items
      .filter((i) => i.shipment_id === r.id)
      .map((i) => ({ productCode: i.product_code, productName: i.product_name, quantity: i.quantity })),
  }));
};

// 送り状CSVを出力した印を付ける
export const markSlipsExported = async (ids: string[]): Promise<void> => {
  const valid = validShipmentIds(ids);
  if (valid.length === 0) return;
  await query(
    (sql) => sql`
      update shipments set csv_exported_at = now(), csv_export_count = csv_export_count + 1
      where id = any(${valid}::uuid[]) and status = 'allocated'`
  );
};
