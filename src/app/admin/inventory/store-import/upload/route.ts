// G06 店舗の在庫CSVの「読み込む」(EV-11)・「登録する」(EV-12)。CROSS MALL の在庫CSV(inventory/import/upload)と同じく
// Route Handler で受け取る。先頭で requireAccess を呼ぶ。未ログインなどのときはログイン画面などへの移動(redirect)になる。
import { revalidatePath } from "next/cache";
import { requireAccess } from "@/utils/auth";
import { transaction } from "@/utils/db";
import { ENCODING_LABELS } from "@/utils/csvImport/decode";
import { readUploadedCsv } from "@/utils/csvImport/engine";
import { createPreviewBatch, getBatch, lockBatch, markBatchApplied } from "@/utils/csvImport/batches";
import { isSameOrigin, type CrossmallImportResponse } from "@/utils/crossmall/importChecks";
import { recordInventoryKpi } from "@/utils/crossmall/laterLinks";
import { formatQuantity } from "@/utils/format";
import { todayJST } from "@/utils/jst";
import {
  STORE_STOCK_READ_OPTIONS,
  applyStoreStocks,
  planStoreStockImport,
  previewStoreStockRows,
  storeStocksToApply,
  type StoreStockKind,
  type StoreStockPlan,
} from "@/utils/storeStock";
import { checkStoreStockPreviewBatch } from "../importChecks";

// 品数の多いCSVを考え、実行時間の上限を長めにする(CROSS MALL の在庫CSVと同じ)
export const maxDuration = 60;

const NEXT = "/admin/inventory/store-import";
const KIND_LABELS: Record<StoreStockKind, string> = {
  add: "新規",
  update: "更新",
  same: "変更なし",
  zero: "0にする",
  skip: "未登録",
  error: "エラー",
};

const json = (body: CrossmallImportResponse, status = 200) => Response.json(body, { status });

// 確認の画面に出す件数と警告(02 G06)
const previewBody = (plan: Extract<StoreStockPlan, { ok: true }>) => {
  const c = plan.counts;
  const summary = [
    `行数 ${formatQuantity(plan.dataRowCount)}行 → 商品マスタと一致 ${formatQuantity(plan.matchedCount)}品／未登録 ${formatQuantity(c.skip)}品（登録しない）`,
    `店舗の在庫数が前回から変わった商品 ${formatQuantity(plan.increased + plan.decreased)}品（増 ${formatQuantity(plan.increased)}・減 ${formatQuantity(plan.decreased)}）`,
    // 【仮】B-01-仮-38 ファイルに無い商品は0にする
    `ファイルに無いため店舗の在庫を0にする商品 ${formatQuantity(plan.zeroCount)}品`,
    ...(plan.negativeCount > 0 ? [`在庫数がマイナスの商品 ${formatQuantity(plan.negativeCount)}品（そのまま登録します）`] : []),
  ];
  const warnings = [
    ...(c.skip > 0
      ? [
          `商品マスタに無い商品コード ${formatQuantity(c.skip)}品: ${plan.unknownCodes.join("、")}${c.skip > plan.unknownCodes.length ? " ほか" : ""}（この行は登録しません。商品マスタか読み替えのコード〔レジ〕に足してから取り込み直してください）`,
        ]
      : []),
    ...(plan.zeroCount > 0
      ? [
          `このファイルは店舗の在庫の全部として扱います。ファイルに無い ${formatQuantity(plan.zeroCount)}品の店舗の在庫は0になります（「0にする」の区分で確かめてください）。`,
        ]
      : []),
  ];
  return {
    summary,
    warnings,
    errorCount: c.error,
    // CH-21 一致した商品が1品以上
    hasChanges: plan.matchedCount > 0,
    applyLabel: "登録する",
    tabs: [
      { key: "update", label: "更新", count: plan.entries.filter((e) => e.kind === "update").length },
      { key: "add", label: "新規", count: c.add },
      { key: "zero", label: "0にする", count: plan.zeroCount },
      { key: "skip", label: "未登録", count: c.skip },
      { key: "error", label: "エラー", count: c.error },
    ],
    rows: previewStoreStockRows(plan.entries).map((r) => ({
      line: r.line,
      kind: r.kind,
      kindLabel: KIND_LABELS[r.kind],
      isError: r.kind === "error",
      key: r.code,
      sub: r.productName,
      detail: r.detail,
      warning: null,
    })),
  };
};

