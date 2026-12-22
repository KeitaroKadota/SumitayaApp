// A-04 工場への製造指示の DB の読み書き(A-04 01 7章・10章 最小限の版、03 EV-01〜EV-07、04 CH-01〜CH-03)。サーバーだけで使う。
// 権限チェックはしない(呼ぶ側の画面・操作で requireAccess("production") を済ませている前提。定期処理は権限を見ない)。
// 最小限の版: 下書きは自動(A-03 の工場で作る候補・D-04 の受注した特注)、工場へ出すのは人。手で作る・印刷は作らない。
import { query, transaction, type TransactionSql } from "@/utils/db";
import { formatDateShort, formatQuantity } from "@/utils/format";
import { addDays } from "@/utils/holidays";
import { MovementError, recordMovement } from "@/utils/inventoryMovements";
import { todayJST } from "@/utils/jst";
import { completeTasksBySource, createTask } from "@/utils/tasks";
import { isValidDateStr } from "@/utils/textNormalize";

// cron_runs.job_name(00_共通設計 7.1 の「A-04 製造指示の下書きの自動作成」)
export const PRODUCTION_DRAFTS_JOB = "production_drafts";
export const PRODUCTION_ADMIN_URL = "/admin/production";
export const PRODUCTION_FACTORY_URL = "/production";

// ---- 定数(01 7章。値は 00_仮決め一覧 A-04 で確かめる) ----

export const PRODUCTION_RULES = {
  // 【仮】工場で作る候補から作る下書きの納期(今日から何日後か。A-04-仮-04・A-04-未-02)
  defaultDueDays: 14,
  // CH-02
  descriptionMax: 2000,
  instructionsMax: 1000,
  quantityMax: 9999,
  // G03 の「最近できたもの」の日数
  recentCompletedDays: 7,
  // 一覧の1ページの件数
  pageSize: 50,
  // タスクの内容に書く件数
  taskTopItems: 5,
} as const;

const SOURCE_FEATURE = "A-04";
const DRAFT_TASK_TYPE = "production_draft";
const DRAFT_TASK_SOURCE_ID = "drafts";
const ORDER_TASK_TYPE = "production_order";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isProductionOrderId = (value: string): boolean => UUID.test(value);

// ---- 状態(01 4章)・CH-03 ----

export const PRODUCTION_STATUSES = {
  draft: "下書き",
  issued: "指示済み",
  completed: "完成",
  cancelled: "取消",
} as const;
export type ProductionStatus = keyof typeof PRODUCTION_STATUSES;
export const isProductionStatus = (v: string): v is ProductionStatus => Object.hasOwn(PRODUCTION_STATUSES, v);
// 状態のバッジの色(Badge の tone)
export const PRODUCTION_STATUS_TONES: Record<ProductionStatus, "warning" | "neutral" | "success"> = {
  draft: "warning",
  issued: "neutral",
  completed: "success",
  cancelled: "neutral",
};

export const PRODUCTION_SOURCES = { suggestion: "工場で作る候補", custom_quote: "特注", manual: "手で作成" } as const;
export type ProductionSource = keyof typeof PRODUCTION_SOURCES;

export type ProductionOperation = "save" | "issue" | "complete" | "cancel";

// CH-03 状態の移り変わり
export const canOperateProduction = (status: ProductionStatus, op: ProductionOperation): boolean => {
  switch (op) {
    case "save":
    case "issue":
      return status === "draft";
    case "complete":
      return status === "issued";
    case "cancel":
      return status === "draft" || status === "issued";
  }
};

const formatOrderNo = (n: number): string => `MO-${String(n).padStart(6, "0")}`;

// 品名・仕様の1行目(一覧・タスクの件名に使う)
export const firstLine = (text: string, max = 40): string => {
  const line = text.split(/\r?\n/)[0] ?? "";
  return line.length > max ? `${line.slice(0, max)}…` : line;
};

// ---- CH-02 入力 ----

export type ProductionInput = { itemDescription: string; quantity: number; dueOn: string; instructions: string | null };

