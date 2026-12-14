// 店舗(POS)の在庫CSVの取り込み(B-01 01 の 13章、03 EV-11・EV-12、04 CH-18〜CH-21)。サーバーだけで使う。
// 権限チェックはしない(呼ぶ側の画面・操作で済ませている前提)。
// - 店舗の在庫は inventory_levels に location_code = 'store' として持つ。ネット(CROSS MALL。'main')の行には触らない。
// - 1つのファイルを店舗の在庫の全部(スナップショット)として扱い、ファイルに無い商品の店舗の在庫は0にする(行は消さない。
//   【仮】00_仮決め一覧 B-01-仮-38)。
// - 列名は src/utils/csvImport/kinds/storeStockColumns.ts の1か所(【仮】B-01-仮-36。見本待ち)。
import { query, type TransactionSql } from "@/utils/db";
import type { ImportCounts } from "@/utils/csvImport/batches";
import { resolveColumns, type CsvRow } from "@/utils/csvImport/engine";
import { parseCsvCode, parseCsvInt, parseCsvText } from "@/utils/csvImport/fields";
import {
  STORE_LOCATION_CODE,
  STORE_STOCK_ALIAS_SOURCE,
  STORE_STOCK_COLUMNS,
  STORE_STOCK_MAX_QUANTITY,
  STORE_STOCK_REQUIRED,
  type StoreStockField,
} from "@/utils/csvImport/kinds/storeStockColumns";
import { STOCK_CSV_MAX_ROWS, applyStocks } from "@/utils/inventoryLevels";
import { resolveProductCodes } from "@/utils/masters";

// 確認の画面に返す行の数(区分ごと)
export const STORE_STOCK_PREVIEW_ROWS_PER_KIND = 200;
// 確認の画面に出す未登録のコードの数(CH-08 と同じ「先頭10件」)
const UNKNOWN_CODES_SHOWN = 10;

// CH-01 ファイルの種類・大きさ(4MB は共通の readUploadedCsv が見る)。行数の上限は CROSS MALL の在庫CSVと同じ(B-01-仮-12)
export const STORE_STOCK_READ_OPTIONS = {
  extensions: [".csv", ".txt"],
  fileError: "CSVファイル（4MBまで）を選んでください。",
  maxRows: STOCK_CSV_MAX_ROWS,
  maxRowsError: `1回に取り込めるのは${STOCK_CSV_MAX_ROWS.toLocaleString("ja-JP")}行までです。ファイルを分けてください。`,
};

// add: 店舗の在庫の行がまだ無い／update: 数が変わった／same: 変わらない／zero: ファイルに無いので0にする／
// skip: 商品マスタに無い(登録しない)／error
export type StoreStockKind = "add" | "update" | "same" | "zero" | "skip" | "error";

export type StoreStockEntry = {
  // CSV の行番号(zero は CSV に無いので 0)
  line: number;
  kind: StoreStockKind;
  // CSV のコード(zero は商品コード)
  code: string;
  // 商品マスタの商品名(無ければ CSV の商品名)
  productName: string;
  productId: string | null;
  quantity: number | null;
  previousQuantity: number | null;
  errors: string[];
};

export type StoreStockPlan =
  | {
      ok: true;
      dataRowCount: number;
      unusedColumns: string[];
      entries: StoreStockEntry[];
      counts: ImportCounts;
      // 商品マスタと一致した品数(CH-21)
      matchedCount: number;
      increased: number;
      decreased: number;
      negativeCount: number;
      // ファイルに無いので0にする品数(今の数が0でないもの)
      zeroCount: number;
      // 未登録のコード(先頭10件)
      unknownCodes: string[];
    }
  | { ok: false; error: string };

type ParsedRow = { line: number; code: string; csvName: string; quantity: number | null; errors: string[] };

