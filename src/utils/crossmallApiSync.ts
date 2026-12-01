// B-01 CROSS MALL の API での取り込み(01 9章・12章、03 EV-09・EV-10、04 CH-15〜CH-17)。
// 毎朝の定期処理(00_共通設計 7.1 の「CROSS MALL の取り込み」)と、受注の一覧(G01)の「今すぐ取り込む」から呼ぶ。
// - 未接続(環境変数が無い)なら何もしない。外には何も送らない。
// - 取った注文・在庫は CSV と同じ形(ParsedOrderEntry・ParsedStockEntry)にして、CSV と同じ関数で比べて登録する(確認の段階は飛ばす)。
// - 結果は import_batches(source = 'api')に残す(G01・管理画面のトップの「最後の取り込み」に出る)。失敗は status = 'failed'。
// - どこまで取ったかは crossmall_api_sync(SQL 0054)に残す。時間の上限で止まったら、次の回に続きから取る。
// 権限チェックはしない(呼ぶ側の画面・cron で済ませている前提)。
import { getCrossmallApiConfig, isCrossmallApiConfigured, type CrossmallApiConfig } from "@/utils/crossmall/apiClient";
import { toCrossmallDateTime } from "@/utils/crossmall/apiMapping";
import {
  fetchOrdersFromApi,
  fetchStocksFromApi,
  type OrderResume,
  type StockResume,
  type SyncWindow,
} from "@/utils/crossmall/apiSource";
import { DEFAULT_LOCATION_CODE } from "@/utils/crossmall/csvMapping";
import { detectOrderExceptions, recordInventoryKpi } from "@/utils/crossmall/laterLinks";
import type { ImportCounts } from "@/utils/csvImport/batches";
import { query, queryOn, transaction, type TransactionSql } from "@/utils/db";
import { applyStocks, planParsedStocks, stocksToApply } from "@/utils/inventoryLevels";
import { todayJST } from "@/utils/jst";
import { applyOrders, planParsedOrders } from "@/utils/orders";

// ---- 【仮】の値(00_仮決め一覧 B-01-仮-27〜29) ----
export const CROSSMALL_API_RULES = {
  // 初めての注文の取り込みで、さかのぼる日数(それより前は CSV で取り込む)
  initialOrderDays: 3,
  // 初めての在庫の取り込みは全部の商品を取る(この日時より後に更新された在庫)
  initialStockFrom: "2000-01-01 00:00:00",
  // 前回の終わりより少し前から取り直す分(CROSS MALL とこちらの時計のずれ・更新の遅れに備える。重なった分は「変更なし」になる)
  overlapMinutes: 10,
  // 1回の取り込みで API を呼んでよい時間(注文・在庫それぞれ。画面からは、画面の上限120秒に収まるよう短め)。過ぎたら続きは次の回
  cronBudgetMs: 45_000,
  manualBudgetMs: 35_000,
  // 取り込み中の印の長さ(これより長く止まっていたら、印は切れたとみなす)
  lockMinutes: 5,
} as const;

export const CROSSMALL_API_SYNC_JOB = "crossmall_api_sync";

type SyncKind = "orders" | "stock";
const KIND_LABELS: Record<SyncKind, string> = { orders: "注文", stock: "在庫" };
const ERROR_MAX = 1000;
const MESSAGE_MAX = 1000;

type StateRow = {
  kind: SyncKind;
  cursor_from: string | null;
  pending_to: string | null;
  resume: unknown;
  locked_until: Date | null;
  last_started_at: Date | null;
  last_succeeded_at: Date | null;
  last_failed_at: Date | null;
  last_error: string | null;
  last_summary: Record<string, unknown> | null;
};

// ---- 状態の表示(G01) ----

export type CrossmallApiKindStatus = {
  running: boolean;
  lastSucceededAt: Date | null;
  lastFailedAt: Date | null;
  lastError: string | null;
  // 取れている範囲の終わり(CROSS MALL の更新日時。日本時間の文字)
  cursorFrom: string | null;
  // 時間の上限で止まり、続きが残っている
  pending: boolean;
};

export type CrossmallApiStatus =
  | { configured: false }
  | { configured: true; tableMissing: true }
  | { configured: true; tableMissing: false; orders: CrossmallApiKindStatus | null; stock: CrossmallApiKindStatus | null };