export const validateProductionInput = (
  raw: { itemDescription: string; quantity: string; dueOn: string; instructions: string }
):{ ok: true; value: ProductionInput } | { ok: false; errors: Record<string, string> } => {
  const r = PRODUCTION_RULES;
  const errors: Record<string, string> = {};
  if (!raw.itemDescription) errors.item_description = "品名・仕様を入力してください。";
  else if (raw.itemDescription.length > r.descriptionMax) errors.item_description = `品名・仕様は${r.descriptionMax.toLocaleString()}文字以内で入力してください。`;
  const q = Number(raw.quantity);
  if (!/^\d+$/.test(raw.quantity) || !Number.isInteger(q) || q < 1 || q > r.quantityMax)
    errors.quantity = `数量は1〜${r.quantityMax.toLocaleString()}の整数で入力してください。`;
  if (!raw.dueOn || !isValidDateStr(raw.dueOn)) errors.due_on = "納期を正しい日付で入力してください。";
  if (raw.instructions.length > r.instructionsMax) errors.instructions = `工場への指示は${r.instructionsMax.toLocaleString()}文字以内で入力してください。`;
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, value: { itemDescription: raw.itemDescription, quantity: q, dueOn: raw.dueOn, instructions: raw.instructions || null } };
};

// ---- EV-01 下書きを自動で作る ----

type SuggestionCandidate = {
  suggestion_id: string;
  product_id: string;
  name: string;
  size: string | null;
  color: string | null;
  suggested_qty: number;
};

type QuoteCandidate = {
  id: string;
  quote_number: string;
  organization_name: string | null;
  item_type: string | null;
  design_note: string | null;
  fabric_name: string | null;
  fabric_note: string | null;
  size_breakdown: { size: string; qty: number }[] | null;
  quantity: number;
  print_none: boolean;
  print_name: string | null;
  print_text: string | null;
  spec_note: string | null;
  desired_date: string | null;
};

// 定番品の品名・仕様(商品名 サイズ 色)
const productDescription = (p: { name: string; size: string | null; color: string | null }): string =>
  [p.name, p.size, p.color].filter((x) => x && x.trim()).join(" ");

// 【仮】A-04-仮-10 特注の品名・仕様の写し方
export const quoteDescription = (q: QuoteCandidate): string => {
  const sizes = (q.size_breakdown ?? []).filter((s) => s.qty > 0).map((s) => `${s.size}${s.qty}`).join("・");
  const print = q.print_none ? "なし" : [q.print_name, q.print_text ? `「${q.print_text}」` : null].filter(Boolean).join(" ");
  const fabric = [q.fabric_name, q.fabric_note].filter(Boolean).join(" ");
  const lines = [
    q.item_type ?? "特注",
    `特注 ${q.quote_number}${q.organization_name ? `（${q.organization_name}）` : ""}`,
    q.design_note ? `デザイン: ${q.design_note}` : null,
    fabric ? `生地: ${fabric}` : null,
    sizes ? `サイズ: ${sizes}` : null,
    print ? `名入れ: ${print}` : null,
    q.spec_note ? `メモ: ${q.spec_note}` : null,
  ].filter((x): x is string => !!x);
  return lines.join("\n").slice(0, PRODUCTION_RULES.descriptionMax);
};

const insertDraft = async (
  tx: TransactionSql,
  v: {
    source: ProductionSource;
    suggestionId: string | null;
    customQuoteId: string | null;
    productId: string | null;
    itemDescription: string;
    quantity: number;
    dueOn: string;
    by: string | null;
  }
): Promise<boolean> => {
  const [seq] = await tx<{ n: string }[]>`select nextval('production_order_no_seq') as n`;
  // 同時に動いたときは重複不可の索引で作らない(EV-01 手順6)
  const rows = await tx<{ id: string }[]>`
    insert into production_orders (order_no, source, suggestion_id, custom_quote_id, product_id, item_description, quantity, due_on,
                                   status, created_by, updated_by)
    values (${formatOrderNo(Number(seq.n))}, ${v.source}, ${v.suggestionId}, ${v.customQuoteId}, ${v.productId},
            ${v.itemDescription}, ${v.quantity}, ${v.dueOn}, 'draft', ${v.by}, ${v.by})
    on conflict do nothing
    returning id`;
  return rows.length > 0;
};

export type DraftResult = { suggestions: number; customQuotes: number };

