import { requireAccess } from "@/utils/auth";
import { LinkButton } from "@/components/LinkButton";
import { PageHeading } from "@/components/PageHeading";
import { saveSupplier } from "../actions";
import { SupplierForm } from "../SupplierForm";

// G08 仕入先の新規登録(詳細と同じ画面。CMN-02 EV-15)
export default async function NewSupplierPage() {
  await requireAccess("suppliers", "/admin/suppliers/new");

  return (
    <div className="flex flex-col gap-4">
      <PageHeading title="仕入先の新規登録">
        <LinkButton href="/admin/suppliers">一覧へ</LinkButton>
      </PageHeading>
      <SupplierForm mode="new" action={saveSupplier.bind(null, null)} initialValues={{}} isActive />
    </div>
  );
}
