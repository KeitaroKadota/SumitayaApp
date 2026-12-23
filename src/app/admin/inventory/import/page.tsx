import Link from "next/link";
import { requireAccess } from "@/utils/auth";
import { listRecentImports, type RecentImport } from "@/utils/orders";
import { RecentImportsCard } from "@/app/admin/orders/import/RecentImportsCard";
import { CrossmallImportForm } from "@/app/admin/orders/import/CrossmallImportForm";
import { cancelStockImport } from "./actions";

// G04 在庫CSVの取り込み(B-01 EV-05・EV-06)。
// 2026-12-23 管理画面の形の基準(G03 と同じ形): 朱の線の見出し、左に取り込み(1 選ぶ → 2 確認)、右に最近の取り込みと使うときの案内
export default async function StockImportPage() {
  await requireAccess("orders", "/admin/inventory/import");
  let recent: RecentImport[] | null = null;
  try {
    recent = await listRecentImports("crossmall_stock");
  } catch (e) {
    console.error("取り込みの記録を読み込めませんでした:", e instanceof Error ? e.message : e);
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-3">
        <span className="h-7 w-1.5 rounded-sm bg-accent" aria-hidden="true" />
        <h1 className="text-2xl font-bold">在庫CSVの取り込み</h1>
      </div>
      <div className="flex flex-wrap items-start gap-4">
        <div className="min-w-0 flex-[999_1_560px]">
          <CrossmallImportForm
            uploadUrl="/admin/inventory/import/upload"
            description="CROSS MALL でダウンロードした在庫CSVを選んでください。"
            keyLabel="商品コード"
            subLabel="商品名"
            cancelAction={cancelStockImport}
          />
        </div>
        <aside className="flex min-w-0 flex-[1_1_320px] flex-col gap-3.5 lg:max-w-[360px]">
          <RecentImportsCard items={recent} unit="品" />
          <section className="flex flex-col gap-2 rounded-lg border border-line bg-surface p-4 text-sm">
            <h2 className="font-bold">CSVの取り込みを使うとき</h2>
            <p className="text-ink-muted">
              ふだんは注文と一緒に CROSS MALL から自動で取り込みます（毎朝7時と、8〜20時の毎時）。自動の取り込みが止まっているときや、まとめて取り込み直したいときに使います。
            </p>
            <ol className="flex list-decimal flex-col gap-1 pl-5">
              <li>CROSS MALL で在庫CSVをダウンロード</li>
              <li>左の 1 でファイルを選んで ［読み込む］</li>
              <li>2 の確認で件数とエラーを確かめて ［登録する］</li>
            </ol>
            <p className="text-xs text-ink-muted">
              ネット（CROSS MALL）の在庫だけが CSV の数に置き換わります。店舗の在庫は変わりません。登録した後、在庫の指標の記録と出荷指示の引当も行います。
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
