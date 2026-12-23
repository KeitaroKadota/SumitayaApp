import { requireAccess } from "@/utils/auth";
import { saveReplyTemplate } from "../actions";
import { TemplateForm } from "../TemplateForm";
import { TemplateHeading } from "../TemplateHeading";

// D-02 G03 返信のひな形の新規(編集と同じ画面。03 EV-07)
export default async function NewReplyTemplatePage() {
  await requireAccess("inquiry_settings", "/admin/inquiries/templates/new");

  return (
    <div className="flex flex-col gap-4">
      <TemplateHeading title="ひな形の新規作成" />
      <TemplateForm action={saveReplyTemplate.bind(null, null)} initialValues={{ sort_order: "0", is_active: "1" }} />
    </div>
  );
}