// CH-18・CH-19: 見出しと行を読む
const parseRows = (
  header: string[],
  rows: CsvRow[]
): { ok: true; unused: string[]; parsed: ParsedRow[] } | { ok: false; error: string } => {
  const { index, unused } = resolveColumns<StoreStockField>(header, STORE_STOCK_COLUMNS);
  const missing = STORE_STOCK_REQUIRED.filter((f) => index[f.field] === undefined).map((f) => `『${f.label}』`);
  if (missing.length > 0)
    return { ok: false, error: `POS の在庫CSVの形と違います（${missing.join("")}の列が見つかりません）。` };
  if (rows.length === 0) return { ok: false, error: "データの行がありません。" };

  const cell = (r: CsvRow, f: StoreStockField): string => {
    const i = index[f];
    return i === undefined ? "" : (r.cells[i] ?? "");
  };
  const firstLineByCode = new Map<string, number>();
  const parsed = rows.map((r): ParsedRow => {
    const errors: string[] = [];
    // CH-19 コード(CH-08 と同じ整え方)
    const code = parseCsvCode(cell(r, "productCode"));
    if (!code.ok) errors.push(code.error);
    else {
      // CH-20 同じコードが2回出ない
      const first = firstLineByCode.get(code.value);
      if (first !== undefined) errors.push(`${first}行目と同じ商品コードです`);
      else firstLineByCode.set(code.value, r.line);
    }
    // CH-19 在庫数(マイナスはそのまま。B-01-仮-40)
    const q = parseCsvInt(cell(r, "quantity"), STORE_STOCK_MAX_QUANTITY);
    if (q === null) errors.push("在庫数がありません");
    else if (q === "error") errors.push(`在庫数は${-STORE_STOCK_MAX_QUANTITY}〜${STORE_STOCK_MAX_QUANTITY}の整数にしてください`);
    return {
      line: r.line,
      code: code.ok ? code.value : parseCsvText(cell(r, "productCode"), 50),
      csvName: parseCsvText(cell(r, "productName"), 200),
      quantity: typeof q === "number" ? q : null,
      errors,
    };
  });
  return { ok: true, unused, parsed };
};

// EV-11 手順2〜5: 見出し・行のチェック、商品マスタを引く、今の店舗の在庫と比べる。確認と登録の両方で呼ぶ
export const planStoreStockImport = async (header: string[], rows: CsvRow[]): Promise<StoreStockPlan> => {
  const read = parseRows(header, rows);
  if (!read.ok) return read;

  // 手順4 コードで商品マスタを引く(読み替えの表 pos → product_code。POS の売上の取り込みと同じ。B-01-仮-37)
  const codes = [...new Set(read.parsed.filter((p) => p.errors.length === 0).map((p) => p.code))];
  const products = await resolveProductCodes(STORE_STOCK_ALIAS_SOURCE, codes);

  // 手順5 今の店舗の在庫(全部。ファイルに無い商品を0にするため)
  const levelRows = await query(
    (sql) => sql<{ product_id: string; quantity: number; product_code: string; name: string }[]>`
      select l.product_id, l.quantity, p.product_code, p.name
      from inventory_levels l join products p on p.id = l.product_id
      where l.location_code = ${STORE_LOCATION_CODE}
      order by p.product_code`,
    { timeoutMs: 30_000 }
  );
  const levels = new Map(levelRows.map((l) => [l.product_id, l]));

  // CH-20 読み替えで2つのコードが同じ商品になったら、2回目をエラーにする
  const firstLineByProduct = new Map<string, number>();
  const entries: StoreStockEntry[] = read.parsed.map((p) => {
    const base = { line: p.line, code: p.code, productName: p.csvName, productId: null, quantity: p.quantity, previousQuantity: null };
    if (p.errors.length > 0) return { ...base, kind: "error", errors: p.errors };
    const product = products.get(p.code);
    if (!product) return { ...base, kind: "skip", errors: [] };
    const named = { ...base, productId: product.id, productName: product.name };
    const first = firstLineByProduct.get(product.id);
    if (first !== undefined) return { ...named, kind: "error", errors: [`${first}行目と同じ商品です（読み替えのコード）`] };
    firstLineByProduct.set(product.id, p.line);
    const current = levels.get(product.id);
    if (!current) return { ...named, kind: "add", errors: [] };
    return {
      ...named,
      previousQuantity: current.quantity,
      kind: current.quantity === p.quantity ? "same" : "update",
      errors: [],
    };
  });

  // B-01-仮-38 ファイルに無い商品の店舗の在庫は0にする(今の数が0のものは時点だけ新しくするので、区分には出さない)
  const inFile = new Set(firstLineByProduct.keys());
  const zeroEntries: StoreStockEntry[] = levelRows
    .filter((l) => !inFile.has(l.product_id) && l.quantity !== 0)
    .map((l) => ({
      line: 0,
      kind: "zero",
      code: l.product_code,
      productName: l.name,
      productId: l.product_id,
      quantity: 0,
      previousQuantity: l.quantity,
      errors: [],
    }));
  const all = [...entries, ...zeroEntries];

  const count = (k: StoreStockKind) => all.filter((e) => e.kind === k).length;
  const matched = entries.filter((e) => e.kind === "add" || e.kind === "update" || e.kind === "same");
  const changed = matched.filter((e) => e.previousQuantity !== null && e.quantity !== null);
  return {
    ok: true,
    dataRowCount: read.parsed.length,
    unusedColumns: read.unused,
    entries: all,
    // 0にした品数は「更新」に含める(03 EV-12 手順4)
    counts: {
      add: count("add"),
      change: count("update") + count("zero"),
      same: count("same"),
      delete: 0,
      skip: count("skip"),
      error: count("error"),
    },
    matchedCount: matched.length,
    increased: changed.filter((e) => e.quantity! > e.previousQuantity!).length,
    decreased: changed.filter((e) => e.quantity! < e.previousQuantity!).length,
    negativeCount: matched.filter((e) => (e.quantity ?? 0) < 0).length,
    zeroCount: zeroEntries.length,
    unknownCodes: [...new Set(entries.filter((e) => e.kind === "skip").map((e) => e.code))].slice(0, UNKNOWN_CODES_SHOWN),
  };
};