export const createProductionDrafts = async (today: string, by: string | null): Promise<DraftResult> => {
  const r = PRODUCTION_RULES;
  const defaultDue = addDays(today, r.defaultDueDays);
  const result = await transaction(async (tx) => {
    // 手順2 CH-01 A-03 の候補
    const suggestions = await tx<SuggestionCandidate[]>`
      with run as (select id, created_at from analysis_runs where kind = 'forecast' order by created_at desc limit 1)
      select s.id as suggestion_id, p.id as product_id, p.name, p.size, p.color, s.suggested_qty
      from replenishment_suggestions s
      join run on run.id = s.run_id
      join products p on p.id = s.product_id
      where s.destination = 'production' and s.suggested_qty > 0 and p.is_active
        and not exists (select 1 from production_orders o where o.suggestion_id = s.id)
        and not exists (select 1 from production_orders o where o.product_id = p.id and o.status in ('draft', 'issued'))
        and not exists (
          select 1 from production_orders o
          where o.product_id = p.id and o.status = 'completed' and o.completed_at > run.created_at
        )
      order by s.suggested_qty desc, p.product_code`;
    let suggestionCount = 0;
    for (const s of suggestions) {
      const ok = await insertDraft(tx, {
        source: "suggestion",
        suggestionId: s.suggestion_id,
        customQuoteId: null,
        productId: s.product_id,
        itemDescription: productDescription(s).slice(0, r.descriptionMax) || "（品名なし）",
        quantity: Math.min(s.suggested_qty, r.quantityMax),
        dueOn: defaultDue,
        by,
      });
      if (ok) suggestionCount++;
    }

    // 手順4 CH-01 D-04 の受注した特注
    const quotes = await tx<QuoteCandidate[]>`
      select q.id, q.quote_number, q.organization_name, q.item_type, q.design_note,
             f.name as fabric_name, q.fabric_note, q.size_breakdown, q.quantity, q.print_none,
             pi.name as print_name, q.print_text, q.spec_note, to_char(q.desired_date, 'YYYY-MM-DD') as desired_date
      from custom_quotes q
      left join custom_price_items f on f.id = q.fabric_item_id
      left join custom_price_items pi on pi.id = q.print_item_id
      where q.status = 'won' and coalesce(q.quantity, 0) >= 1
        and not exists (select 1 from production_orders o where o.custom_quote_id = q.id)
      order by q.won_at nulls last, q.quote_number`;
    let quoteCount = 0;
    for (const q of quotes) {
      const ok = await insertDraft(tx, {
        source: "custom_quote",
        suggestionId: null,
        customQuoteId: q.id,
        productId: null,
        itemDescription: quoteDescription(q),
        quantity: Math.min(q.quantity, r.quantityMax),
        dueOn: q.desired_date ?? defaultDue,
        by,
      });
      if (ok) quoteCount++;
    }
    return { suggestions: suggestionCount, customQuotes: quoteCount };
  });
  // 手順7(トランザクションの外で。createTask は自分で問い合わせるため)
  await syncDraftTask();
  return result;
};

// 毎朝の定期処理の本体(00_共通設計 7.1。結果は cron_runs の summary に残る)
export const runProductionDraftsJob = async (today: string): Promise<Record<string, unknown>> => {
  const r = await createProductionDrafts(today, null);
  return { suggestions: r.suggestions, customQuotes: r.customQuotes };
};

// ---- 0.1 syncDraftTask 下書きの確認のタスク ----

export const syncDraftTask = async (): Promise<void> => {
  try {
    const drafts = await query(
      (sql) => sql<{ order_no: string; item_description: string; quantity: number; due_on: string }[]>`
        select order_no, item_description, quantity, to_char(due_on, 'YYYY-MM-DD') as due_on
        from production_orders where status = 'draft' order by due_on, order_no`
    );
    if (drafts.length === 0) {
      await completeTasksBySource(SOURCE_FEATURE, DRAFT_TASK_SOURCE_ID, { types: [DRAFT_TASK_TYPE], note: "下書きが無くなりました" });
      return;
    }
    const n = PRODUCTION_RULES.taskTopItems;
    const top = drafts
      .slice(0, n)
      .map((d) => `・${d.order_no} ${firstLine(d.item_description)}：${formatQuantity(d.quantity)}個（納期 ${formatDateShort(d.due_on)}）`);
    const rest = drafts.length > n ? [`ほか ${formatQuantity(drafts.length - n)}件`] : [];
    await createTask({
      type: DRAFT_TASK_TYPE,
      title: `【製造指示】下書きが ${formatQuantity(drafts.length)}件あります`,
      body: [
        "工場で作る候補と受注した特注から、製造指示の下書きを作りました。",
        ...top,
        ...rest,
        "",
        "数量・納期を確かめて、「工場へ指示を出す」を押してください。",
      ].join("\n"),
      // 【仮】A-04-仮-05 社長あて
      assigneeRole: "president",
      sourceFeature: SOURCE_FEATURE,
      sourceId: DRAFT_TASK_SOURCE_ID,
      linkUrl: `${PRODUCTION_ADMIN_URL}?status=draft`,
    });
  } catch (e) {
    console.error("製造指示の下書きのタスクを出せませんでした:", e instanceof Error ? e.message : e);
  }
};

