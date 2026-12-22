import Link from "next/link";
import { redirect } from "next/navigation";
import { canAccess, requireLogin } from "@/utils/auth";
import { formatDateTime, formatQuantity } from "@/utils/format";
import {
  INVENTORY_PAGE_SIZE,
  STOCK_STALE_HOURS,
  countInventoryStates,
  getLatestStockSyncedAt,
  isStockState,
  isStockStale,
  listInventory,
  stockAgeDays,
  type StockState,
} from "@/utils/inventoryLevels";
import { STORE_LOCATION_CODE } from "@/utils/csvImport/kinds/storeStockColumns";
import { PRODUCT_CATEGORIES } from "@/utils/masterRules";
import { Alert } from "@/components/Alert";
import { buttonClassName } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { Field } from "@/components/Field";
import { LinkButton } from "@/components/LinkButton";
import { Pagination } from "@/components/Pagination";
import { Select } from "@/components/Select";
import { TextInput } from "@/components/TextInput";
import { TABLE_BODY_ROW, TABLE_HEAD_CELL, TABLE_SCROLL_BOX } from "@/components/tableStyle";

// 在庫の状態(2026-12-22 G05 の見直し。案3)。色: マイナス 赤・0 灰・1〜899 藍・900以上 黄
const STATE_META: Record<StockState, { label: string; tab: string; bar: string; tag: string | null }> = {
  negative: { label: "マイナス", tab: "マイナス", bar: "bg-danger", tag: "bg-[#FCEDEA] text-danger" },
  zero: { label: "0", tab: "0", bar: "bg-[#B8B4AC]", tag: "bg-[#EEEDEA] text-ink-muted" },
  normal: { label: "1〜899", tab: "1〜899", bar: "bg-primary", tag: null },
  placeholder: { label: "900以上", tab: "900以上", bar: "bg-warning", tag: "bg-warning-soft text-warning" },
};
const stateOf = (n: number): StockState => (n < 0 ? "negative" : n === 0 ? "zero" : n >= 900 ? "placeholder" : "normal");
const TAG_TEXT: Partial<Record<StockState, string>> = { negative: "マイナス", zero: "0", placeholder: "仮の数？" };

const str = (v: string | string[] | undefined): string => (typeof v === "string" ? v.trim() : "");

// 前回との差(+3・−3。前回が無ければ空)
const diffText = (quantity: number | null, previous: number | null): string => {
  if (quantity === null || previous === null) return "";
  const d = quantity - previous;
  return d > 0 ? `+${formatQuantity(d)}` : formatQuantity(d);
};

// 在庫の行が無い置き場所は「—」
const qtyText = (n: number | null): string => (n === null ? "—" : formatQuantity(n));

