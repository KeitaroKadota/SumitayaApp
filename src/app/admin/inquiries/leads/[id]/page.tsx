import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAccess } from "@/utils/auth";
import { formatDate, formatDateShort, formatQuantity } from "@/utils/format";
import { todayJST } from "@/utils/jst";
import { LEAD_RANK_TONES, LEAD_RULES, LEAD_STATUSES, LEAD_STATUS_TONES, type LeadRank } from "@/utils/leadRules";
import { LEADS_URL, getLead, leadUrl, quoteStatusLabel } from "@/utils/leads";
import { Alert } from "@/components/Alert";
import { Badge } from "@/components/Badge";
import { EmptyState } from "@/components/EmptyState";
import { LinkButton } from "@/components/LinkButton";
import { NumberedBand } from "@/components/NumberedBand";
import { TABLE_BODY_ROW, TABLE_HEAD_CELL, TABLE_SCROLL_BOX } from "@/components/tableStyle";
import { addFollowLogAction, saveLeadAction } from "../actions";
import { FollowLogForm } from "./FollowLogForm";
import { LeadForm } from "./LeadForm";

// 見込み度の大きな文字の色(札と同じ考え方。A は緑・B は黄・C は灰)
const RANK_TEXT: Record<LeadRank, string> = { A: "text-success", B: "text-warning", C: "text-ink-muted" };