const toKindStatus = (r: StateRow | undefined): CrossmallApiKindStatus | null =>
  r
    ? {
        running: r.locked_until !== null && r.locked_until.getTime() > Date.now(),
        lastSucceededAt: r.last_succeeded_at,
        lastFailedAt: r.last_failed_at,
        lastError: r.last_error,
        cursorFrom: r.cursor_from,
        pending: r.pending_to !== null,
      }
    : null;

// CH-15 未接続か・状態の表が無い(SQL 0054 が未実行)か・最後の結果
export const getCrossmallApiStatus = async (): Promise<CrossmallApiStatus> => {
  if (!isCrossmallApiConfigured()) return { configured: false };
  let rows: StateRow[];
  try {
    rows = await query((sql) => sql<StateRow[]>`select * from crossmall_api_sync`);
  } catch (e) {
    console.error("CROSS MALL の API の状態を読めませんでした:", e instanceof Error ? e.message : e);
    return { configured: true, tableMissing: true };
  }
  return {
    configured: true,
    tableMissing: false,
    orders: toKindStatus(rows.find((r) => r.kind === "orders")),
    stock: toKindStatus(rows.find((r) => r.kind === "stock")),
  };
};

// ---- 取り込み中の印 ----

// CH-16 ほかの取り込みが動いていなければ印を付けて状態を返す。動いていれば null
const lockState = async (kind: SyncKind): Promise<StateRow | null> => {
  const rows = await query(
    (sql) => sql<StateRow[]>`
      update crossmall_api_sync
      set locked_until = now() + make_interval(mins => ${CROSSMALL_API_RULES.lockMinutes}), last_started_at = now()
      where kind = ${kind} and (locked_until is null or locked_until < now())
      returning *`
  );
  return rows[0] ?? null;
};

const unlockState = async (kind: SyncKind): Promise<void> => {
  try {
    await query((sql) => sql`update crossmall_api_sync set locked_until = null where kind = ${kind}`);
  } catch (e) {
    console.error("CROSS MALL の取り込み中の印を外せませんでした:", e instanceof Error ? e.message : e);
  }
};

// ---- 日時の計算 ----

const minusMinutes = (value: string, minutes: number): string => {
  const d = new Date(`${value.replace(" ", "T")}+09:00`);
  return Number.isNaN(d.getTime()) ? value : toCrossmallDateTime(new Date(d.getTime() - minutes * 60_000));
};

// 取る範囲: 続きが残っていれば同じ範囲、無ければ「前回の終わり(少し前から)〜今」。初めてなら決まった日時から
const windowOf = (state: StateRow, kind: SyncKind, now: Date): { window: SyncWindow; resumed: boolean } => {
  const saved = (state.resume ?? null) as { windowFrom?: unknown } | null;
  if (state.pending_to && saved && typeof saved.windowFrom === "string")
    return { window: { from: saved.windowFrom, to: state.pending_to }, resumed: true };
  const to = toCrossmallDateTime(now);
  if (state.cursor_from) return { window: { from: minusMinutes(state.cursor_from, CROSSMALL_API_RULES.overlapMinutes), to }, resumed: false };
  const from =
    kind === "orders"
      ? toCrossmallDateTime(new Date(now.getTime() - CROSSMALL_API_RULES.initialOrderDays * 86_400_000))
      : CROSSMALL_API_RULES.initialStockFrom;
  return { window: { from, to }, resumed: false };
};

// ---- 記録 ----

const emptyCounts = (): ImportCounts => ({ add: 0, change: 0, same: 0, delete: 0, skip: 0, error: 0 });

// API の取り込みの記録(import_batches。ファイルの情報・人は空。A-01 01 6.2)。tx があればその中で書く
const insertApiBatch = async (
  tx: TransactionSql | undefined,
  kind: "crossmall_orders" | "crossmall_stock",
  status: "applied" | "failed",
  dataRowCount: number,
  counts: ImportCounts,
  message: string | null
): Promise<string> => {
  const rows = await queryOn(
    tx,
    (s) => s<{ id: string }[]>`
      insert into import_batches (
        kind, source, data_row_count, add_count, change_count, same_count, delete_count, skip_count, error_count,
        status, message, applied_at
      ) values (
        ${kind}, 'api', ${dataRowCount}, ${counts.add}, ${counts.change}, ${counts.same}, ${counts.delete}, ${counts.skip},
        ${counts.error}, ${status}, ${message ? message.slice(0, MESSAGE_MAX) : null}, ${status === "applied" ? new Date() : null}
      ) returning id`
  );
  return rows[0].id;
};

