import Link from "next/link";
import { requireAccess } from "@/utils/auth";
import { listRecentImports, type RecentImport } from "@/utils/orders";
import { RecentImportsCard } from "@/app/admin/orders/import/RecentImportsCard";
import { CrossmallImportForm } from "@/app/admin/orders/import/CrossmallImportForm";
import { cancelStoreStockImport } from "./actions";

// G06 店舗の在庫CSVの取り込み(B-01 01 の 13章、03 EV-11・EV-12)。部品は G03・G04 と同じ
// 2026-12-23 管理画面の形の基準(G03・G04 と同じ形): 朱の線の見出し、左に「0になる」の注意と取り込み、右に最近の取り込みと使うときの案内
export default async function StoreStockImportPage() {
  await requireAccess("inventory", "/admin/inventory/store-import");
  let recent: RecentImport[] | null = null;
  try {
    recent = await listRecentImports("store_stock");
  } catch (e) {
    console.error("取り込みの記録を読み込めませんでした:", e instanceof Error ? e.message : e);
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-3">
        <span className="h-7 w-1.5 rounded-sm bg-accent" aria-hidden="true" />
        <h1 className="text-2xl font-bold">店舗の在庫CSVの取り込み</h1>
      </div>
      <div className="flex flex-wrap items-start gap-4">
        <div className="flex min-w-0 flex-[999_1_560px] flex-col gap-3">
          {/* 【仮】B-01-仮-38 ファイルは店舗の在庫の全部として扱う */}
          <p className="rounded-md border border-warning-line bg-warning-soft px-3 py-2 text-sm text-warning">
            ⚠ ファイルは店舗の在庫の全部として扱います。<b>ファイルに無い商品の店舗の在庫は0になります。</b>
          </p>
          <CrossmallImportForm
            uploadUrl="/admin/inventory/store-import/upload"
            description="POS で書き出した在庫CSVを選んでください（『商品コード』と『在庫数』の列が要ります）。"
            keyLabel="商品コード"
            subLabel="商品名"
            cancelAction={cancelStoreStockImport}
          />
        </div>
        <aside className="flex min-w-0 flex-[1_1_320px] flex-col gap-3.5 lg:max-w-[360px]">
          <RecentImportsCard items={recent} unit="品" />
          <section className="flex flex-col gap-2 rounded-lg border border-line bg-surface p-4 text-sm">
            <h2 className="font-bold">使うとき</h2>
            <p className="text-ink-muted">閉店の後に、POS で書き出した在庫CSVを取り込んでください（1日1回。定休日は要りません）。</p>
            <ol className="flex list-decimal flex-col gap-1 pl-5">
              <li>POS で在庫CSVを書き出す</li>
              <li>左の 1 でファイルを選んで ［読み込む］</li>
              <li>2 の確認で件数・「0にする」品数・エラーを確かめて ［登録する］</li>
            </ol>
            <p className="text-xs text-ink-muted">
              店舗の在庫だけが置き換わります。ネット（CROSS MALL）の在庫は変わりません。登録した後、在庫の指標の記録も行います。
            </p>
            <Link href="/admin/inventory" className="font-bold text-primary hover:underline">
              在庫の一覧へ →
            </Link>
          </section>
        </aside>
      </div>
    </div>
  );
}