// ---- 一覧・詳細(EV-07) ----

export type ProductionListFilter = { status: "open" | "all" | ProductionStatus; page: number };

export const parseProductionListFilter = (params: Record<string, string | string[] | undefined>): ProductionListFilter => {
  const s = typeof params.status === "string" ? params.status : "";
  const status = s === "all" || isProductionStatus(s) ? s : "open";
  const p = typeof params.page === "string" && /^\d+$/.test(params.page) ? Math.max(1, Number(params.page)) : 1;
  return { status, page: p };
};

export type ProductionRow = {
  id: string;
  orderNo: string;
  source: ProductionSource;
  productCode: string | null;
  itemDescription: string;
  quantity: number;
  dueOn: string;
  status: ProductionStatus;
  instructions: string | null;
  completedAt: Date | null;
  // 在庫に入れた数(B-03 の完成品の受け入れ)
  receivedQty: number;
};

type ProductionRowDb = {
  id: string;
  order_no: string;
  source: ProductionSource;
  product_code: string | null;
  item_description: string;
  quantity: number;
  due_on: string;
  status: ProductionStatus;
  instructions: string | null;
  completed_at: Date | null;
  received_qty: number;
};

const toRow = (r: ProductionRowDb): ProductionRow => ({
  id: r.id,
  orderNo: r.order_no,
  source: r.source,
  productCode: r.product_code,
  itemDescription: r.item_description,
  quantity: r.quantity,
  dueOn: r.due_on,
  status: r.status,
  instructions: r.instructions,
  completedAt: r.completed_at,
  receivedQty: r.received_qty,
});

export const listProductionOrders = async (filter: ProductionListFilter): Promise<{ total: number; rows: ProductionRow[] }> => {
  const statuses: ProductionStatus[] =
    filter.status === "open" ? ["draft", "issued"] : filter.status === "all" ? (Object.keys(PRODUCTION_STATUSES) as ProductionStatus[]) : [filter.status];
  const size = PRODUCTION_RULES.pageSize;
  const [count] = await query(
    (sql) => sql<{ n: number }[]>`select count(*)::int as n from production_orders where status = any(${statuses}::text[])`
  );
  const rows = await query(
    (sql) => sql<ProductionRowDb[]>`
      select o.id, o.order_no, o.source, p.product_code, o.item_description, o.quantity, to_char(o.due_on, 'YYYY-MM-DD') as due_on,
             o.status, o.instructions, o.completed_at, o.received_qty
      from production_orders o left join products p on p.id = o.product_id
      where o.status = any(${statuses}::text[])
      order by o.created_at desc, o.order_no desc
      limit ${size} offset ${(filter.page - 1) * size}`
  );
  return { total: count?.n ?? 0, rows: rows.map(toRow) };
};

// G01 のタイルとタブの件数(2026-12-22 G01 の見直し): 状態ごとの件数・数量と、納期を過ぎた指示済み
export type ProductionListSummary = {
  byStatus: Record<ProductionStatus, { count: number; quantity: number }>;
  overdue: { count: number; first: { orderNo: string; item: string } | null };
};
export const getProductionListSummary = async (today: string): Promise<ProductionListSummary> => {
  const rows = await query(
    (sql) => sql<{ status: ProductionStatus; n: number; qty: number }[]>`
      select status, count(*)::int as n, coalesce(sum(quantity), 0)::int as qty from production_orders group by status`
  );
  const byStatus = Object.fromEntries(
    (Object.keys(PRODUCTION_STATUSES) as ProductionStatus[]).map((k) => [k, { count: 0, quantity: 0 }])
  ) as ProductionListSummary["byStatus"];
  for (const r of rows) if (byStatus[r.status]) byStatus[r.status] = { count: r.n, quantity: r.qty };
  const over = await query(
    (sql) => sql<{ n: number; order_no: string | null; item: string | null }[]>`
      select count(*) over ()::int as n, order_no, item_description as item
      from production_orders where status = 'issued' and due_on < ${today}::date
      order by due_on, order_no limit 1`
  );
  const o = over[0];
  return { byStatus, overdue: { count: o?.n ?? 0, first: o?.order_no ? { orderNo: o.order_no, item: firstLine(o.item ?? "", 20) } : null } };
};

