// B-03 在庫の増減の記録(inventory_movements)と、アプリの中の在庫(理論在庫)への反映(B-03 01 4.1・6.1・7章 版0.5、
// 03 EV-01〜EV-07、04 CH-01〜CH-09)。サーバーだけで使う。権限チェックはしない(呼ぶ側の画面・操作で済ませている前提)。
// 記録したら inventory_levels.quantity(と引き当て可能な数)に増減の数を足し、取消したら引く。
// 在庫の正は CROSS MALL のまま。次に在庫CSVを取り込む(B-01 applyStocks)と CROSS MALL の値で上書きされる(01 7章)。
import { query, transaction, type SqlLike, type TransactionSql } from "@/utils/db";
import { isUniqueViolation } from "@/utils/dbErrors";
import { DEFAULT_LOCATION_CODE } from "@/utils/crossmall/csvMapping";
import { addDays } from "@/utils/holidays";
import { todayJST } from "@/utils/jst";
import { escapeLike, isValidDateStr } from "@/utils/textNormalize";

export const MOVEMENT_NEW_URL = "/inventory/movements/new";
export const MOVEMENT_ADMIN_URL = "/admin/inventory/movements";

// ---- 定数(値は 00_仮決め一覧 B-03 で確かめる) ----

export const MOVEMENT_RULES = {
  // 【仮】B-03-仮-03 さかのぼれる日数・取消の期限
  backDays: 30,
  cancelDays: 30,
  // CH-03 1回に登録できる数(画面)
  quantityMax: 9999,
  // CH-08
  reasonMax: 200,
  // EV-03 商品の検索
  searchMinChars: 2,
  searchLimit: 20,
  // EV-05 履歴の件数
  listLimit: 100,
  // G01 に出す返品の明細の件数
  returnItemsLimit: 50,
} as const;

export const MOVEMENT_TYPES = {
  purchase_receipt: "仕入れの入荷",
  production_receipt: "完成品の受け入れ",
  return_receipt: "返品の入荷",
  return_damaged: "返品（戻せない）",
  stocktake_adjust: "棚卸の差",
  manual_adjust: "手での調整",
} as const;
export type MovementType = keyof typeof MOVEMENT_TYPES;
export const isMovementType = (v: string): v is MovementType => Object.hasOwn(MOVEMENT_TYPES, v);

export type MovementSourceType = "delivery_slip" | "production_order" | "return_request_item" | "stocktake_count" | "manual";

// CH-07 画面(G02)から取消できない元(元の画面で検収・棚卸を取消す)
const SYSTEM_SOURCES: readonly MovementSourceType[] = ["delivery_slip", "stocktake_count"];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v: string): boolean => UUID.test(v);

// 呼んだ側の画面にそのまま出せる文を持つエラー(CH-01〜CH-09)
export class MovementError extends Error {}

// ---- EV-01 増減を記録する ----

export type MovementInput = {
  productId: string;
  type: MovementType;
  // 符号付きの増減の数(return_damaged は 0)
  quantity: number;
  // return_damaged の戻らなかった数
  noteQuantity?: number | null;
  occurredOn: string;
  sourceType: MovementSourceType;
  sourceId: string | null;
  reason?: string | null;
  by: string | null;
  // 画面から選んだ商品は在籍中だけ(CH-01)。検収・製造指示から呼ぶときは false
  requireActiveProduct?: boolean;
};

// CH-02 種類と元の組み合わせ
const SOURCES_OF: Record<MovementType, readonly MovementSourceType[]> = {
  purchase_receipt: ["delivery_slip"],
  production_receipt: ["production_order", "manual"],
  return_receipt: ["return_request_item", "manual"],
  return_damaged: ["return_request_item", "manual"],
  stocktake_adjust: ["stocktake_count"],
  manual_adjust: ["manual"],
};

