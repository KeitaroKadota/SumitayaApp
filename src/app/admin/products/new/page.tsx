import { requireAccess } from "@/utils/auth";
import { LinkButton } from "@/components/LinkButton";
import { PageHeading } from "@/components/PageHeading";
import { saveProduct } from "../actions";
import { listSupplierOptions } from "../productData";
import { ProductForm } from "../ProductForm";

// 0.6 追記: 受注の詳細の「この商品を登録」から渡される初期値(商品コード100文字・商品名200文字まで。長すぎるものは使わない)
const initialText = (value: string | string[] | undefined, max: number): string | undefined => {
  const v = typeof value === "string" ? value.trim() : "";
  return v && v.length <= max ? v : undefined;
};

// G05 商品の新規登録(詳細と同じ画面。CMN-02 EV-08)。読み替えのコードの欄は出さない
export default async function NewProductPage({ searchParams }: PageProps<"/admin/products/new">) {
  await requireAccess("products", "/admin/products/new");
  const query = await searchParams;
  const code = initialText(query.code, 100);
  const name = initialText(query.name, 200);
  const suppliers = await listSupplierOptions(null);

  return (
    <div className="flex flex-col gap-4">
      <PageHeading title="商品の新規登録">
        <LinkButton href="/admin/products">一覧へ</LinkButton>
      </PageHeading>
      <ProductForm
        mode="new"
        action={saveProduct.bind(null, null)}
        suppliers={suppliers}
        isActive
        // 【仮】売価は税込、税率は10%を初期値にする(00_仮決め一覧 CMN02-仮-06)
        initialValues={{
          sell_price_tax_included: "1",
          tax_rate: "10",
          ...(code ? { product_code: code } : {}),
          ...(name ? { name } : {}),
        }}
      />
    </div>
  );
}
