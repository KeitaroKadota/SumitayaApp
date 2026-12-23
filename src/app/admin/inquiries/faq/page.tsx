import Link from "next/link";
import { requireAccess } from "@/utils/auth";
import { listFaqEntries } from "@/utils/faq";
import { FAQ_SOURCES, FAQ_TOPICS, isFaqTopic, type FaqTopic } from "@/utils/faqRules";
import { formatDateShort, formatQuantity } from "@/utils/format";
import { Alert } from "@/components/Alert";
import { AutoSubmitCheckbox } from "@/components/AutoSubmitCheckbox";
import { buttonClassName } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { LinkButton } from "@/components/LinkButton";
import { PageHeading } from "@/components/PageHeading";
import { TextInput } from "@/components/TextInput";
import { TABLE_BODY_ROW, TABLE_HEAD_CELL, TABLE_SCROLL_BOX } from "@/components/tableStyle";
import { FaqTopicPill } from "./FaqTopicPill";

const str = (v: string | string[] | undefined): string => (typeof v === "string" ? v : "");

// D-03 G02 よくある質問の一覧(03 EV-05)。数十〜数百件の想定なので全件を読み、話題のタブの件数も画面で数える
// 2026-12-23 G02 の見直し(案1): 話題のタブ(件数付き)・検索・表。返信のひな形と同じ形
export default async function FaqListPage({ searchParams }: PageProps<"/admin/inquiries/faq">) {
  await requireAccess("inquiry_settings", "/admin/inquiries/faq");
  const params = await searchParams;
  const topicRaw = str(params.topic);
  const topic = isFaqTopic(topicRaw) ? topicRaw : null;
  const q = str(params.q).trim().slice(0, 100);
  const includeInactive = params.all === "1";
  const all = await listFaqEntries({ topic: null, q, includeInactive });
  const entries = topic ? all.filter((f) => f.topic === topic) : all;

  // 保存・取り込みの後の文(EV-06 手順4・EV-07 手順3)
  const imported = str(params.imported).match(/^(\d+),(\d+)$/);
  const done =
    params.saved === "1"
      ? "保存しました。"
      : imported
        ? `${formatQuantity(Number(imported[1]) + Number(imported[2]))}件を登録しました（新規 ${formatQuantity(Number(imported[1]))}件・更新 ${formatQuantity(Number(imported[2]))}件）。`
        : null;

  const hrefOf = (t: FaqTopic | null) => {
    const sp = new URLSearchParams();
    if (t) sp.set("topic", t);
    if (q) sp.set("q", q);
    if (includeInactive) sp.set("all", "1");
    const qs = sp.toString();
    return `/admin/inquiries/faq${qs ? `?${qs}` : ""}`;
  };
  const tabs: { key: FaqTopic | null; label: string; count: number }[] = [
    { key: null, label: "すべて", count: all.length },
    ...(Object.keys(FAQ_TOPICS) as FaqTopic[]).map((k) => ({ key: k, label: FAQ_TOPICS[k], count: all.filter((f) => f.topic === k).length })),
  ];

  const createButton = (
    <LinkButton href="/admin/inquiries/faq/new" variant="primary">
      ＋ 新しく作る
    </LinkButton>
  );
  const importButton = <LinkButton href="/admin/inquiries/faq/import">CSVで取り込む</LinkButton>;

  return (
    <div className="flex flex-col gap-4">
      <PageHeading title="よくある質問">
        {createButton}
        {importButton}
        <LinkButton href="/admin/inquiries">問い合わせへ</LinkButton>
      </PageHeading>
      {done && <Alert tone="success">{done}</Alert>}

      <section className="overflow-hidden rounded-lg border border-line bg-surface">
        <h2 className="flex flex-wrap items-center justify-between gap-2 bg-primary px-5 py-3 font-bold text-white">
          <span>よくある質問</span>
          <span className="text-xs font-normal opacity-90">話題 → 並び順</span>
        </h2>
        <nav className="flex flex-wrap gap-1 border-b border-line px-3" aria-label="話題で絞り込む">
          {tabs.map((t) => {
            const current = topic === t.key;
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
            {topic && <input type="hidden" name="topic" value={topic} />}
            <TextInput name="q" defaultValue={q} placeholder="質問・回答・ことばで探す" className="w-72" aria-label="検索" />
            <button type="submit" className={buttonClassName("secondary")}>
              検索
            </button>
            <AutoSubmitCheckbox name="all" label="使わないものも出す" defaultChecked={includeInactive} />
          </form>

          {entries.length === 0 ? (
            <EmptyState
              message={all.length > 0 || q ? "条件に合うよくある質問はありません。" : "よくある質問はまだありません。"}
              action={
                <div className="flex flex-wrap justify-center gap-2">
                  {createButton}
                  {importButton}
                </div>
              }
            />
          ) : (
            <div className={TABLE_SCROLL_BOX}>
              <table className="w-full text-sm">
                <thead className="text-left">
                  <tr>
                    <th className={TABLE_HEAD_CELL}>話題</th>
                    <th className={TABLE_HEAD_CELL}>質問</th>
                    <th className={TABLE_HEAD_CELL}>根拠</th>
                    <th className={TABLE_HEAD_CELL}>確かめた日</th>
                    <th className={`${TABLE_HEAD_CELL} text-center`}>使う</th>
                  </tr>
                </thead>
                <tbody>
                  {entries.map((f) => (
                    <tr key={f.id} className={TABLE_BODY_ROW}>
                      <td className="px-3 py-2 whitespace-nowrap">
                        <FaqTopicPill topic={f.topic} />
                      </td>
                      <td className="px-3 py-2">
                        <Link href={`/admin/inquiries/faq/${f.id}`} className="font-bold text-primary hover:underline">
                          {f.question}
                        </Link>
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">{FAQ_SOURCES[f.sourceName]}</td>
                      <td className="px-3 py-2 whitespace-nowrap tabular-nums text-ink-muted">{f.checkedOn ? formatDateShort(f.checkedOn) : ""}</td>
                      <td className="px-3 py-2 text-center">
                        {f.isActive ? "○" : <span className="rounded bg-[#EEEDEA] px-1.5 py-0.5 text-xs font-bold text-ink-muted">使わない</span>}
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
