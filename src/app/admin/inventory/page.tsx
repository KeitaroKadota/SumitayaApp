import { redirect } from "next/navigation";
import { canAccess, requireLogin } from "@/utils/auth";
import { formatDateTime, formatQuantity } from "@/utils/format";
import {
  INVENTORY_PAGE_SIZE,
  STOCK_STALE_HOURS,
  getLatestStockSyncedAt,
  isStockStale,
  listInventory,
  stockAgeDays,
} from "@/utils/inventoryLevels";
import { STORE_LOCATION_CODE } from "@/utils/csvImport/kinds/storeStockColumns";
import { PRODUCT_CATEGORIES } from "@/utils/masterRules";
import { Alert } from "@/components/Alert";
import { buttonClassName } from "@/components/Button";
import { Checkbox } from "@/components/Checkbox";
import { EmptyState } from "@/components/EmptyState";
import { Field } from "@/components/Field";
import { LinkButton } from "@/components/LinkButton";
import { Pagination } from "@/components/Pagination";
import { Select } from "@/components/Select";
import { TextInput } from "@/components/TextInput";

const str = (v: string | string[] | undefined): string => (typeof v === "string" ? v.trim() : "");

// 前回との差(+3・−3。前回が無ければ空)
const diffText = (quantity: number | null, previous: number | null): string => {
  if (quantity === null || previous === null) return "";
  const d = quantity - previous;
  return d > 0 ? `+${formatQuantity(d)}` : formatQuantity(d);
};

// 在庫の行が無い置き場所は「—」
const qtyText = (n: number | null): string => (n === null ? "—" : formatQuantity(n));

