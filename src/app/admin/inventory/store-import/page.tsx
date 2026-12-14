import { requireAccess } from "@/utils/auth";
import { Alert } from "@/components/Alert";
import { BackLink } from "@/components/LinkButton";
import { CrossmallImportForm } from "@/app/admin/orders/import/CrossmallImportForm";
import { cancelStoreStockImport } from "./actions";

// G06 店舗の在庫CSVの取り込み(B-01 01 の 13章、03 EV-11・EV-12)。部品は G03・G04 と同じ
export default async function StoreStockImportPage() {
  await requireAccess("inventory", "/admin/inventory/store-import");

  return (
    <div className="flex flex-col gap-4">
      <div>
        <BackLink href="/admin/inventory" label="一覧へ" />
      </div>
      <h1 className="text-2xl font-bold">店舗の在庫CSVの取り込み</h1>
      {/* 【仮】B-01-仮-38 ファイルは店舗の在庫の全部として扱う */}
      <Alert tone="info">
        閉店の後に、POS で書き出した在庫CSVを取り込んでください（1日1回）。
        <br />
        ファイルは店舗の在庫の全部として扱います。ファイルに無い商品の店舗の在庫は0になります。ネット（CROSS MALL）の在庫は変わりません。
      </Alert>
      <CrossmallImportForm
        uploadUrl="/admin/inventory/store-import/upload"
        description="POS で書き出した在庫CSVを選んでください（『商品コード』と『在庫数』の列が要ります）。"
        keyLabel="商品コード"
        subLabel="商品名"
        cancelAction={cancelStoreStockImport}
      />
    </div>
  );
}