const updateBatchCounts = async (tx: TransactionSql, id: string, dataRowCount: number, counts: ImportCounts, message: string | null) => {
  await tx`
    update import_batches set
      data_row_count = ${dataRowCount}, add_count = ${counts.add}, change_count = ${counts.change}, same_count = ${counts.same},
      skip_count = ${counts.skip}, error_count = ${counts.error}, message = ${message ? message.slice(0, MESSAGE_MAX) : null}
    where id = ${id}`;
};

// 取り終えた・途中で止まったの位置を残す(登録と同じトランザクションの中)
const saveProgress = async (
  tx: TransactionSql,
  kind: SyncKind,
  window: SyncWindow,
  complete: boolean,
  resume: Record<string, unknown> | null,
  summary: Record<string, unknown>
) => {
  const resumeJson = complete ? null : JSON.stringify({ windowFrom: window.from, ...(resume ?? {}) });
  await tx`
    update crossmall_api_sync set
      cursor_from = case when ${complete} then ${window.to} else cursor_from end,
      pending_to = case when ${complete} then null else ${window.to} end,
      resume = ${resumeJson}::text::jsonb,
      last_succeeded_at = now(), last_error = null, last_summary = ${JSON.stringify(summary)}::text::jsonb
    where kind = ${kind}`;
};

// 失敗を残す(import_batches の failed と、状態の最後の失敗)。範囲・続きの位置は変えない(次の回にやり直す)
const recordFailure = async (kind: SyncKind, error: string, calls: number): Promise<void> => {
  const text = error.slice(0, ERROR_MAX);
  try {
    await insertApiBatch(undefined, kind === "orders" ? "crossmall_orders" : "crossmall_stock", "failed", 0, emptyCounts(), `API: ${text}`);
    await query(
      (sql) => sql`
        update crossmall_api_sync
        set last_failed_at = now(), last_error = ${text}, last_summary = ${JSON.stringify({ calls })}::text::jsonb
        where kind = ${kind}`
    );
  } catch (e) {
    console.error("CROSS MALL の取り込みの失敗を記録できませんでした:", e instanceof Error ? e.message : e);
  }
};

const errorsMessage = (label: string, list: { key: string; errors: string[] }[]): string | null => {
  const bad = list.filter((x) => x.errors.length > 0);
  if (bad.length === 0) return null;
  const shown = bad
    .slice(0, 5)
    .map((x) => `${x.key || "（番号なし）"}: ${x.errors.join("／")}`)
    .join("、");
  return `取り込めなかった${label} ${bad.length}件（${shown}${bad.length > 5 ? " ほか" : ""}）`;
};

// ---- 1種類ずつの取り込み ----

export type CrossmallSyncKindResult =
  | { status: "busy" }
  | { status: "failed"; error: string }
  | {
      status: "succeeded";
      fetched: number;
      added: number;
      updated: number;
      same: number;
      skipped: number;
      errors: number;
      // 範囲を取り終えたか(false なら続きは次の回)
      complete: boolean;
      calls: number;
      // 新規・更新になった注文(B-02 に渡す)
      orderIds: string[];
    };

