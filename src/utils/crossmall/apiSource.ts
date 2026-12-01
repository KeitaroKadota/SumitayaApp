// CROSS MALL の WebAPI → 整えた注文・在庫(B-01 01 9章・12章、03 EV-09)。
// 呼ぶのは apiClient.ts、項目の変え方は apiMapping.ts。ここはページ送りと「どこまで取ったか」だけを扱う。DBは読まない。
// - 注文: get_order(更新日時の範囲。100件ずつ、管理番号の順)で注文伝票を取り、1件ずつ get_order_detail で明細を取る。
//   次のページは「最後の管理番号より大きい」(order_number ＋ condition=1)で取る。
// - 在庫: get_diff_stock(更新日時の範囲。100件ずつ、更新日時・商品コードの順)。次のページは最後の更新日時から取り直し、
//   同じ行は落とす。1ページが全部同じ更新日時のときは、その日時の中を商品コードの順(item_code ＋ condition=2)で進める。
// - 時間の上限(deadline)を過ぎたら、そこまでで止めて「続きの位置」を返す(次の取り込みで続きから取る)。
// 登録は CSV と同じ関数(orders.ts の applyOrders・inventoryLevels.ts の applyStocks)。呼ぶのは src/utils/crossmallApiSync.ts。
import { callCrossmallApi, type CrossmallApiConfig, type CrossmallParams } from "./apiClient";
import { toOrderEntry, toStockRow, type ApiStockRow } from "./apiMapping";
import type { ParsedOrderEntry } from "./csvSource";

// 1回で返る最大の件数(仕様書: get_order・get_diff_stock は100件)
export const PAGE_SIZE = 100;

// 取る範囲(CROSS MALL の更新日時。日本時間 "YYYY-MM-DD HH:MM:SS"。両端を含む想定。B-01-未-14)
export type SyncWindow = { from: string; to: string };

export type CrossmallApiResult<T, R> =
  | { ok: true; items: T[]; complete: boolean; resume: R | null; calls: number }
  | { ok: false; error: string; calls: number };

// ---- 注文 ----

// 注文の続きの位置(この管理番号まで取った)
export type OrderResume = { afterOrderNumber: string };

// 前回の取り込み以降に更新された注文(範囲の中で、resume の続きから)。deadline(ミリ秒の時刻)を過ぎたら途中で止める
export const fetchOrdersFromApi = async (
  config: CrossmallApiConfig,
  window: SyncWindow,
  resume: OrderResume | null,
  deadline: number
): Promise<CrossmallApiResult<ParsedOrderEntry, OrderResume>> => {
  const items: ParsedOrderEntry[] = [];
  let after = resume?.afterOrderNumber ?? null;
  let calls = 0;
  try {
    for (;;) {
      if (Date.now() >= deadline) return { ok: true, items, complete: false, resume: after ? { afterOrderNumber: after } : null, calls };
      const params: CrossmallParams = [
        ["updated_at_fr", window.from],
        ["updated_at_to", window.to],
      ];
      if (after) params.push(["order_number", after], ["condition", "1"]);
      const page = await callCrossmallApi(config, "get_order", params);
      calls += 1;
      for (const header of page.results) {
        // 時間を過ぎたら、明細を取っていない注文から先は次の回にする
        if (Date.now() >= deadline) return { ok: true, items, complete: false, resume: after ? { afterOrderNumber: after } : null, calls };
        const orderNumber = (header.order_number ?? "").trim();
        if (!orderNumber) continue;
        // 同梱の子の注文(同梱先管理番号がある)は明細を取れない(仕様書)。同梱先の注文にまとまっているので取り込まない(B-01-仮-33)
        if ((header.bundle_ahead_number ?? "").trim() !== "") {
          after = orderNumber;
          continue;
        }
        const detail = await callCrossmallApi(config, "get_order_detail", [["order_number", orderNumber]]);
        calls += 1;
        items.push(toOrderEntry(header, detail.results, items.length + 1));
        after = orderNumber;
      }
      if (page.results.length < PAGE_SIZE) return { ok: true, items, complete: true, resume: null, calls };
    }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e), calls };
  }
};

// ---- 在庫 ----

// 在庫の続きの位置(from の更新日時から。afterItem があれば、その日時の中のその商品コードから)
export type StockResume = { from: string; afterItem: string | null };

// 1秒後の日時("YYYY-MM-DD HH:MM:SS"。日本時間のまま足す)
const plusOneSecond = (value: string): string => {
  const d = new Date(`${value.replace(" ", "T")}+09:00`);
  if (Number.isNaN(d.getTime())) return value;
  return new Date(d.getTime() + 1000 + 9 * 3600_000).toISOString().slice(0, 19).replace("T", " ");
};

// 前回の取り込み以降に在庫が変わった商品(範囲の中で、resume の続きから)
export const fetchStocksFromApi = async (
  config: CrossmallApiConfig,
  window: SyncWindow,
  resume: StockResume | null,
  deadline: number
): Promise<CrossmallApiResult<ApiStockRow, StockResume>> => {
  const items: ApiStockRow[] = [];
  const seen = new Set<string>();
  let from = resume?.from ?? window.from;
  let afterItem = resume?.afterItem ?? null;
  let calls = 0;
  try {
    for (;;) {
      if (Date.now() >= deadline) return { ok: true, items, complete: false, resume: { from, afterItem }, calls };
      if (from > window.to) return { ok: true, items, complete: true, resume: null, calls };
      const params: CrossmallParams = [["updated_at_fr", from]];
      if (afterItem) {
        // 同じ更新日時の中を、商品コードの順に進める(その商品コードを含む。同じ商品の別の属性が残っているかもしれないため)
        params.push(["updated_at_to", from], ["item_code", afterItem], ["condition", "2"]);
      } else {
        params.push(["updated_at_to", window.to]);
      }
      const page = await callCrossmallApi(config, "get_diff_stock", params);
      calls += 1;
      for (const r of page.results) {
        const row = toStockRow(r);
        const key = `${row.productCode}|${row.updatedAt}`;
        if (seen.has(key)) continue;
        seen.add(key);
        items.push(row);
      }
      const rows = page.results;
      const last = rows.length > 0 ? toStockRow(rows[rows.length - 1]) : null;

      if (afterItem) {
        // 同じ日時の中のページ送り
        if (rows.length < PAGE_SIZE || !last) {
          // その日時は取り終えた → 1秒後から
          from = plusOneSecond(from);
          afterItem = null;
          continue;
        }
        // 1つの商品で100件を超える属性が同じ日時に並ぶと進めない(ありえない想定。止めて知らせる)
        if (last.itemCode === afterItem)
          return { ok: false, error: `同じ商品（${afterItem}）の在庫が同じ日時に100件を超えていて、続きを取れません。`, calls };
        afterItem = last.itemCode;
        continue;
      }

      if (rows.length < PAGE_SIZE || !last) return { ok: true, items, complete: true, resume: null, calls };
      if (last.updatedAt && last.updatedAt !== from) {
        // 最後の行の更新日時から取り直す(同じ行は seen で落とす)
        from = last.updatedAt;
      } else {
        // 1ページが全部同じ更新日時(在庫の一括送信などで起きる)→ その日時の中を商品コードの順に進める
        if (!last.itemCode) return { ok: false, error: "在庫の続きの位置が分かりません（商品コードが空です）。", calls };
        afterItem = last.itemCode;
      }
    }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e), calls };
  }
};