// CH-02〜CH-04・CH-08(DB を見ないもの)
const validate = (v: MovementInput, today: string): void => {
  if (!SOURCES_OF[v.type].includes(v.sourceType)) throw new MovementError("種類と元の組み合わせが正しくありません。");
  if (v.sourceType === "manual" ? v.sourceId !== null : !v.sourceId) throw new MovementError("元の記録が分かりません。");
  const q = v.quantity;
  if (!Number.isInteger(q) || Math.abs(q) > 99_999) throw new MovementError("数が正しくありません。");
  if (v.type === "return_damaged") {
    const n = v.noteQuantity ?? 0;
    if (q !== 0 || !Number.isInteger(n) || n < 1 || n > 99_999) throw new MovementError("数が正しくありません。");
  } else if (v.type === "stocktake_adjust" || v.type === "manual_adjust") {
    if (q === 0) throw new MovementError("数は0以外にしてください。");
  } else if (q < 1) throw new MovementError("数は1以上にしてください。");
  // CH-04 今日から30日前〜今日
  if (!isValidDateStr(v.occurredOn) || v.occurredOn > today || v.occurredOn < addDays(today, -MOVEMENT_RULES.backDays))
    throw new MovementError(`日付は今日から${MOVEMENT_RULES.backDays}日前までにしてください（それより前は社長に相談してください）。`);
  const reason = v.reason ?? "";
  if (v.type === "manual_adjust" && !reason) throw new MovementError("手での調整は、理由を入力してください。");
  if (reason.length > MOVEMENT_RULES.reasonMax) throw new MovementError(`理由・メモは${MOVEMENT_RULES.reasonMax}文字以内で入力してください。`);
};

// 理論在庫に足す(在庫の行が無い商品は足さない。足したら true)
const applyToLevel = async (tx: SqlLike, productId: string, delta: number): Promise<boolean> => {
  if (delta === 0) return false;
  const rows = await tx<{ id: string }[]>`
    update inventory_levels
    set quantity = quantity + ${delta},
        available_quantity = case when available_quantity is null then null else available_quantity + ${delta} end
    where product_id = ${productId} and location_code = ${DEFAULT_LOCATION_CODE}
    returning id`;
  return rows.length > 0;
};

// 呼んだ側のトランザクション(tx)の中で呼ぶ。記録の id と、理論在庫に足したかを返す。だめなときは MovementError を投げる
export const recordMovement = async (tx: TransactionSql, v: MovementInput): Promise<{ id: string; applied: boolean }> => {
  validate(v, todayJST());
  // CH-01 商品が存在する
  const [p] = await tx<{ is_active: boolean }[]>`select is_active from products where id = ${v.productId}`;
  if (!p || (v.requireActiveProduct && !p.is_active)) throw new MovementError("商品が見つかりません。");
  // CH-05 同じ元から二重に記録しない(返品の明細は CH-09 で確かめる)
  if (v.sourceId && v.sourceType !== "return_request_item") {
    const [dup] = await tx<{ n: number }[]>`
      select count(*)::int as n from inventory_movements
      where source_type = ${v.sourceType} and source_id = ${v.sourceId} and movement_type = ${v.type} and cancelled_at is null`;
    if ((dup?.n ?? 0) > 0) throw new MovementError("この入荷はすでに記録済みです。");
  }
  const applied = await applyToLevel(tx, v.productId, v.quantity);
  try {
    const [row] = await tx<{ id: string }[]>`
      insert into inventory_movements (product_id, location_code, movement_type, quantity, note_quantity, occurred_on,
                                       source_type, source_id, reason, level_applied, created_by, updated_by)
      values (${v.productId}, ${DEFAULT_LOCATION_CODE}, ${v.type}, ${v.quantity}, ${v.noteQuantity ?? null}, ${v.occurredOn},
              ${v.sourceType}, ${v.sourceId}, ${v.reason || null}, ${applied}, ${v.by}, ${v.by})
      returning id`;
    return { id: row.id, applied };
  } catch (e) {
    if (isUniqueViolation(e, "inventory_movements_source_key")) throw new MovementError("この入荷はすでに記録済みです。");
    throw e;
  }
};

// ---- 取消(EV-07 手順3。C-02 の検収の取消からも呼ぶ) ----

