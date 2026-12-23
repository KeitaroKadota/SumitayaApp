import Link from "next/link";
import { requireAccess } from "@/utils/auth";
import { formatDateShort, formatQuantity } from "@/utils/format";
import { TEMPLATE_CATEGORIES, isTemplateCategory, purposeLabel, type TemplateCategory } from "@/utils/replyTemplateRules";
import { listReplyTemplates } from "@/utils/replyTemplates";
import { Alert } from "@/components/Alert";
import { AutoSubmitCheckbox } from "@/components/AutoSubmitCheckbox";
import { EmptyState } from "@/components/EmptyState";
import { LinkButton } from "@/components/LinkButton";
import { TABLE_BODY_ROW, TABLE_HEAD_CELL, TABLE_SCROLL_BOX } from "@/components/tableStyle";
import { TemplateCategoryPill } from "./TemplateCategoryPill";

const str = (v: string | string[] | undefined): string => (typeof v === "string" ? v : "");

// D-02 G02 返信のひな形の一覧(03 EV-06)。数十件の想定なので全件を読み、種類のタブの件数も画面で数える
// 2026-12-23 G02 の見直し(案1): 種類のタブ(件数付き)と表。使わないものは灰の札
export default async function ReplyTemplateListPage({ searchParams }: PageProps<"/admin/inquiries/templates">) {
  await requireAccess("inquiry_settings", "/admin/inquiries/templates");
  const params = await searchParams;
  const categoryRaw = str(params.category);
  const category = isTemplateCategory(categoryRaw) ? categoryRaw : null;
  const includeInactive = params.all === "1";
  const all = await listReplyTemplates({ category: null, includeInactive });
  const templates = category ? all.filter((t) => t.category === category) : all;

  const hrefOf = (c: TemplateCategory | null) => {
    const sp = new URLSearchParams();
    if (c) sp.set("category", c);
    if (includeInactive) sp.set("all", "1");
    const qs = sp.toString();
    return `/admin/inquiries/templates${qs ? `?${qs}` : ""}`;
  };
  const tabs: { key: TemplateCategory | null; label: string; count: number }[] = [
    { key: null, label: "すべて", count: all.length },
    ...(Object.keys(TEMPLATE_CATEGORIES) as TemplateCategory[]).map((k) => ({
      key: k,
      label: TEMPLATE_CATEGORIES[k],
      count: all.filter((t) => t.category === k).length,
    })),
  ];

  const createButton = (
    <LinkButton href="/admin/inquiries/templates/new" variant="primary">
      ＋ 新しく作る
    </LinkButton>
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col items-start gap-2.5">
        <div className="flex items-center gap-3">
          <span className="h-7 w-1.5 rounded-sm bg-accent" aria-hidden="true" />
          <h1 className="text-2xl font-bold">返信のひな形</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {createButton}
          <LinkButton href="/admin/inquiries">問い合わせへ</LinkButton>
        </div>
      </div>
      {params.saved === "1" && <Alert tone="success">保存しました。</Alert>}

      <section className="overflow-hidden rounded-lg border border-line bg-surface">
        <h2 className="flex flex-wrap items-center justify-between gap-2 bg-primary px-5 py-3 font-bold text-white">
          <span>返信のひな形</span>
          <span className="text-xs font-normal opacity-90">種類 → 並び順</span>
        </h2>
        <nav className="flex flex-wrap gap-1 border-b border-line px-3" aria-label="種類で絞り込む">
          {tabs.map((t) => {
            const current = category === t.key;
            return (
              <Link
                key={t.key ?? "all"}
                href={hrefOf(t.key)}
                aria-current={current ? "page" : undefined}
                className={`-mb-px inline-flex min-h-11 items-center gap-1.5 border-b-[3px] px-3.5 font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                  current ? "border-primary text-primary" : "border-transparent text-ink-muted hover:text-ink"
                }`}
              >
                {t.label}
                <span className="text-xs font-normal">{formatQuantity(t.count)}</span>
              </Link>
            );
          })}
        </nav>
        <div className="flex flex-col gap-3 p-5">
          <form method="get" className="flex flex-wrap items-center gap-3">
            {category && <input type="hidden" name="category" value={category} />}
            <AutoSubmitCheckbox name="all" label="使わないものも出す" defaultChecked={includeInactive} />
          </form>

          {templates.length === 0 ? (
            <EmptyState
              message={all.length > 0 ? "この種類のひな形はありません。" : "返信のひな形はまだありません。"}
              action={createButton}
            />
          ) : (
            <div className={TABLE_SCROLL_BOX}>
              <table className="w-full text-sm">
                <thead className="text-left">
                  <tr>
                    <th className={TABLE_HEAD_CELL}>種類</th>
                    <th className={TABLE_HEAD_CELL}>用途</th>
                    <th className={TABLE_HEAD_CELL}>名前</th>
                    <th className={`${TABLE_HEAD_CELL} text-center`}>使う</th>
                    <th className={TABLE_HEAD_CELL}>更新</th>
                  </tr>
                </thead>
                <tbody>
                  {templates.map((t) => (
                    <tr key={t.id} className={TABLE_BODY_ROW}>
                      <td className="px-3 py-2 whitespace-nowrap">
                        <TemplateCategoryPill category={t.category} />
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">{purposeLabel(t.category, t.purpose)}</td>
                      <td className="px-3 py-2">
                        <Link href={`/admin/inquiries/templates/${t.id}`} className="font-bold text-primary hover:underline">
                          {t.name}
                        </Link>
                      </td>
                      <td className="px-3 py-2 text-center">
                        {t.isActive ? (
                          "○"
                        ) : (
                          <span className="rounded bg-[#EEEDEA] px-1.5 py-0.5 text-xs font-bold text-ink-muted">使わない</span>
                        )}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap tabular-nums text-ink-muted">
                        {formatDateShort(t.updatedAt)} {t.updatedByName ?? ""}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