// 確認の画面に返す行(エラー → 更新 → 0にする → 新規 → 未登録 の順に、区分ごとに最大200行)
export type StoreStockPreviewRow = {
  line: number;
  kind: StoreStockKind;
  code: string;
  productName: string;
  detail: string;
};

const quantityText = (n: number | null): string => (n === null ? "（なし）" : n.toLocaleString("ja-JP"));

export const previewStoreStockRows = (entries: StoreStockEntry[]): StoreStockPreviewRow[] =>
  (["error", "update", "zero", "add", "skip"] as const).flatMap((kind) =>
    entries
      .filter((e) => e.kind === kind)
      .slice(0, STORE_STOCK_PREVIEW_ROWS_PER_KIND)
      .map((e) => ({
        line: e.line,
        kind: e.kind,
        code: e.code,
        productName: e.productName,
        detail:
          e.kind === "error"
            ? e.errors.join("／")
            : e.kind === "skip"
              ? "商品マスタに無いため登録しません"
              : e.kind === "zero"
                ? `ファイルに無いため ${quantityText(e.previousQuantity)} → 0 にします`
                : `店舗の在庫 ${quantityText(e.previousQuantity)} → ${quantityText(e.quantity)}`,
      }))
  );

// 確認の結果から、登録する店舗の在庫(一致した商品の行)を取り出す
export const storeStocksToApply = (entries: StoreStockEntry[]): { productId: string; quantity: number }[] =>
  entries.flatMap((e) =>
    e.productId && e.quantity !== null && (e.kind === "add" || e.kind === "update" || e.kind === "same")
      ? [{ productId: e.productId, quantity: e.quantity }]
      : []
  );

// EV-12 手順2・3: 呼ぶ側のトランザクションの中で動かす。一致した商品の店舗の在庫を上書きし(B-01 の applyStocks)、
// ファイルに無い商品の店舗の在庫を0にする。上書きした品数と、0にした品数(前の数が0でなかったもの)を返す
export const applyStoreStocks = async (
  tx: TransactionSql,
  stocks: { productId: string; quantity: number }[]
): Promise<{ saved: number; zeroed: number }> => {
  const saved = await applyStocks(
    tx,
    stocks.map((s) => ({
      productId: s.productId,
      productCode: "",
      locationCode: STORE_LOCATION_CODE,
      quantity: s.quantity,
      // POS に引当は無いので空(B-01-仮-35)
      allocatedQuantity: null,
      availableQuantity: null,
    }))
  );
  const ids = stocks.map((s) => s.productId);
  const zeroedRows = await tx<{ previous_quantity: number | null }[]>`
    update inventory_levels
    set previous_quantity = quantity, quantity = 0, synced_at = now()
    where location_code = ${STORE_LOCATION_CODE} and product_id <> all(${ids}::uuid[])
    returning previous_quantity`;
  return { saved, zeroed: zeroedRows.filter((r) => r.previous_quantity !== 0).length };
};
