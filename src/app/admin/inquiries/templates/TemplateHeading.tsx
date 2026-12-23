// 返信のひな形の編集・新規の見出し(2026-12-23 G03 の見直し 案1)。「←一覧へ」をやめ、見出しの下に一覧へのボタン
import { LinkButton } from "@/components/LinkButton";

export function TemplateHeading({ title }: { title: string }) {
  return (
    <div className="flex flex-col items-start gap-2.5">
      <div className="flex items-center gap-3">
        <span className="h-7 w-1.5 rounded-sm bg-accent" aria-hidden="true" />
        <h1 className="text-2xl font-bold">{title}</h1>
      </div>
      <LinkButton href="/admin/inquiries/templates">返信のひな形の一覧へ</LinkButton>
    </div>
  );
}
