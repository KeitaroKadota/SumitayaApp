import Link from "next/link";
import { requireAccess } from "@/utils/auth";
import { formatDateShort, formatDuration, formatQuantity, formatTime } from "@/utils/format";
import { getAiUsage } from "@/utils/gemini";
import { getCalendar } from "@/utils/holidays";
import {
  INQUIRY_CATEGORIES,
  INQUIRY_CATEGORY_SHORT,
  INQUIRY_CHANNELS,
  INQUIRY_STATUSES,
  REPLY_TARGET_MINUTES,
  isInquiryCategory,
  isInquiryChannel,
  isInquiryStatus,
  type InquiryCategory,
} from "@/utils/inquiryRules";
import { UUID_PATTERN } from "@/utils/inquiries";
import { listActiveEmployees } from "@/utils/masters";
import { AiUsageNotice } from "@/components/AiUsageNotice";
import { AutoSubmitSelect } from "@/components/AutoSubmitSelect";
import { Badge } from "@/components/Badge";
import { buttonClassName } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { Field } from "@/components/Field";
import { LinkButton } from "@/components/LinkButton";
import { Pagination } from "@/components/Pagination";
import { TextInput } from "@/components/TextInput";
import { TABLE_BODY_ROW, TABLE_HEAD_CELL, TABLE_SCROLL_BOX } from "@/components/tableStyle";
import {
  PAGE_SIZE,
  countInquiriesByStatus,
  getInquiryOverview,
  listInquiries,
  type InquiryFilter,
} from "./inquiryData";
import { STATUS_TONES } from "./statusTone";
import { RakurakuSyncButton, RakurakuSyncResult } from "./RakurakuSyncPanel";

// 0.3 追記: 「今すぐ取り込む」(EV-17)で楽楽自動応対の API を呼ぶ時間(30秒)と、応答の後の AI の見分けに足りる長さ
export const maxDuration = 120;

const str = (v: string | string[] | undefined): string => (typeof v === "string" ? v.trim() : "");

// 状態のタブ(2026-12-23 G01 の見直し 案1)。返信済み・完了・対応不要は「済み」にまとめる
type TabKey = "new" | "in_progress" | "waiting" | "done" | "all";
const TABS: { key: TabKey; label: string }[] = [
  { key: "new", label: "未対応" },
  { key: "in_progress", label: "対応中" },
  { key: "waiting", label: "お客様の返事待ち" },
  { key: "done", label: "返信済み・完了" },
  { key: "all", label: "すべて" },
];

// 種類の札の色(文字と一緒に出す。色だけにしない)
const CATEGORY_PILL: Record<InquiryCategory, string> = {
  stock: "bg-primary-soft text-primary",
  return: "bg-[#F1EAF7] text-[#6B3FA0]",
  faq: "bg-success-soft text-success",
  custom: "bg-[#FBEAE5] text-[#A8361F]",
  other: "bg-[#EEEDEA] text-ink-muted",
};