export async function POST(request: Request) {
  // EV-11・EV-12 手順1
  const me = await requireAccess("inventory", NEXT);
  if (!isSameOrigin(request)) return json({ ok: false, error: "この画面から操作してください。" }, 403);

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return json({ ok: false, error: STORE_STOCK_READ_OPTIONS.fileError }, 400);
  }
  const intent = formData.get("intent");

  // EV-11 手順2: CH-01、文字コードを判定して読む(A-01 の共通の処理)
  const read = await readUploadedCsv(formData.get("file"), STORE_STOCK_READ_OPTIONS);
  if (!read.ok) return json({ ok: false, error: read.error });

  const plan = async (): Promise<StoreStockPlan> => {
    try {
      return await planStoreStockImport(read.header, read.rows);
    } catch (e) {
      console.error("店舗の在庫CSVを確認できませんでした:", e instanceof Error ? e.message : e);
      return { ok: false, error: "データの読み込みに失敗しました。もう一度お試しください。" };
    }
  };

  if (intent === "preview") {
    // EV-11 手順2〜5
    const planned = await plan();
    if (!planned.ok) return json({ ok: false, error: planned.error });

    // 手順6: 取り込みの記録(previewed)の行だけ作る。整えた結果は保存しない
    let batchId: string;
    try {
      batchId = await createPreviewBatch({
        kind: "store_stock",
        fileName: read.fileName,
        fileSize: read.fileSize,
        fileHash: read.fileHash,
        encoding: read.encoding,
        dataRowCount: planned.dataRowCount,
        counts: planned.counts,
        createdBy: me.id,
      });
    } catch (e) {
      console.error("取り込みの記録を作れませんでした:", e instanceof Error ? e.message : e);
      return json({ ok: false, error: "保存できませんでした。SQL 0055 を実行したか確かめてください。" });
    }

    const body = previewBody(planned);
    return json({
      ok: true,
      step: "preview",
      preview: {
        batchId,
        fileName: read.fileName,
        encodingLabel: ENCODING_LABELS[read.encoding],
        dataRowCount: planned.dataRowCount,
        unusedColumns: planned.unusedColumns,
        ...body,
        warnings: [
          ...(read.hasReplacementChar ? ["文字化けしているかもしれません。書き出したときの文字コードを確かめてください。"] : []),
          ...body.warnings,
        ],
      },
    });
  }

  if (intent !== "apply") return json({ ok: false, error: "もう一度『読み込む』を押してください。" }, 400);

  // EV-12 手順1: 共通のチェック(確認中・本人)、指紋、EV-11 の手順2〜5 のやり直し、CH-09・CH-21
  const batch = await getBatch(String(formData.get("batch_id") ?? ""));
  const batchError = checkStoreStockPreviewBatch(batch, me, new Date());
  if (batchError || !batch) return json({ ok: false, error: batchError ?? "この取り込みは登録できません。" });
  if (batch.fileHash !== read.fileHash)
    return json({ ok: false, error: "確認したファイルと違います。もう一度『読み込む』を押してください。" });
  const planned = await plan();
  if (!planned.ok) return json({ ok: false, error: planned.error });
  if (planned.counts.error > 0)
    return json({ ok: false, error: "エラーがあるため登録できません。CSVを直して読み込み直してください。" });
  const stocks = storeStocksToApply(planned.entries);
  if (stocks.length === 0) return json({ ok: false, error: "登録する内容がありません。" });

  // 手順2〜4: 1つのトランザクションで上書き・0にして、記録を登録済みにする。失敗したら全部取りやめる
  let result: { saved: number; zeroed: number } | "already";
  try {
    result = await transaction(
      async (tx) => {
        const locked = await lockBatch(tx, batch.id);
        if (!locked || locked.status !== "previewed") return "already" as const;
        const r = await applyStoreStocks(tx, stocks);
        await markBatchApplied(tx, batch.id, planned.counts, planned.dataRowCount, me.id);
        return r;
      },
      { timeoutMs: 55_000 }
    );
  } catch (e) {
    console.error("店舗の在庫CSVを登録できませんでした:", e instanceof Error ? e.message : e);
    return json({ ok: false, error: "登録できませんでした。何も登録されていません。" });
  }
  if (result === "already") return json({ ok: false, error: "この取り込みはすでに登録済み・取消済みです。" });

  // 手順5: 確定の後に A-05 の在庫の指標を記録する(合計が変わるため。失敗しても取り込みは成功のまま)
  let kpi = "";
  try {
    const recorded = await recordInventoryKpi(todayJST());
    if (recorded === false) kpi = ",kpi_failed";
  } catch (e) {
    console.error("在庫の指標を記録できませんでした:", e instanceof Error ? e.message : e);
    kpi = ",kpi_failed";
  }

  // B-02 の引当はネットの在庫だけを使うので、ここでは呼ばない(B-01-仮-41)
  // 手順6: G05 へ(?store_imported=品数,0にした品数[,kpi_failed])
  revalidatePath("/admin/inventory");
  return json({
    ok: true,
    step: "applied",
    redirectTo: `/admin/inventory?store_imported=${result.saved},${result.zeroed}${kpi}`,
  });
}
