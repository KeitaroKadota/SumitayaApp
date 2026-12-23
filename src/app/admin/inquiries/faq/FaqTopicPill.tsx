// よくある質問の話題の札(一覧。2026-12-23 G02 の見直し)。文字と一緒に出す(色だけにしない)
import { FAQ_TOPICS, type FaqTopic } from "@/utils/inquiryRules";

const PILL: Record<FaqTopic, string> = {
  size: "bg-primary-soft text-primary",
  shipping: "bg-success-soft text-success",
  delivery: "bg-warning-soft text-warning",
  payment: "bg-[#F1EAF7] text-[#6B3FA0]",
  care: "bg-[#FBEAE5] text-[#A8361F]",
  other: "bg-[#EEEDEA] text-ink-muted",
};

export function FaqTopicPill({ topic }: { topic: FaqTopic }) {
  return <span className={`rounded-full px-2 py-0.5 text-xs font-bold whitespace-nowrap ${PILL[topic]}`}>{FAQ_TOPICS[topic]}</span>;
}