// fromScreen: G02 から(CH-07 の「元が C-02・B-04 の記録は取消できない」「30日を過ぎたら取消できない」を効かせる)
export const cancelMovement = async (
  tx: TransactionSql,
  movementId: string,
  reason: string,
  by: string | null,
  { fromScreen }: { fromScreen: boolean }
): Promise<void> => {
  if (!isUuid(movementId)) throw new MovementError("記録が見つかりません。");
  const [m] = await tx<
    {
      product_id: string;
      movement_type: MovementType;
      quantity: number;
      note_quantity: number | null;
      source_type: MovementSourceType;
      source_id: string | null;
      level_applied: boolean;
      cancelled_at: Date | null;
      created_on: string;
    }[]
  >`
    select product_id, movement_type, quantity, note_quantity, source_type, source_id, level_applied, cancelled_at,
           to_char(created_at at time zone 'Asia/Tokyo', 'YYYY-MM-DD') as created_on
    from inventory_movements where id = ${movementId} for update`;
  // CH-07
  if (!m) throw new MovementError("記録が見つかりません。");
  if (m.cancelled_at) throw new MovementError("この記録はもう取消してあります。");
  if (fromScreen) {
    if (SYSTEM_SOURCES.includes(m.source_type))
      throw new MovementError("検収・棚卸の記録は、ここからは取消できません（元の画面で取消してください）。");
    if (m.created_on < addDays(todayJST(), -MOVEMENT_RULES.cancelDays))
      throw new MovementError(`登録から${MOVEMENT_RULES.cancelDays}日を過ぎた記録は取消できません。手での調整で直してください。`);
  }
  // CH-08 取消の理由
  if (!reason) throw new MovementError("取消の理由を入力してください。");
  if (reason.length > MOVEMENT_RULES.reasonMax) throw new MovementError(`取消の理由は${MOVEMENT_RULES.reasonMax}文字以内で入力してください。`);

  await tx`
    update inventory_movements set cancelled_at = now(), cancelled_by = ${by}, cancel_reason = ${reason}, updated_by = ${by}
    where id = ${movementId}`;
  // 理論在庫から引く(足していたものだけ)
  if (m.level_applied) await applyToLevel(tx, m.product_id, -m.quantity);
  // 元の記録の「入れた数」を戻す
  if (m.source_type === "return_request_item" && m.source_id) {
    const n = m.movement_type === "return_damaged" ? (m.note_quantity ?? 0) : m.quantity;
    await tx`update return_request_items set received_qty = greatest(coalesce(received_qty, 0) - ${n}, 0) where id = ${m.source_id}`;
  }
  if (m.source_type === "production_order" && m.source_id) {
    await tx`
      update production_orders set received_qty = greatest(received_qty - ${m.quantity}, 0), updated_by = ${by}
      where id = ${m.source_id}`;
  }
};

// ---- G01 の画面から登録する(EV-04) ----

export type MovementResult = { ok: true; applied: boolean } | { ok: false; error: string };

const runScreen = async (fn: (tx: TransactionSql) => Promise<boolean>): Promise<MovementResult> => {
  try {
    const applied = await transaction(fn);
    return { ok: true, applied };
  } catch (e) {
    if (e instanceof MovementError) return { ok: false, error: e.message };
    console.error("在庫の増減を登録できませんでした:", e instanceof Error ? e.message : e);
    return { ok: false, error: "登録できませんでした。時間をおいてもう一度お試しください。" };
  }
};

// 商品を選んで登録する(製造指示の無い完成品の受け入れ・返品依頼の無い返品・手での調整)
export const registerManualMovement = (v: {
  productId: string;
  type: "production_receipt" | "return_receipt" | "return_damaged" | "manual_adjust";
  // 正の数(手での調整の「減らす」は direction で)
  quantity: number;
  direction: 1 | -1;
  occurredOn: string;
  reason: string | null;
  by: string;
}): Promise<MovementResult> =>
  runScreen(async (tx) => {
    const r = await recordMovement(tx, {
      productId: v.productId,
      type: v.type,
      quantity: v.type === "return_damaged" ? 0 : v.type === "manual_adjust" ? v.quantity * v.direction : v.quantity,
      noteQuantity: v.type === "return_damaged" ? v.quantity : null,
      occurredOn: v.occurredOn,
      sourceType: "manual",
      sourceId: null,
      reason: v.reason,
      by: v.by,
      requireActiveProduct: true,
    });
    return r.applied;
  });