// EV-09 注文
const syncOrders = async (config: CrossmallApiConfig, budgetMs: number): Promise<CrossmallSyncKindResult> => {
  const state = await lockState("orders");
  if (!state) return { status: "busy" };
  try {
    const { window } = windowOf(state, "orders", new Date());
    const saved = (state.resume ?? null) as { afterOrderNumber?: unknown } | null;
    const resume: OrderResume | null =
      state.pending_to && saved && typeof saved.afterOrderNumber === "string" ? { afterOrderNumber: saved.afterOrderNumber } : null;

    // 手順3: API で取る
    const fetched = await fetchOrdersFromApi(config, window, resume, Date.now() + budgetMs);
    if (!fetched.ok) {
      await recordFailure("orders", fetched.error, fetched.calls);
      return { status: "failed", error: fetched.error };
    }

    // 手順4: CSV と同じ比べ方(商品マスタ・今の受注)。同じ管理番号が2回出たら後のほう
    const byNo = new Map(fetched.items.map((e) => [e.crossmallOrderNo || `#${e.lines[0]}`, e]));
    const entries = [...byNo.values()];
    const plan = await planParsedOrders({ ok: true, dataRowCount: entries.length, unusedColumns: [], entries, orderedAtMissing: false });
    if (!plan.ok) {
      await recordFailure("orders", plan.error, fetched.calls);
      return { status: "failed", error: plan.error };
    }
    const message = [
      `API: 注文 ${entries.length}件${fetched.complete ? "" : "（続きは次の取り込み）"}`,
      errorsMessage("注文", plan.entries.map((e) => ({ key: e.crossmallOrderNo, errors: e.errors }))),
      plan.salesWarnings.length > 0 ? `売上に積み上げなかった組 ${plan.salesWarnings.length}件` : null,
    ]
      .filter(Boolean)
      .join("／");

    // 手順5: 1つのトランザクションで、記録・登録・続きの位置をまとめて残す
    const applied = await transaction(
      async (tx) => {
        const batchId = await insertApiBatch(tx, "crossmall_orders", "applied", entries.length, plan.counts, message);
        const result = await applyOrders(tx, plan.entries, batchId, plan.cutoverDate);
        const counts = { ...plan.counts, add: result.added, change: result.updated };
        await updateBatchCounts(tx, batchId, entries.length, counts, message);
        await saveProgress(tx, "orders", window, fetched.complete, fetched.resume, {
          fetched: entries.length,
          added: result.added,
          updated: result.updated,
          errors: plan.counts.error,
          calls: fetched.calls,
          complete: fetched.complete,
        });
        return result;
      },
      { timeoutMs: 55_000 }
    );

    // 手順6: B-02 の例外注文を調べる(失敗しても取り込みは取り消さない。翌朝の調べ直しでも拾う)
    if (applied.orderIds.length > 0) {
      try {
        await detectOrderExceptions(applied.orderIds);
      } catch (e) {
        console.error("例外注文を調べられませんでした:", e instanceof Error ? e.message : e);
      }
    }
    return {
      status: "succeeded",
      fetched: entries.length,
      added: applied.added,
      updated: applied.updated,
      same: plan.counts.same,
      skipped: 0,
      errors: plan.counts.error,
      complete: fetched.complete,
      calls: fetched.calls,
      orderIds: applied.orderIds,
    };
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    console.error("CROSS MALL の注文を取り込めませんでした:", error);
    await recordFailure("orders", "登録できませんでした。何も登録されていません。", 0);
    return { status: "failed", error: "登録できませんでした。何も登録されていません。" };
  } finally {
    await unlockState("orders");
  }
};