export type ProductionDetail = ProductionRow & {
  productName: string | null;
  quoteId: string | null;
  quoteNumber: string | null;
  quoteOrganization: string | null;
  runCreatedAt: Date | null;
  // 予測の詳細(A-03 G02)へのリンク用。工場で作る候補から作ったときだけ
  runId: string | null;
  productId: string | null;
  createdAt: Date;
  createdByName: string | null;
  issuedAt: Date | null;
  issuedByName: string | null;
  completedByName: string | null;
  cancelledAt: Date | null;
  cancelledByName: string | null;
};

export const getProductionOrder = async (id: string): Promise<ProductionDetail | null> => {
  if (!isProductionOrderId(id)) return null;
  const [r] = await query(
    (sql) => sql<
      (ProductionRowDb & {
        product_name: string | null;
        quote_id: string | null;
        quote_number: string | null;
        quote_organization: string | null;
        run_created_at: Date | null;
        run_id: string | null;
        product_id: string | null;
        created_at: Date;
        created_by_name: string | null;
        issued_at: Date | null;
        issued_by_name: string | null;
        completed_by_name: string | null;
        cancelled_at: Date | null;
        cancelled_by_name: string | null;
      })[]
    >`
      select o.id, o.order_no, o.source, p.product_code, p.name as product_name, o.item_description, o.quantity,
             to_char(o.due_on, 'YYYY-MM-DD') as due_on, o.status, o.instructions, o.completed_at, o.received_qty,
             q.id as quote_id, q.quote_number, q.organization_name as quote_organization, ar.created_at as run_created_at,
             s.run_id, o.product_id, o.created_at, o.issued_at, o.cancelled_at,
             nullif(trim(concat_ws(' ', ec.last_name, ec.first_name)), '') as created_by_name,
             nullif(trim(concat_ws(' ', ei.last_name, ei.first_name)), '') as issued_by_name,
             nullif(trim(concat_ws(' ', ef.last_name, ef.first_name)), '') as completed_by_name,
             nullif(trim(concat_ws(' ', ex.last_name, ex.first_name)), '') as cancelled_by_name
      from production_orders o
      left join products p on p.id = o.product_id
      left join custom_quotes q on q.id = o.custom_quote_id
      left join replenishment_suggestions s on s.id = o.suggestion_id
      left join analysis_runs ar on ar.id = s.run_id
      left join employees ec on ec.id = o.created_by
      left join employees ei on ei.id = o.issued_by
      left join employees ef on ef.id = o.completed_by
      left join employees ex on ex.id = o.cancelled_by
      where o.id = ${id}`
  );
  if (!r) return null;
  return {
    ...toRow(r),
    productName: r.product_name,
    quoteId: r.quote_id,
    quoteNumber: r.quote_number,
    quoteOrganization: r.quote_organization,
    runCreatedAt: r.run_created_at,
    runId: r.run_id,
    productId: r.product_id,
    createdAt: r.created_at,
    createdByName: r.created_by_name,
    issuedAt: r.issued_at,
    issuedByName: r.issued_by_name,
    completedByName: r.completed_by_name,
    cancelledAt: r.cancelled_at,
    cancelledByName: r.cancelled_by_name,
  };
};