// 返品依頼の明細から返品の入荷を登録する(EV-04 手順4。CH-09)
export const registerReturnArrival = (v: {
  itemId: string;
  quantity: number;
  resellable: boolean;
  occurredOn: string;
  reason: string | null;
  by: string;
}): Promise<MovementResult> =>
  runScreen(async (tx) => {
    if (!isUuid(v.itemId)) throw new MovementError("返品の明細が見つかりません。");
    const [it] = await tx<{ product_id: string | null; quantity: number; received: number; return_request_id: string; status: string }[]>`
      select i.product_id, i.quantity, coalesce(i.received_qty, 0)::int as received, i.return_request_id, r.status
      from return_request_items i join return_requests r on r.id = i.return_request_id
      where i.id = ${v.itemId}
      for update of i`;
    if (!it) throw new MovementError("返品の明細が見つかりません。");
    if (it.status !== "waiting_item" && it.status !== "item_arrived") throw new MovementError("この返品は、お断り・取消になっています。");
    if (!it.product_id) throw new MovementError("商品マスタに無い商品のため、在庫に戻せません。");
    // CH-09
    if (v.quantity + it.received > it.quantity)
      throw new MovementError(`返品の依頼より多い数です（依頼 ${it.quantity}、入荷済み ${it.received}）。`);
    const r = await recordMovement(tx, {
      productId: it.product_id,
      type: v.resellable ? "return_receipt" : "return_damaged",
      quantity: v.resellable ? v.quantity : 0,
      noteQuantity: v.resellable ? null : v.quantity,
      occurredOn: v.occurredOn,
      sourceType: "return_request_item",
      sourceId: v.itemId,
      reason: v.reason,
      by: v.by,
    });
    await tx`update return_request_items set received_qty = coalesce(received_qty, 0) + ${v.quantity}, received_at = now() where id = ${v.itemId}`;
    await tx`
      update return_requests set status = 'item_arrived', item_arrived_at = coalesce(item_arrived_at, now()), updated_by = ${v.by}
      where id = ${it.return_request_id} and status = 'waiting_item'`;
    return r.applied;
  });

// G02 の「取消」
export const cancelMovementFromScreen = async (movementId: string, reason: string, by: string): Promise<{ ok: true } | { ok: false; error: string }> => {
  try {
    await transaction((tx) => cancelMovement(tx, movementId, reason, by, { fromScreen: true }));
    return { ok: true };
  } catch (e) {
    if (e instanceof MovementError) return { ok: false, error: e.message };
    console.error("在庫の増減を取消できませんでした:", e instanceof Error ? e.message : e);
    return { ok: false, error: "取消できませんでした。時間をおいてもう一度お試しください。" };
  }
};

// ---- G01 の読み込み(EV-02・EV-03) ----

export type MovementProduct = { id: string; productCode: string; name: string; stock: number | null };

// EV-03 商品コード・商品名・JANコードの部分一致(在籍中だけ。最大20件)。在庫の数(理論在庫)を添える
export const searchMovementProducts = async (q: string): Promise<MovementProduct[]> => {
  if (q.length < MOVEMENT_RULES.searchMinChars) return [];
  const like = `%${escapeLike(q)}%`;
  const rows = await query(
    (sql) => sql<{ id: string; product_code: string; name: string; stock: number | null }[]>`
      select p.id, p.product_code, p.name, l.quantity as stock
      from products p
      left join inventory_levels l on l.product_id = p.id and l.location_code = ${DEFAULT_LOCATION_CODE}
      where p.is_active and (p.product_code ilike ${like} or p.name ilike ${like} or p.jan_code ilike ${like})
      order by p.product_code limit ${MOVEMENT_RULES.searchLimit}`
  );
  return rows.map((r) => ({ id: r.id, productCode: r.product_code, name: r.name, stock: r.stock }));
};

