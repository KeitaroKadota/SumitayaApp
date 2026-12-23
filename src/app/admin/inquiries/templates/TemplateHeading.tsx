// 返信のひな形の編集・新規の見出し(2026-12-23 G03 の見直し 案1)。「←一覧へ」をやめ、見出しの下に一覧へのボタン
import { LinkButton } from "@/components/LinkButton";
import { PageHeading } from "@/components/PageHeading";

export function TemplateHeading({ title }: { title: string }) {
  return (
    <PageHeading title={title}>
      <LinkButton href="/admin/inquiries/templates">返信のひな形の一覧へ</LinkButton>
    </PageHeading>
  );
}
