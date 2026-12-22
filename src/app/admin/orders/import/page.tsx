import Link from "next/link";
import { requireAccess } from "@/utils/auth";
import { listRecentImports, type RecentImport } from "@/utils/orders";
import { cancelOrderImport } from "./actions";
import { CrossmallImportForm } from "./CrossmallImportForm";
import { RecentImportsCard } from "./RecentImportsCard";

// G03 受注CSVの取り込み(B-01 EV-03・EV-04)。
// 2026-12-22 管理画面の形の基準: 朱の線の見出し、左に取り込み(1 選ぶ → 2 確認)、右に最近の取り込みと CSV の出し方
export default async function OrderImportPage() {
  await requireAccess("orders", "/admin/orders/import");
  let recent: RecentImport[] | null = null;
  try {
    recent = await listRecentImports("crossmall_orders");
  } catch (e) {
    console.error("取り込みの記録を読み込めませんでした:", e instanceof Error ? e.message : e);
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-3">
        <span className="h-7 w-1.5 rounded-sm bg-accent" aria-hidden="true" />
        <h1 className="text-2xl font-bold">受注CSVの取り込み</h1>
      </div>
      <div className="flex flex-wrap items-start gap-4">
        <div className="min-w-0 flex-[999_1_560px]">
          <CrossmallImportForm
            uploadUrl="/admin/orders/import/upload"
            description="CROSS MALL の「受注データ出力」でダウンロードしたCSVを選んでください。"
            keyLabel="受注番号"
            subLabel="注文日時"
            cancelAction={cancelOrderImport}
          />
        </div>
        <aside className="flex min-w-0 flex-[1_1_320px] flex-col gap-3.5 lg:max-w-[360px]">
          <RecentImportsCard items={recent} />
          <section className="flex flex-col gap-2 rounded-lg border border-line bg-surface p-4 text-sm">
            <h2 className="font-bold">CSVの取り込みを使うとき</h2>
            <p className="text-ink-muted">
              ふだんは CROSS MALL から自動で取り込みます（毎朝7時と、8〜20時の毎時）。自動の取り込みが止まっているときや、まとめて取り込み直したいときに使います。
            </p>
            <ol className="flex list-decimal flex-col gap-1 pl-5">
              <li>CROSS MALL の「受注データ出力」でCSVをダウンロード</li>
              <li>左の 1 でファイルを選んで ［読み込む］</li>
              <li>2 の確認で件数とエラーを確かめて ［登録する］</li>
            </ol>
            <p className="text-xs text-ink-muted">登録した後、例外注文の確認と出荷指示の引当も行います。</p>
            <Link href="/admin/orders" className="font-bold text-primary hover:underline">
              受注の一覧へ →
            </Link>
          </section>
        </aside>
      </div>
    </div>
  );
}