// EV-09 在庫
const syncStocks = async (config: CrossmallApiConfig, budgetMs: number): Promise<CrossmallSyncKindResult> => {
  const state = await lockState("stock");
  if (!state) return { status: "busy" };
  try {
    const { window } = windowOf(state, "stock", new Date());
    const saved = (state.resume ?? null) as { from?: unknown; afterItem?: unknown } | null;
    const resume: StockResume | null =
      state.pending_to && saved && typeof saved.from === "string"
        ? { from: saved.from, afterItem: typeof saved.afterItem === "string" ? saved.afterItem : null }
        : null;

    const fetched = await fetchStocksFromApi(config, window, resume, Date.now() + budgetMs);
    if (!fetched.ok) {
      await recordFailure("stock", fetched.error, fetched.calls);
      return { status: "failed", error: fetched.error };
    }

    // 同じ商品が2回出たら新しいほう(更新日時の順に並んでいるので後のほう)
    const byCode = new Map(fetched.items.map((r, i) => [r.productCode || `#${i}`, r]));
    const rows = [...byCode.values()];
    const plan = await planParsedStocks({
      ok: true,
      dataRowCount: rows.length,
      unusedColumns: [],
      entries: rows.map((r, i) => ({ line: i + 1, productCode: r.productCode, stock: r.stock, errors: r.errors, warnings: [] })),
    });
    if (!plan.ok) {
      await recordFailure("stock", plan.error, fetched.calls);
      return { status: "failed", error: plan.error };
    }
    const stocks = stocksToApply(plan.entries);
    const message = [
      `API: 在庫 ${rows.length}品${fetched.complete ? "" : "（続きは次の取り込み）"}`,
      plan.counts.skip > 0 ? `商品マスタに無い商品 ${plan.counts.skip}品（登録しない）: ${plan.unknownCodes.join("、")}` : null,
      errorsMessage("在庫", plan.entries.map((e) => ({ key: e.productCode, errors: e.errors }))),
    ]
      .filter(Boolean)
      .join("／");

    const saved2 = await transaction(
      async (tx) => {
        const batchId = await insertApiBatch(tx, "crossmall_stock", "applied", rows.length, plan.counts, message);
        const n = stocks.length > 0 ? await applyStocks(tx, stocks) : 0;
        // 範囲を取り終えたら、変わらなかった商品の在庫も「今の CROSS MALL と同じ」なので、在庫の時点を新しくする(B-01-仮-28)
        if (fetched.complete) {
          await tx`
            update inventory_levels set synced_at = now()
            where location_code = ${DEFAULT_LOCATION_CODE} and synced_at < now()`;
        }
        await updateBatchCounts(tx, batchId, rows.length, plan.counts, message);
        await saveProgress(tx, "stock", window, fetched.complete, fetched.resume, {
          fetched: rows.length,
          saved: n,
          skipped: plan.counts.skip,
          errors: plan.counts.error,
          calls: fetched.calls,
          complete: fetched.complete,
        });
        return n;
      },
      { timeoutMs: 55_000 }
    );

    // A-05 の在庫の指標(失敗しても取り込みは成功のまま。01 7.6)
    if (saved2 > 0) {
      try {
        await recordInventoryKpi(todayJST());
      } catch (e) {
        console.error("在庫の指標を記録できませんでした:", e instanceof Error ? e.message : e);
      }
    }
    return {
      status: "succeeded",
      fetched: rows.length,
      added: plan.counts.add,
      updated: plan.counts.change,
      same: plan.counts.same,
      skipped: plan.counts.skip,
      errors: plan.counts.error,
      complete: fetched.complete,
      calls: fetched.calls,
      orderIds: [],
    };
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    console.error("CROSS MALL の在庫を取り込めませんでした:", error);
    await recordFailure("stock", "登録できませんでした。何も登録されていません。", 0);
    return { status: "failed", error: "登録できませんでした。何も登録されていません。" };
  } finally {
    await unlockState("stock");
  }
};

// ---- まとめて動かす ----

export type CrossmallSyncResult =
  | { configured: false }
  | { configured: true; orders: CrossmallSyncKindResult; stock: CrossmallSyncKindResult };

// 注文 → 在庫の順に取り込む。未接続なら何もしない(CH-15)
export const runCrossmallApiSync = async (budgetMs: number): Promise<CrossmallSyncResult> => {
  const config = getCrossmallApiConfig();
  if (!config) return { configured: false };
  const orders = await syncOrders(config, budgetMs);
  const stock = await syncStocks(config, budgetMs);
  return { configured: true, orders, stock };
};

const summaryOf = (r: CrossmallSyncKindResult): Record<string, unknown> =>
  r.status === "succeeded"
    ? { status: r.status, fetched: r.fetched, added: r.added, updated: r.updated, errors: r.errors, complete: r.complete, calls: r.calls }
    : r.status === "failed"
      ? { status: r.status, error: r.error }
      : { status: r.status };

// 毎朝の定期処理(00_共通設計 7.1。B-02 の調べ直し・引当より前)。未接続の日は cron.ts の runOn で skipped になる。
// どちらかが失敗したら、この処理を失敗にする(cron_runs に残る)。続きの取り込みは翌朝か「今すぐ取り込む」
export const runCrossmallApiSyncJob = async (): Promise<Record<string, unknown>> => {
  const result = await runCrossmallApiSync(CROSSMALL_API_RULES.cronBudgetMs);
  if (!result.configured) return { reason: "not_configured" };
  const summary = { orders: summaryOf(result.orders), stock: summaryOf(result.stock) };
  const failed = (["orders", "stock"] as const).filter((k) => result[k].status === "failed");
  if (failed.length > 0) {
    throw new Error(
      `CROSS MALL の${failed.map((k) => KIND_LABELS[k]).join("・")}を取り込めませんでした: ${failed
        .map((k) => {
          const r = result[k];
          return r.status === "failed" ? r.error : "";
        })
        .join(" ／ ")}`
    );
  }
  return summary;
};

export { isCrossmallApiConfigured };