// G05 在庫の一覧(B-01 EV-07)。検索とページ送りは URL の ?q=&category=&zero=&page= で持つ。
// 2026-12-14 追記: 店舗・ネット・合計を並べる(02 G05 の 0.7 追記、【仮】B-01-仮-42)
export default async function InventoryPage({ searchParams }: PageProps<"/admin/inventory">) {
  // 手順1: orders か inventory のどちらかを使える人(工場の人も見られる。01 3章)
  const me = await requireLogin("/admin/inventory");
  if (!canAccess(me.roles, "orders") && !canAccess(me.roles, "inventory")) redirect("/no-permission");
  // 手順4: CROSS MALL の在庫CSVは orders、店舗の在庫CSVは inventory を使える人にだけ出す(B-01-仮-43)
  const canImport = canAccess(me.roles, "orders");
  const canImportStore = canAccess(me.roles, "inventory");

  const params = await searchParams;
  const q = str(params.q).slice(0, 100);
  const category = str(params.category) in PRODUCT_CATEGORIES ? str(params.category) : "";
  const zeroOnly = str(params.zero) === "1";
  const page = Math.max(1, Math.floor(Number(str(params.page)) || 1));

  // 手順2・3(在庫の時点は置き場所ごと)
  const [{ total, items }, syncedAt, storeSyncedAt] = await Promise.all([
    listInventory({ q, category, zeroOnly }, page),
    getLatestStockSyncedAt(),
    getLatestStockSyncedAt(STORE_LOCATION_CODE),
  ]);
  const stale = syncedAt ? isStockStale(syncedAt) : false;
  const staleDays = syncedAt ? stockAgeDays(syncedAt) : 0;

  const hrefOf = (p: number) => {
    const sp = new URLSearchParams();
    if (q) sp.set("q", q);
    if (category) sp.set("category", category);
    if (zeroOnly) sp.set("zero", "1");
    if (p > 1) sp.set("page", String(p));
    const s = sp.toString();
    return s ? `/admin/inventory?${s}` : "/admin/inventory";
  };

  // EV-06 手順6: 取り込みの結果(?imported=品数[,kpi_failed])
  const imported = str(params.imported).split(",");
  const importedMessage = imported[0] ? `${formatQuantity(Number(imported[0]))}品の在庫を更新しました。` : null;
  // EV-12 手順6: 店舗の在庫の取り込みの結果(?store_imported=品数,0にした品数[,kpi_failed])
  const storeImported = str(params.store_imported).split(",");
  const storeZeroed = Number(storeImported[1]) || 0;
  const storeImportedMessage = storeImported[0]
    ? `店舗の在庫を${formatQuantity(Number(storeImported[0]))}品更新しました。${storeZeroed > 0 ? `ファイルに無い${formatQuantity(storeZeroed)}品は0にしました。` : ""}`
    : null;
  const kpiFailed = imported[1] === "kpi_failed" || storeImported[2] === "kpi_failed";

  const importButtons = (
    <>
      {canImportStore && (
        <LinkButton href="/admin/inventory/store-import" variant={canImport ? "secondary" : "primary"}>
          店舗の在庫CSVを取り込む
        </LinkButton>
      )}
      {canImport && (
        <LinkButton href="/admin/inventory/import" variant="primary">
          在庫CSVを取り込む
        </LinkButton>
      )}
    </>
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold">在庫</h1>
        <div className="flex flex-wrap gap-2">{importButtons}</div>
      </div>

      {(importedMessage || storeImportedMessage) && (
        <Alert tone="success">
          {importedMessage ?? storeImportedMessage}
          {kpiFailed && "在庫の指標を記録できませんでした（A-05 の画面で記録し直せます）。"}
        </Alert>
      )}

      {/* CH-12 ネットの在庫の時点。24時間より古ければ注意 */}
      {syncedAt === null ? (
        <p className="text-sm text-ink-muted">ネット（CROSS MALL）の在庫はまだ取り込んでいません。</p>
      ) : stale ? (
        <Alert tone="warning">
          ネット（CROSS MALL）の在庫: {formatDateTime(syncedAt)} 時点。
          {staleDays >= 1 ? `${formatQuantity(staleDays)}日前の在庫です。` : `${STOCK_STALE_HOURS}時間より前の在庫です。`}
          在庫CSVを取り込んでください。
        </Alert>
      ) : (
        <p className="text-sm">ネット（CROSS MALL）の在庫: {formatDateTime(syncedAt)} 時点</p>
      )}
      {/* 店舗の在庫の時点は出すだけ(定休日は取り込まないため注意は出さない。B-01-仮-42) */}
      <p className="text-sm">
        店舗（POS）の在庫: {storeSyncedAt ? `${formatDateTime(storeSyncedAt)} 時点` : "まだ取り込んでいません。"}
      </p>
      {/* B-03 01 7章: 取り込んだ後の増減(検収・完成品の受け入れ・返品)を足し引きしている(ネットの在庫だけ。B-03-仮-12) */}
      <p className="text-sm text-ink-muted">
        ※ ネットの在庫には、取り込んだ後に登録した在庫の増減（仕入れの入荷・完成品の受け入れ・返品など）を足し引きしています。次の取り込みで
        CROSS MALL の数に置き換わります。店舗の在庫は、閉店の後に POS の在庫CSVを取り込んだ数です。「引当済み」「販売可能」「前回との差」はネットの数です。
      </p>

      <form method="get" className="flex flex-wrap items-end gap-3 rounded-lg border border-line bg-surface p-4">
        <Field id="q" label="検索">
          <TextInput id="q" name="q" defaultValue={q} placeholder="商品コード・商品名・JAN" className="w-72" />
        </Field>
        <Field id="category" label="分類">
          <Select id="category" name="category" defaultValue={category} className="w-44">
            <option value="">すべて</option>
            {Object.entries(PRODUCT_CATEGORIES).map(([code, label]) => (
              <option key={code} value={code}>
                {label}
              </option>
            ))}
          </Select>
        </Field>
        <Checkbox name="zero" value="1" label="在庫0のみ（合計）" defaultChecked={zeroOnly} />
        <button type="submit" className={buttonClassName("secondary")}>
          検索
        </button>
      </form>

      {items.length === 0 ? (
        <EmptyState
          message={q || category || zeroOnly ? "条件に合う在庫はありません。" : "在庫はまだありません。"}
          action={canImport || canImportStore ? <div className="flex flex-wrap justify-center gap-2">{importButtons}</div> : undefined}
        />
      ) : (
        <>
          <Pagination total={total} page={page} pageSize={INVENTORY_PAGE_SIZE} hrefOf={hrefOf} />
          <div className="overflow-x-auto rounded-lg border border-line bg-surface">
            <table className="w-full text-sm">
              <thead className="border-b border-line bg-canvas text-left">
                <tr>
                  <th className="px-3 py-2">商品コード</th>
                  <th className="px-3 py-2">商品名</th>
                  <th className="px-3 py-2 text-right">店舗</th>
                  <th className="px-3 py-2 text-right">ネット</th>
                  <th className="px-3 py-2 text-right">合計</th>
                  <th className="px-3 py-2 text-right">引当済み</th>
                  <th className="px-3 py-2 text-right">販売可能</th>
                  <th className="px-3 py-2 text-right">前回との差</th>
                </tr>
              </thead>
              <tbody>
                {items.map((i) => (
                  <tr key={i.productId} className="border-b border-line last:border-b-0">
                    <td className="px-3 py-2 tabular-nums">{i.productCode}</td>
                    <td className="px-3 py-2">{i.name}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{qtyText(i.storeQuantity)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{qtyText(i.quantity)}</td>
                    <td className={`px-3 py-2 text-right tabular-nums ${i.totalQuantity <= 0 ? "font-bold text-danger" : ""}`}>
                      {formatQuantity(i.totalQuantity)}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {i.allocatedQuantity !== null ? formatQuantity(i.allocatedQuantity) : ""}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {i.availableQuantity !== null ? formatQuantity(i.availableQuantity) : ""}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{diffText(i.quantity, i.previousQuantity)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination total={total} page={page} pageSize={INVENTORY_PAGE_SIZE} hrefOf={hrefOf} />
        </>
      )}
    </div>
  );
}