// G03 工場の画面: 指示済み(納期の近い順)と、最近できたもの
export const listFactoryOrders = async (): Promise<{ issued: ProductionRow[]; recent: ProductionRow[] }> => {
  const issued = await query(
    (sql) => sql<ProductionRowDb[]>`
      select o.id, o.order_no, o.source, p.product_code, o.item_description, o.quantity, to_char(o.due_on, 'YYYY-MM-DD') as due_on,
             o.status, o.instructions, o.completed_at, o.received_qty
      from production_orders o left join products p on p.id = o.product_id
      where o.status = 'issued'
      order by o.due_on, o.order_no`
  );
  const recent = await query(
    (sql) => sql<ProductionRowDb[]>`
      select o.id, o.order_no, o.source, p.product_code, o.item_description, o.quantity, to_char(o.due_on, 'YYYY-MM-DD') as due_on,
             o.status, o.instructions, o.completed_at, o.received_qty
      from production_orders o left join products p on p.id = o.product_id
      where o.status = 'completed' and o.completed_at > now() - make_interval(days => ${PRODUCTION_RULES.recentCompletedDays})
      order by o.completed_at desc`
  );
  return { issued: issued.map(toRow), recent: recent.map(toRow) };
};

// ホームのタイルの件数(指示済み)
export const countIssuedProductionOrders = async (): Promise<number> => {
  const [r] = await query((sql) => sql<{ n: number }[]>`select count(*)::int as n from production_orders where status = 'issued'`);
  return r?.n ?? 0;
};

// ---- EV-03〜EV-06 ----

// quantity: 在庫に入れる数が正しくない／movement: 在庫に入れられなかった(B-03 の CH-01〜CH-05)
export type OperationResult = { ok: true } | { ok: false; reason: "not_found" | "status" | "due_past" | "quantity" | "movement" };

// EV-03 下書きの保存(CH-02 は呼ぶ側で済ませる)
export const saveProductionDraft = async (id: string, v: ProductionInput, by: string): Promise<OperationResult> => {
  if (!isProductionOrderId(id)) return { ok: false, reason: "not_found" };
  const rows = await query(
    (sql) => sql<{ id: string }[]>`
      update production_orders
      set item_description = ${v.itemDescription}, quantity = ${v.quantity}, due_on = ${v.dueOn},
          instructions = ${v.instructions}, updated_by = ${by}
      where id = ${id} and status = 'draft'
      returning id`
  );
  if (rows.length === 0) return (await exists(id)) ? { ok: false, reason: "status" } : { ok: false, reason: "not_found" };
  await syncDraftTask();
  return { ok: true };
};

const exists = async (id: string): Promise<boolean> => {
  const [r] = await query((sql) => sql<{ n: number }[]>`select count(*)::int as n from production_orders where id = ${id}`);
  return (r?.n ?? 0) > 0;
};

// EV-04 工場へ指示を出す
export const issueProductionOrder = async (id: string, by: string): Promise<OperationResult> => {
  if (!isProductionOrderId(id)) return { ok: false, reason: "not_found" };
  const today = todayJST();
  const [cur] = await query(
    (sql) => sql<{ status: ProductionStatus; due_on: string }[]>`
      select status, to_char(due_on, 'YYYY-MM-DD') as due_on from production_orders where id = ${id}`
  );
  if (!cur) return { ok: false, reason: "not_found" };
  if (!canOperateProduction(cur.status, "issue")) return { ok: false, reason: "status" };
  // CH-02 指示を出すときは納期が今日以後
  if (cur.due_on < today) return { ok: false, reason: "due_past" };
  const [row] = await query(
    (sql) => sql<ProductionRowDb[]>`
      update production_orders
      set status = 'issued', issued_by = ${by}, issued_at = now(), updated_by = ${by}
      where id = ${id} and status = 'draft' and due_on >= ${today}::date
      returning id, order_no, source, null::text as product_code, item_description, quantity,
                to_char(due_on, 'YYYY-MM-DD') as due_on, status, instructions, completed_at, received_qty`
  );
  if (!row) return { ok: false, reason: "status" };
  // 手順3 工場の区分へタスク(失敗しても指示は出したままにする)
  try {
    const o = toRow(row);
    await createTask({
      type: ORDER_TASK_TYPE,
      title: `【製造指示】${o.orderNo} ${firstLine(o.itemDescription, 30)} ${formatQuantity(o.quantity)}個（納期 ${formatDateShort(o.dueOn)}）`,
      body: [
        `指示番号: ${o.orderNo}`,
        `数量: ${formatQuantity(o.quantity)}個`,
        `納期: ${formatDateShort(o.dueOn)}`,
        "品名・仕様:",
        o.itemDescription,
        ...(o.instructions ? ["", `工場への指示: ${o.instructions}`] : []),
        "",
        "できたら、画面の「できた」を押してください。",
      ].join("\n"),
      // 【仮】A-04-仮-06 工場の区分あて
      assigneeRole: "factory",
      dueDate: o.dueOn,
      sourceFeature: SOURCE_FEATURE,
      sourceId: o.id,
      linkUrl: PRODUCTION_FACTORY_URL,
      createdBy: by,
    });
  } catch (e) {
    console.error("製造指示のタスクを出せませんでした:", e instanceof Error ? e.message : e);
  }
  await syncDraftTask();
  return { ok: true };
};

