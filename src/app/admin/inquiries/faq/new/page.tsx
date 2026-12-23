import { requireAccess } from "@/utils/auth";
import { LinkButton } from "@/components/LinkButton";
import { PageHeading } from "@/components/PageHeading";
import { saveFaq } from "../actions";
import { FaqForm } from "../FaqForm";

// D-03 G03 よくある質問の新規(編集と同じ画面。03 EV-06)
export default async function NewFaqPage() {
  await requireAccess("inquiry_settings", "/admin/inquiries/faq/new");

  return (
    <div className="flex flex-col gap-4">
      <PageHeading title="よくある質問の新規作成">
        <LinkButton href="/admin/inquiries/faq">よくある質問の一覧へ</LinkButton>
      </PageHeading>
      <FaqForm action={saveFaq.bind(null, null)} initialValues={{ sort_order: "0", source_name: "site", is_active: "1" }} />
    </div>
  );
}