// G05 在庫の一覧(B-01 EV-07)。検索とページ送りは URL の ?q=&category=&state=&page= で持つ(前の ?zero=1 は state=zero)。
// 2026-12-22 G05 の見直し(案3): 取り込みの時点の1行、状態のタイル4つ、整い具合の帯、藍の帯のカードに状態のタブと共通の表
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
  const stateParam = str(params.state) || (str(params.zero) === "1" ? "zero" : "");
  const state: StockState | "" = isStockState(stateParam) ? stateParam : "";
  const page = Math.max(1, Math.floor(Number(str(params.page)) || 1));

  // 手順2・3(在庫の時点は置き場所ごと)
  const [{ total, items }, syncedAt, storeSyncedAt, allStates, filteredStates] = await Promise.all([
    listInventory({ q, category, state }, page),
    getLatestStockSyncedAt(),
    getLatestStockSyncedAt(STORE_LOCATION_CODE),
    countInventoryStates({ q: "", category: "" }),
    q || category ? countInventoryStates({ q, category }) : null,
  ]);
  const tabStates = filteredStates ?? allStates;
  const allTotal = allStates.negative + allStates.zero + allStates.normal + allStates.placeholder;
  const tabTotal = tabStates.negative + tabStates.zero + tabStates.normal + tabStates.placeholder;
  const stale = syncedAt ? isStockStale(syncedAt) : false;
  const staleDays = syncedAt ? stockAgeDays(syncedAt) : 0;

  const hrefOf = (p: number, st: StockState | "" = state) => {
    const sp = new URLSearchParams();
    if (q) sp.set("q", q);
    if (category) sp.set("category", category);
    if (st) sp.set("state", st);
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
      <div className="flex flex-col items-start gap-2.5">
        <div className="flex items-center gap-3">
          <span className="h-7 w-1.5 rounded-sm bg-accent" aria-hidden="true" />
          <h1 className="text-2xl font-bold">在庫</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          {importButtons}
          {/* 在庫の増減・循環棚卸は inventory を使える人だけ */}
          {canImportStore && (
            <>
              <LinkButton href="/admin/inventory/movements">在庫の増減へ</LinkButton>
              <LinkButton href="/admin/stocktake">循環棚卸へ</LinkButton>
            </>
          )}
        </div>
      </div>

      {(importedMessage || storeImportedMessage) && (
        <Alert tone="success">
          {importedMessage ?? storeImportedMessage}
          {kpiFailed && "在庫の指標を記録できませんでした（A-05 の画面で記録し直せます）。"}
        </Alert>
      )}

      {/* CH-12 取り込みの時点。ネットは24時間より古ければ赤。店舗は出すだけ(定休日は取り込まないため。B-01-仮-42) */}
      <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
        {syncedAt === null ? (
          <span className="text-ink-muted">ネット（CROSS MALL）の在庫: まだ取り込んでいません</span>
        ) : stale ? (
          <span className="font-bold text-danger">
            ネット（CROSS MALL）の在庫: {formatDateTime(syncedAt)} 時点（
            {staleDays >= 1 ? `${formatQuantity(staleDays)}日前` : `${STOCK_STALE_HOURS}時間より前`}。在庫CSVを取り込んでください）
          </span>
        ) : (
          <span>ネット（CROSS MALL）の在庫: {formatDateTime(syncedAt)} 時点</span>
        )}
        <span className="text-ink-muted">店舗（POS）の在庫: {storeSyncedAt ? `${formatDateTime(storeSyncedAt)} 時点` : "まだ取り込んでいません"}</span>
      </div>

      {/* 状態のタイル(押すとそのタブへ) */}
      <div className="flex flex-wrap gap-3">
        <Stat href={hrefOf(1, "negative")} label="在庫がマイナス" value={`${formatQuantity(allStates.negative)}品`} sub="数が合っていない可能性" tone={allStates.negative > 0 ? "danger" : ""} />
        <Stat href={hrefOf(1, "zero")} label="在庫0" value={`${formatQuantity(allStates.zero)}品`} sub="マイナスを除く" />
        <Stat href={hrefOf(1, "placeholder")} label="在庫が900以上" value={`${formatQuantity(allStates.placeholder)}品`} sub="仮の数の可能性（在庫の指標から外している）" tone={allStates.placeholder > 0 ? "warning" : ""} />
        <Stat href={hrefOf(1, "normal")} label="在庫あり（1〜899）" value={`${formatQuantity(allStates.normal)}品`} sub={`全${formatQuantity(allTotal)}品`} />
      </div>

      {/* 整い具合の帯(全体の割合) */}
      {allTotal > 0 && (
        <section className="flex flex-col gap-2 rounded-lg border border-line bg-surface px-4 py-3.5">
          <h2 className="font-bold">在庫の整い具合（店舗＋ネットの合計・全{formatQuantity(allTotal)}品）</h2>
          <div className="flex h-[18px] gap-0.5 overflow-hidden rounded" role="img" aria-label={`マイナス ${allStates.negative}品、0 ${allStates.zero}品、1〜899 ${allStates.normal}品、900以上 ${allStates.placeholder}品`}>
            {(["negative", "zero", "normal", "placeholder"] as StockState[]).map((st) =>
              allStates[st] > 0 ? <span key={st} className={STATE_META[st].bar} style={{ flex: allStates[st] }} /> : null
            )}
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
            {(["negative", "zero", "normal", "placeholder"] as StockState[]).map((st) => (
              <span key={st} className="inline-flex items-center gap-1.5 tabular-nums">
                <span className={`inline-block size-2.5 rounded-sm ${STATE_META[st].bar}`} aria-hidden="true" />
                {STATE_META[st].label} {formatQuantity(allStates[st])}（{Math.round((allStates[st] / allTotal) * 100)}%）
              </span>
            ))}
          </div>
        </section>
      )}

      {/* 主役のカード */}
      <section className="overflow-hidden rounded-lg border border-line bg-surface">
        <h2 className="flex flex-wrap items-center justify-between gap-2 bg-primary px-5 py-3 font-bold text-white">
          <span>在庫</span>
          <span className="text-xs font-normal opacity-90">商品コード順</span>
        </h2>
        <nav className="flex flex-wrap gap-1 border-b border-line px-3" aria-label="在庫の状態">
          {([["", "すべて", tabTotal], ...(["negative", "zero", "placeholder", "normal"] as StockState[]).map((st) => [st, STATE_META[st].tab, tabStates[st]])] as [StockState | "", string, number][]).map(
            ([st, label, n]) => {
              const current = state === st;
              return (
                <Link
                  key={st || "all"}
                  href={hrefOf(1, st)}
                  aria-current={current ? "page" : undefined}
                  className={`-mb-px inline-flex min-h-11 items-center gap-1.5 border-b-[3px] px-3.5 font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                    current ? "border-primary text-primary" : st === "negative" && n > 0 ? "border-transparent text-danger" : "border-transparent text-ink-muted hover:text-ink"
                  }`}
                >
                  {label}
                  <span className="text-xs font-normal">{formatQuantity(n)}</span>
                </Link>
              );
            }
          )}
        </nav>
        <div className="flex flex-col gap-3 p-5">
          <form method="get" className="flex flex-wrap items-end gap-3">
            {state && <input type="hidden" name="state" value={state} />}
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
            <button type="submit" className={buttonClassName("secondary")}>
              検索
            </button>
          </form>

          {items.length === 0 ? (
            <EmptyState
              message={q || category || state ? "条件に合う在庫はありません。" : "在庫はまだありません。"}
              action={canImport || canImportStore ? <div className="flex flex-wrap justify-center gap-2">{importButtons}</div> : undefined}
            />
          ) : (
            <>
              <div className={TABLE_SCROLL_BOX}>
                <table className="w-full text-sm">
                  <thead className="text-left">
                    <tr>
                      <th className={TABLE_HEAD_CELL}>商品コード</th>
                      <th className={TABLE_HEAD_CELL}>商品名</th>
                      <th className={`${TABLE_HEAD_CELL} text-right`}>店舗</th>
                      <th className={`${TABLE_HEAD_CELL} text-right`}>ネット</th>
                      <th className={`${TABLE_HEAD_CELL} text-right`}>合計</th>
                      <th className={`${TABLE_HEAD_CELL} text-right`}>引当済み</th>
                      <th className={`${TABLE_HEAD_CELL} text-right`}>販売可能</th>
                      <th className={`${TABLE_HEAD_CELL} text-right`}>前回との差</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((i) => {
                      const st = stateOf(i.totalQuantity);
                      const tag = STATE_META[st].tag;
                      return (
                        <tr key={i.productId} className={TABLE_BODY_ROW}>
                          <td className="px-3 py-2 tabular-nums">{i.productCode}</td>
                          <td className="px-3 py-2">
                            {i.name}
                            {tag && <span className={`ml-1.5 inline-flex rounded-full px-2 py-px text-[11px] font-bold whitespace-nowrap ${tag}`}>{TAG_TEXT[st]}</span>}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums">{qtyText(i.storeQuantity)}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{qtyText(i.quantity)}</td>
                          <td className={`px-3 py-2 text-right font-bold tabular-nums ${i.totalQuantity <= 0 ? "text-danger" : ""}`}>{formatQuantity(i.totalQuantity)}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{i.allocatedQuantity !== null ? formatQuantity(i.allocatedQuantity) : ""}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{i.availableQuantity !== null ? formatQuantity(i.availableQuantity) : ""}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{diffText(i.quantity, i.previousQuantity)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <Pagination total={total} page={page} pageSize={INVENTORY_PAGE_SIZE} hrefOf={(p) => hrefOf(p)} />
            </>
          )}
          {/* B-03 01 7章: 取り込んだ後の増減を足し引きしている(ネットの在庫だけ。B-03-仮-12) */}
          <p className="text-xs text-ink-muted">
            ※ ネットの在庫には、取り込んだ後に登録した在庫の増減（仕入れの入荷・完成品の受け入れ・返品など）を足し引きしています。次の取り込みで CROSS MALL の数に置き換わります。店舗の在庫は、閉店の後に POS の在庫CSVを取り込んだ数です。「引当済み」「販売可能」「前回との差」はネットの数です。状態（マイナス・0・900以上）は店舗＋ネットの合計で分けています。
          </p>
        </div>
      </section>
    </div>
  );
}

// 数字のタイル(押すとそのタブへ)
function Stat({ label, value, sub, tone = "", href }: { label: string; value: string; sub: string; tone?: "danger" | "warning" | ""; href: string }) {
  const box = tone === "danger" ? "border-danger bg-[#FCEDEA]" : tone === "warning" ? "border-warning-line bg-warning-soft" : "border-line bg-surface";
  const ink = tone === "danger" ? "text-danger" : tone === "warning" ? "text-warning" : "";
  return (
    <Link
      href={href}
      className={`flex min-w-[200px] flex-1 flex-col gap-0.5 rounded-lg border px-4 py-3 hover:shadow-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${box}`}
    >
      <span className={`text-xs ${tone ? `font-bold ${ink}` : "text-ink-muted"}`}>{label}</span>
      <span className={`text-[22px] font-bold tabular-nums ${ink}`}>{value}</span>
      <span className="text-xs text-ink-muted">{sub}</span>
    </Link>
  );
}