// 状態を変える操作(EV-05 完成・EV-06 取消)。
// 完成のときは、定番品(商品のある指示)なら在庫に入れる数(receivedQty)を B-03 の recordMovement で完成品の受け入れとして記録し、
// 理論在庫に足す(B-03 01 4.1。2026-12-01 B-03 0.5 でつないだ。0 なら在庫に入れない。特注は商品が無いので在庫に入れない)
const changeStatus = async (id: string, op: "complete" | "cancel", by: string, receivedQty = 0): Promise<OperationResult> => {
  if (!isProductionOrderId(id)) return { ok: false, reason: "not_found" };
  // CH-02 在庫に入れる数(0〜9,999 の整数)
  if (!Number.isInteger(receivedQty) || receivedQty < 0 || receivedQty > PRODUCTION_RULES.quantityMax) return { ok: false, reason: "quantity" };
  let rows: { id: string; was: ProductionStatus }[];
  try {
    rows = await transaction(async (tx) => {
      if (op === "cancel")
        return tx<{ id: string; was: ProductionStatus }[]>`
          update production_orders o
          set status = 'cancelled', cancelled_by = ${by}, cancelled_at = now(), updated_by = ${by}
          from (select id, status from production_orders where id = ${id} and status in ('draft', 'issued') for update) t
          where o.id = t.id
          returning o.id, t.status as was`;
      const done = await tx<{ id: string; was: ProductionStatus; product_id: string | null }[]>`
        update production_orders
        set status = 'completed', completed_by = ${by}, completed_at = now(), updated_by = ${by}
        where id = ${id} and status = 'issued'
        returning id, 'issued' as was, product_id`;
      const productId = done[0]?.product_id;
      if (productId && receivedQty > 0) {
        await recordMovement(tx, {
          productId,
          type: "production_receipt",
          quantity: receivedQty,
          occurredOn: todayJST(),
          sourceType: "production_order",
          sourceId: id,
          by,
        });
        await tx`update production_orders set received_qty = ${receivedQty} where id = ${id}`;
      }
      return done.map((d) => ({ id: d.id, was: d.was }));
    });
  } catch (e) {
    if (e instanceof MovementError) return { ok: false, reason: "movement" };
    throw e;
  }
  if (rows.length === 0) return (await exists(id)) ? { ok: false, reason: "status" } : { ok: false, reason: "not_found" };
  // 工場へのタスクを閉じる(無ければ何もしない)
  try {
    await completeTasksBySource(SOURCE_FEATURE, id, {
      types: [ORDER_TASK_TYPE],
      status: op === "complete" ? "done" : "cancelled",
      note: op === "complete" ? "完成にしました" : "製造指示を取消しました",
    });
  } catch (e) {
    console.error("製造指示のタスクを閉じられませんでした:", e instanceof Error ? e.message : e);
  }
  if (rows[0].was === "draft") await syncDraftTask();
  return { ok: true };
};

// 画面の「在庫に入れる数」(空は 0。0〜9,999 の整数でなければ null)
export const parseReceivedQty = (raw: string): number | null => {
  if (raw === "") return 0;
  const n = Number(raw);
  return /^\d+$/.test(raw) && n <= PRODUCTION_RULES.quantityMax ? n : null;
};

// receivedQty: 在庫に入れる数(B-03 完成品の受け入れ。特注〔商品の無い指示〕は見ない)
export const completeProductionOrder = (id: string, by: string, receivedQty = 0) => changeStatus(id, "complete", by, receivedQty);
export const cancelProductionOrder = (id: string, by: string) => changeStatus(id, "cancel", by);