export const getMovementProduct = async (id: string): Promise<MovementProduct | null> => {
  if (!isUuid(id)) return null;
  const [r] = await query(
    (sql) => sql<{ id: string; product_code: string; name: string; stock: number | null }[]>`
      select p.id, p.product_code, p.name, l.quantity as stock
      from products p
      left join inventory_levels l on l.product_id = p.id and l.location_code = ${DEFAULT_LOCATION_CODE}
      where p.id = ${id} and p.is_active`
  );
  return r ? { id: r.id, productCode: r.product_code, name: r.name, stock: r.stock } : null;
};

export type OpenReturnItem = {
  itemId: string;
  returnNumber: string;
  customerName: string | null;
  productCode: string;
  productName: string;
  quantity: number;
  received: number;
};

// EV-02 手順3 入荷し終わっていない返品の明細(受付済み〔届くのを待つ〕・一部届いたもの。商品マスタにある商品だけ)。
// 今日入荷し終えた明細も出す(登録した直後の「登録しました」を画面に残すため)
export const listOpenReturnItems = async (): Promise<OpenReturnItem[]> => {
  const rows = await query(
    (sql) => sql<
      { id: string; return_number: string; customer_name: string | null; product_code: string; product_name: string; quantity: number; received: number }[]
    >`
      select i.id, r.return_number, r.customer_name, p.product_code, p.name as product_name, i.quantity,
             coalesce(i.received_qty, 0)::int as received
      from return_request_items i
      join return_requests r on r.id = i.return_request_id
      join products p on p.id = i.product_id
      where r.status in ('waiting_item', 'item_arrived')
        and (coalesce(i.received_qty, 0) < i.quantity or (i.received_at at time zone 'Asia/Tokyo')::date = ${todayJST()}::date)
      order by r.created_at, r.return_number, i.created_at
      limit ${MOVEMENT_RULES.returnItemsLimit}`
  );
  return rows.map((r) => ({
    itemId: r.id,
    returnNumber: r.return_number,
    customerName: r.customer_name,
    productCode: r.product_code,
    productName: r.product_name,
    quantity: r.quantity,
    received: r.received,
  }));
};

// ---- G02 増減の履歴(EV-05) ----

export type MovementFilter = { from: string; to: string; type: MovementType | ""; q: string };

export const parseMovementFilter = (params: Record<string, string | string[] | undefined>): MovementFilter => {
  const s = (k: string) => (typeof params[k] === "string" ? (params[k] as string).trim() : "");
  const today = todayJST();
  const from = isValidDateStr(s("from")) ? s("from") : addDays(today, -MOVEMENT_RULES.backDays);
  const to = isValidDateStr(s("to")) ? s("to") : today;
  const type = isMovementType(s("type")) ? (s("type") as MovementType) : "";
  return { from, to, type, q: s("q").slice(0, 100) };
};

export type MovementRow = {
  id: string;
  occurredOn: string;
  productCode: string;
  productName: string;
  type: MovementType;
  quantity: number;
  noteQuantity: number | null;
  sourceType: MovementSourceType;
  sourceLabel: string | null;
  reason: string | null;
  levelApplied: boolean;
  createdAt: Date;
  createdByName: string | null;
  cancelledAt: Date | null;
  cancelReason: string | null;
  // CH-07 画面から取消できるか
  cancellable: boolean;
};