// G02 見込み顧客の詳細(D-05 02 G02、03 EV-03〜EV-05)
export default async function LeadPage({ params, searchParams }: PageProps<"/admin/inquiries/leads/[id]">) {
  const { id } = await params;
  const sp = await searchParams;
  await requireAccess("inquiries", leadUrl(id));
  const data = await getLead(id);
  if (!data) notFound();
  const { lead, quotes, logs, hasOpenTask } = data;
  const today = todayJST();

  return (
    <div className="flex flex-col gap-4">
      {/* 2026-12-23 G02 の見直し(案1): 左に ① 団体の情報、右に ② フォローの記録と見込み度の内訳、下に案件 */}
      <div className="flex flex-col items-start gap-2.5">
        <div className="flex flex-wrap items-center gap-3">
          <span className="h-7 w-1.5 rounded-sm bg-accent" aria-hidden="true" />
          <h1 className="text-2xl font-bold break-words">{lead.organizationName}</h1>
          <Badge tone={LEAD_RANK_TONES[lead.rank]}>
            見込み度 {lead.rank}（{lead.score}点）
          </Badge>
          <Badge tone={LEAD_STATUS_TONES[lead.status]}>{LEAD_STATUSES[lead.status]}</Badge>
        </div>
        <div className="flex w-full flex-wrap items-center gap-2">
          <LinkButton href={LEADS_URL}>見込み顧客の一覧へ</LinkButton>
        </div>
      </div>

      {sp.saved === "1" && <Alert tone="success">保存しました。</Alert>}
      {sp.followed === "1" && <Alert tone="success">フォローの記録を足しました。フォローのタスクは完了にしました。</Alert>}
      {hasOpenTask && (
        <Alert tone="warning">未完了のフォローのタスクがあります。連絡したら「フォローの記録を足す」を押してください（タスクは自動で完了になります）。</Alert>
      )}

      <div className="flex flex-wrap items-start gap-4">
        <div className="flex min-w-0 flex-[999_1_560px] flex-col gap-4">
          <NumberedBand n={1} title="団体の情報">
            <LeadForm
              action={saveLeadAction.bind(null, lead.id)}
              initial={{
                organization_name: lead.organizationName,
                contact_name: lead.contactName ?? "",
                email: lead.email ?? "",
                phone: lead.phone ?? "",
                area: lead.area ?? "",
                status: lead.status,
                next_follow_on: lead.nextFollowOn ?? "",
                memo: lead.memo ?? "",
              }}
            />
          </NumberedBand>
        </div>

        <aside className="flex min-w-0 flex-[1_1_320px] flex-col gap-4 lg:max-w-[400px]">
          <NumberedBand n={2} title="フォローの記録" right={`${formatQuantity(logs.length)}件`}>
            <FollowLogForm action={addFollowLogAction.bind(null, lead.id)} today={today} />
            {logs.length === 0 ? (
              <p className="border-t border-line pt-3 text-sm text-ink-muted">まだ記録はありません。</p>
            ) : (
              <ul className="flex max-h-[320px] flex-col overflow-auto border-t border-line text-sm">
                {logs.map((g) => (
                  <li key={g.id} className="flex gap-2.5 border-b border-line py-2 last:border-b-0">
                    <span className="font-bold whitespace-nowrap tabular-nums">{formatDateShort(g.followedOn)}</span>
                    <span className="min-w-0">
                      <span className="whitespace-pre-wrap break-words">{g.note}</span>
                      <span className="text-ink-muted">
                        {g.nextFollowOn && <span className="tabular-nums">　→ 次 {formatDateShort(g.nextFollowOn)}</span>}（{g.createdByName ?? "−"}）
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </NumberedBand>

          <section className="overflow-hidden rounded-lg border border-line bg-surface">
            <h2 className="bg-primary px-4 py-2.5 font-bold text-white">見込み度の内訳</h2>
            <div className="flex flex-col gap-2 p-4 text-sm">
              <div className="flex items-baseline gap-2.5">
                <span className={`text-3xl font-bold ${RANK_TEXT[lead.rank]}`}>{lead.rank}</span>
                <b className="tabular-nums">{lead.score}点</b>
                <span className="text-xs text-ink-muted">
                  （{LEAD_RULES.rankA}点以上が A、{LEAD_RULES.rankB}〜{LEAD_RULES.rankA - 1}点が B、{LEAD_RULES.rankB - 1}点以下が C）
                </span>
              </div>
              {lead.scoreDetail.length === 0 ? (
                <p className="border-t border-line pt-2 text-ink-muted">点の付く項目はありません（0点）。</p>
              ) : (
                <ul className="flex flex-col">
                  {lead.scoreDetail.map((d) => (
                    <li key={d.label} className="flex justify-between gap-2 border-t border-line py-1.5">
                      <span>{d.label}</span>
                      <b className={`tabular-nums ${d.points > 0 ? "text-success" : "text-danger"}`}>{d.points > 0 ? `+${d.points}` : d.points}</b>
                    </li>
                  ))}
                </ul>
              )}
              <p className="text-xs text-ink-muted">毎朝と、案件・この画面を保存したときに計算し直します。</p>
            </div>
          </section>
        </aside>
      </div>

      <section className="overflow-hidden rounded-lg border border-line bg-surface">
        <h2 className="flex items-center justify-between gap-2 bg-primary px-4 py-2.5 font-bold text-white">
          <span>つながっている特注の案件</span>
          <span className="text-xs font-normal opacity-90">{formatQuantity(quotes.length)}件</span>
        </h2>
        <div className="p-4">
          {quotes.length === 0 ? (
            <EmptyState message="つながっている特注の案件はありません。" />
          ) : (
            <div className={TABLE_SCROLL_BOX}>
              <table className="w-full text-sm">
                <thead className="text-left">
                  <tr>
                    <th className={TABLE_HEAD_CELL}>案件番号</th>
                    <th className={TABLE_HEAD_CELL}>品目</th>
                    <th className={`${TABLE_HEAD_CELL} text-right`}>枚数</th>
                    <th className={TABLE_HEAD_CELL}>希望納期</th>
                    <th className={TABLE_HEAD_CELL}>状態</th>
                    <th className={TABLE_HEAD_CELL}>担当</th>
                    <th className={TABLE_HEAD_CELL}>作成日</th>
                  </tr>
                </thead>
                <tbody>
                  {quotes.map((q) => (
                    <tr key={q.id} className={TABLE_BODY_ROW}>
                      <td className="px-3 py-2 whitespace-nowrap tabular-nums">
                        <Link href={`/admin/inquiries/custom/${q.id}`} className="font-bold text-primary hover:underline">
                          {q.quoteNumber}
                        </Link>
                      </td>
                      <td className="px-3 py-2">{q.itemType ?? "−"}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{q.quantity ? formatQuantity(q.quantity, "枚") : "−"}</td>
                      <td className="px-3 py-2 whitespace-nowrap tabular-nums">{q.desiredDate ? formatDate(q.desiredDate) : "−"}</td>
                      <td className="px-3 py-2 whitespace-nowrap">{quoteStatusLabel(q.status)}</td>
                      <td className="px-3 py-2 whitespace-nowrap">{q.assigneeName ?? "−"}</td>
                      <td className="px-3 py-2 whitespace-nowrap tabular-nums">{formatDate(q.createdAt)}</td>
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