// G01 問い合わせの一覧(D-01 EV-01)。初めは未対応を、待たせている順(受信の古い順)に50件ずつ
export default async function InquiriesPage({ searchParams }: PageProps<"/admin/inquiries">) {
  await requireAccess("inquiries", "/admin/inquiries");
  const params = await searchParams;

  // 手順1: 絞り込みの条件(状態はタブ。前の ?status=open も受ける)
  const statusParam = str(params.status);
  const categoryParam = str(params.category);
  const channelParam = str(params.channel);
  const assignedParam = str(params.assigned);
  const filter: InquiryFilter = {
    status:
      statusParam === "all" || statusParam === "done" || statusParam === "open" || isInquiryStatus(statusParam)
        ? statusParam
        : "new",
    category: categoryParam === "none" || isInquiryCategory(categoryParam) ? categoryParam : "",
    channel: isInquiryChannel(channelParam) ? channelParam : "",
    assignedTo: UUID_PATTERN.test(assignedParam) ? assignedParam : "",
    q: str(params.q).slice(0, 100),
  };
  const page = Math.max(1, Math.floor(Number(str(params.page)) || 1));
  const noFilter: InquiryFilter = { status: "all", category: "", channel: "", assignedTo: "", q: "" };

  // 手順2〜4
  const [{ total, items }, tabCounts, allCounts, overview, staff, usage] = await Promise.all([
    listInquiries(filter, page),
    countInquiriesByStatus(filter),
    countInquiriesByStatus(noFilter),
    getInquiryOverview(),
    listActiveEmployees({ featureKey: "inquiries" }),
    getAiUsage(),
  ]);
  const days = items.map((i) => i.receivedOn).sort();
  const calendar = days.length > 0 ? await getCalendar(days[0], days[days.length - 1]) : new Map();

  const tabCount = (k: TabKey): number =>
    k === "done"
      ? tabCounts.replied + tabCounts.closed + tabCounts.ignored
      : k === "all"
        ? Object.values(tabCounts).reduce((x, y) => x + y, 0)
        : tabCounts[k];
  const currentTab: TabKey | null = TABS.some((t) => t.key === filter.status) ? (filter.status as TabKey) : null;

  const hrefOf = (p: number, status: string = filter.status) => {
    const sp = new URLSearchParams();
    if (status !== "new") sp.set("status", status);
    if (filter.category) sp.set("category", filter.category);
    if (filter.channel) sp.set("channel", filter.channel);
    if (filter.assignedTo) sp.set("assigned", filter.assignedTo);
    if (filter.q) sp.set("q", filter.q);
    if (p > 1) sp.set("page", String(p));
    const qs = sp.toString();
    return `/admin/inquiries${qs ? `?${qs}` : ""}`;
  };
  const oldestFirst = filter.status === "new" || filter.status === "in_progress" || filter.status === "waiting" || filter.status === "open";

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col items-start gap-2.5">
        <div className="flex items-center gap-3">
          <span className="h-7 w-1.5 rounded-sm bg-accent" aria-hidden="true" />
          <h1 className="text-2xl font-bold">問い合わせ</h1>
        </div>
        <div className="flex w-full flex-wrap items-center gap-2">
          {/* G03 CSV取り込みは、楽楽自動応対のCSVの見本が届いてから作る(01 の 7.2) */}
          <LinkButton href="/admin/inquiries/new" variant="primary">
            ＋ 問い合わせを登録
          </LinkButton>
          <LinkButton href="/admin/inquiries/custom">特注</LinkButton>
          <LinkButton href="/admin/inquiries/returns">返品</LinkButton>
          <LinkButton href="/admin/inquiries/leads">見込み顧客</LinkButton>
          {/* 楽楽自動応対の API(右の端。止まっていれば赤。カーソル・押すと開く) */}
          <div className="ml-auto">
            <RakurakuSyncButton />
          </div>
        </div>
      </div>

      <RakurakuSyncResult rrSync={str(params.rr_sync)} />
      <AiUsageNotice usage={usage} />

      {/* タイル: 未対応・対応中・お客様の返事待ち・今日届いた(絞り込みに関係なく全体の数) */}
      <div className="flex flex-wrap gap-3">
        <Stat
          label="未対応"
          value={`${formatQuantity(allCounts.new)}件`}
          sub={overview.newOld > 0 ? `うち3日より前 ${formatQuantity(overview.newOld)}件` : "3日より前のものはありません"}
          warn={overview.newOld > 0}
        />
        <Stat label="対応中" value={`${formatQuantity(allCounts.in_progress)}件`} sub="返信を作っているところ" />
        <Stat label="お客様の返事待ち" value={`${formatQuantity(allCounts.waiting)}件`} sub="お客様からの返事を待っている" />
        <Stat
          label="今日届いた"
          value={`${formatQuantity(overview.todayTotal)}件`}
          sub={`楽楽 ${formatQuantity(overview.todayApi)}・登録 ${formatQuantity(overview.todayTotal - overview.todayApi)}`}
        />
      </div>

      {/* 主役のカード: 問い合わせの一覧 */}
      <section className="overflow-hidden rounded-lg border border-line bg-surface">
        <h2 className="flex flex-wrap items-center justify-between gap-2 bg-primary px-5 py-3 font-bold text-white">
          <span>問い合わせの一覧</span>
          <span className="text-xs font-normal opacity-90">{oldestFirst ? "古い順（待たせている順）" : "新しい順"}</span>
        </h2>
        <nav className="flex flex-wrap gap-1 border-b border-line px-3" aria-label="状態で絞り込む">
          {TABS.map((t) => {
            const current = currentTab === t.key;
            return (
              <Link
                key={t.key}
                href={hrefOf(1, t.key)}
                aria-current={current ? "page" : undefined}
                className={`-mb-px inline-flex min-h-11 items-center gap-1.5 border-b-[3px] px-3.5 font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                  current ? "border-primary text-primary" : "border-transparent text-ink-muted hover:text-ink"
                }`}
              >
                {t.label}
                <span className="text-xs font-normal">{formatQuantity(tabCount(t.key))}</span>
              </Link>
            );
          })}
        </nav>
        <div className="flex flex-col gap-3 p-5">
          <form method="get" className="flex flex-wrap items-end gap-3">
            {filter.status !== "new" && <input type="hidden" name="status" value={filter.status} />}
            <Field id="category" label="種類">
              <AutoSubmitSelect id="category" name="category" defaultValue={filter.category} className="w-44">
                <option value="">すべて</option>
                <option value="none">未分類</option>
                {Object.entries(INQUIRY_CATEGORIES).map(([v, label]) => (
                  <option key={v} value={v}>
                    {label}
                  </option>
                ))}
              </AutoSubmitSelect>
            </Field>
            <Field id="channel" label="経路">
              <AutoSubmitSelect id="channel" name="channel" defaultValue={filter.channel} className="w-36">
                <option value="">すべて</option>
                {Object.entries(INQUIRY_CHANNELS).map(([v, label]) => (
                  <option key={v} value={v}>
                    {label}
                  </option>
                ))}
              </AutoSubmitSelect>
            </Field>
            <Field id="assigned" label="担当">
              <AutoSubmitSelect id="assigned" name="assigned" defaultValue={filter.assignedTo} className="w-36">
                <option value="">すべて</option>
                {staff.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.lastName} {e.firstName}
                  </option>
                ))}
              </AutoSubmitSelect>
            </Field>
            <Field id="q" label="検索">
              <TextInput id="q" name="q" defaultValue={filter.q} placeholder="お客様名・メール・件名" className="w-64" />
            </Field>
            <button type="submit" className={buttonClassName("secondary")}>
              検索
            </button>
          </form>

          {items.length === 0 ? (
            <EmptyState
              message={
                filter.status === "new" && !filter.q && !filter.category && !filter.channel && !filter.assignedTo
                  ? "未対応の問い合わせはありません。"
                  : "条件に合う問い合わせはありません。"
              }
              action={
                <LinkButton href="/admin/inquiries/new" variant="primary">
                  ＋ 問い合わせを登録
                </LinkButton>
              }
            />
          ) : (
            <>
              {/* 10行分の高さで中をスクロール。見出しの行は上に固定 */}
              <div className={TABLE_SCROLL_BOX}>
                <table className="w-full text-sm">
                  <thead className="text-left">
                    <tr>
                      <th className={TABLE_HEAD_CELL}>受信</th>
                      <th className={`${TABLE_HEAD_CELL} text-right`}>経過</th>
                      <th className={TABLE_HEAD_CELL}>種類</th>
                      <th className={TABLE_HEAD_CELL}>経路</th>
                      <th className={TABLE_HEAD_CELL}>お客様</th>
                      <th className={TABLE_HEAD_CELL}>要約</th>
                      <th className={TABLE_HEAD_CELL}>状態</th>
                      <th className={TABLE_HEAD_CELL}>担当</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((i) => {
                      const day = calendar.get(i.receivedOn);
                      // 休業日は「休」、祝日で営業する日は「祝」(色だけにしない)
                      const mark = day?.isClosed ? "休" : day?.kind === "national" ? "祝" : "";
                      const late = i.elapsedMinutes !== null && i.elapsedMinutes > REPLY_TARGET_MINUTES;
                      return (
                        <tr key={i.id} className={TABLE_BODY_ROW}>
                          <td className="px-3 py-2 whitespace-nowrap tabular-nums">
                            <span className="font-bold text-primary">{formatDateShort(i.receivedOn)}</span>
                            {mark && <span className="ml-1 text-ink-muted">{mark}</span>} {formatTime(i.receivedAt)}
                          </td>
                          <td className={`px-3 py-2 text-right whitespace-nowrap tabular-nums ${late ? "font-bold text-danger" : ""}`}>
                            {i.elapsedMinutes === null ? (
                              "−"
                            ) : (
                              <>
                                {late && <span>● 1時間超 </span>}
                                {formatDuration(i.elapsedMinutes, "table")}
                              </>
                            )}
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap">
                            {i.category ? (
                              <span className="inline-flex items-center gap-1">
                                <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${CATEGORY_PILL[i.category]}`}>
                                  {INQUIRY_CATEGORY_SHORT[i.category]}
                                </span>
                                {i.categorySource === "ai" && <Badge tone="ai">AI</Badge>}
                              </span>
                            ) : (
                              <span className="rounded-full border border-dashed border-line-strong px-2 py-0.5 text-xs text-ink-muted">
                                未分類
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap">{INQUIRY_CHANNELS[i.channel]}</td>
                          <td className="px-3 py-2">{i.customerName ? `${i.customerName} 様` : (i.customerEmail ?? "−")}</td>
                          <td className="px-3 py-2">
                            <Link href={`/admin/inquiries/${i.id}`} className="font-bold text-primary hover:underline">
                              {i.summary ?? i.subject ?? "（件名なし）"}
                            </Link>
                            {i.childCount > 0 && <span className="ml-1 text-ink-muted">続き{i.childCount}件</span>}
                            {i.hasUnsentDraft && (
                              <span className="ml-1">
                                <Badge tone="warning">未送信の案あり</Badge>
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap">
                            <Badge tone={STATUS_TONES[i.status]}>{INQUIRY_STATUSES[i.status]}</Badge>
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap">{i.assigneeName ?? "−"}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <Pagination total={total} page={page} pageSize={PAGE_SIZE} hrefOf={hrefOf} />
            </>
          )}
        </div>
      </section>
    </div>
  );
}

function Stat({ label, value, sub, warn = false }: { label: string; value: string; sub: string; warn?: boolean }) {
  return (
    <div className={`flex min-w-[200px] flex-1 flex-col gap-0.5 rounded-lg border px-4 py-3 ${warn ? "border-warning-line bg-warning-soft" : "border-line bg-surface"}`}>
      <span className={`text-xs ${warn ? "font-bold text-warning" : "text-ink-muted"}`}>{label}</span>
      <span className={`text-[22px] font-bold tabular-nums ${warn ? "text-warning" : ""}`}>{value}</span>
      <span className="text-xs text-ink-muted">{sub}</span>
    </div>
  );
}