// G02 のタイル・タブ・種類ごとの棒(2026-12-23 G02 の見直し)。期間・商品の条件で、種類ごとに数える(種類の条件は使わない)
export type MovementTypeSummary = { count: number; cancelled: number; quantity: number; noteQuantity: number };
export const summarizeMovements = async (f: MovementFilter): Promise<Record<MovementType, MovementTypeSummary>> => {
  const like = f.q ? `%${escapeLike(f.q)}%` : null;
  const rows = await query(
    (sql) => sql<{ movement_type: MovementType; count: number; cancelled: number; quantity: number; note_quantity: number }[]>`
      select m.movement_type,
             count(*) filter (where m.cancelled_at is null)::int as count,
             count(*) filter (where m.cancelled_at is not null)::int as cancelled,
             coalesce(sum(m.quantity) filter (where m.cancelled_at is null), 0)::int as quantity,
             coalesce(sum(m.note_quantity) filter (where m.cancelled_at is null), 0)::int as note_quantity
      from inventory_movements m join products p on p.id = m.product_id
      where m.occurred_on between ${f.from}::date and ${f.to}::date
        ${like ? sql`and (p.product_code ilike ${like} or p.name ilike ${like})` : sql``}
      group by m.movement_type`
  );
  const out = Object.fromEntries(
    (Object.keys(MOVEMENT_TYPES) as MovementType[]).map((k) => [k, { count: 0, cancelled: 0, quantity: 0, noteQuantity: 0 }])
  ) as Record<MovementType, MovementTypeSummary>;
  for (const r of rows) out[r.movement_type] = { count: r.count, cancelled: r.cancelled, quantity: r.quantity, noteQuantity: r.note_quantity };
  return out;
};

export const listMovements = async (f: MovementFilter): Promise<MovementRow[]> => {
  const like = f.q ? `%${escapeLike(f.q)}%` : null;
  const rows = await query(
    (sql) => sql<
      {
        id: string;
        occurred_on: string;
        product_code: string;
        product_name: string;
        movement_type: MovementType;
        quantity: number;
        note_quantity: number | null;
        source_type: MovementSourceType;
        source_label: string | null;
        reason: string | null;
        level_applied: boolean;
        created_at: Date;
        created_on: string;
        created_by_name: string | null;
        cancelled_at: Date | null;
        cancel_reason: string | null;
      }[]
    >`
      select m.id, to_char(m.occurred_on, 'YYYY-MM-DD') as occurred_on, p.product_code, p.name as product_name,
             m.movement_type, m.quantity, m.note_quantity, m.source_type,
             case m.source_type
               when 'production_order' then (select o.order_no from production_orders o where o.id = m.source_id)
               when 'return_request_item' then (
                 select r.return_number from return_request_items i join return_requests r on r.id = i.return_request_id
                 where i.id = m.source_id)
               when 'delivery_slip' then (
                 select coalesce('伝票' || s.slip_no, '納品書') from delivery_slip_lines dl join delivery_slips s on s.id = dl.slip_id
                 where dl.id = m.source_id)
               else null
             end as source_label,
             m.reason, m.level_applied, m.created_at,
             to_char(m.created_at at time zone 'Asia/Tokyo', 'YYYY-MM-DD') as created_on,
             nullif(trim(concat_ws(' ', e.last_name, e.first_name)), '') as created_by_name,
             m.cancelled_at, m.cancel_reason
      from inventory_movements m
      join products p on p.id = m.product_id
      left join employees e on e.id = m.created_by
      where m.occurred_on between ${f.from}::date and ${f.to}::date
        ${f.type ? sql`and m.movement_type = ${f.type}` : sql``}
        ${like ? sql`and (p.product_code ilike ${like} or p.name ilike ${like})` : sql``}
      order by m.occurred_on desc, m.created_at desc
      limit ${MOVEMENT_RULES.listLimit}`
  );
  const cancelFrom = addDays(todayJST(), -MOVEMENT_RULES.cancelDays);
  return rows.map((r) => ({
    id: r.id,
    occurredOn: r.occurred_on,
    productCode: r.product_code,
    productName: r.product_name,
    type: r.movement_type,
    quantity: r.quantity,
    noteQuantity: r.note_quantity,
    sourceType: r.source_type,
    sourceLabel: r.source_label,
    reason: r.reason,
    levelApplied: r.level_applied,
    createdAt: r.created_at,
    createdByName: r.created_by_name,
    cancelledAt: r.cancelled_at,
    cancelReason: r.cancel_reason,
    cancellable: !r.cancelled_at && !SYSTEM_SOURCES.includes(r.source_type) && r.created_on >= cancelFrom,
  }));
};
