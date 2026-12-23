// 返信のひな形の種類の札(一覧。2026-12-23 G02 の見直し)。色は問い合わせの種類の札にそろえ、文字と一緒に出す
import { TEMPLATE_CATEGORIES, type TemplateCategory } from "@/utils/replyTemplateRules";

const PILL: Record<TemplateCategory, string> = {
  stock: "bg-primary-soft text-primary",
  faq: "bg-success-soft text-success",
  return: "bg-[#F1EAF7] text-[#6B3FA0]",
  custom: "bg-[#FBEAE5] text-[#A8361F]",
  common: "bg-[#EEEDEA] text-ink-muted",
};

export function TemplateCategoryPill({ category }: { category: TemplateCategory }) {
  return <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${PILL[category]}`}>{TEMPLATE_CATEGORIES[category]}</span>;
}
