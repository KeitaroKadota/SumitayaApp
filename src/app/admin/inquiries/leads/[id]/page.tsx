import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAccess } from "@/utils/auth";
import { formatDate, formatDateShort, formatQuantity } from "@/utils/format";
import { todayJST } from "@/utils/jst";
import { LEAD_RANK_TONES, LEAD_STATUSES, LEAD_STATUS_TONES } from "@/utils/leadRules";
import { LEADS_URL, getLead, leadUrl, quoteStatusLabel } from "@/utils/leads";
import { Alert } from "@/components/Alert";
import { Badge } from "@/components/Badge";
import { EmptyState } from "@/components/EmptyState";
import { BackLink } from "@/components/LinkButton";
import { addFollowLogAction, saveLeadAction } from "../actions";
import { FollowLogForm } from "./FollowLogForm";
import { LeadForm } from "./LeadForm";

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
      <div>
        <BackLink href={LEADS_URL} label="見込み顧客の一覧へ" />
      </div>
      <h1 className="flex flex-wrap items-center gap-3 text-2xl font-bold">
        {lead.organizationName}
        <Badge tone={LEAD_RANK_TONES[lead.rank]}>
          見込み度 {lead.rank}（{lead.score}点）
        </Badge>
        <Badge tone={LEAD_STATUS_TONES[lead.status]}>{LEAD_STATUSES[lead.status]}</Badge>
      </h1>

      {sp.saved === "1" && <Alert tone="success">保存しました。</Alert>}
      {sp.followed === "1" && <Alert tone="success">フォローの記録を足しました。フォローのタスクは完了にしました。</Alert>}
      {hasOpenTask && (
        <Alert tone="warning">未完了のフォローのタスクがあります。連絡したら「フォローの記録を足す」を押してください（タスクは自動で完了になります）。</Alert>
      )}

      <section className="flex flex-col gap-2 rounded-lg border border-line bg-surface p-5">
        <h2 className="text-lg font-bold">見込み度の内訳</h2>
        {lead.scoreDetail.length === 0 ? (
          <p className="text-sm text-ink-muted">点の付く項目はありません（0点）。</p>
        ) : (
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
            {lead.scoreDetail.map((d) => (
              <li key={d.label} className="tabular-nums">
                {d.label} {d.points > 0 ? `+${d.points}` : d.points}
              </li>
            ))}
          </ul>
        )}
        <p className="text-xs text-ink-muted">5点以上が A、3〜4点が B、2点以下が C です。毎朝と、案件・この画面を保存したときに計算し直します。</p>
      </section>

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

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-bold">案件</h2>
        {quotes.length === 0 ? (
          <EmptyState message="つながっている特注の案件はありません。" />
        ) : (
          <div className="overflow-x-auto rounded-lg border border-line bg-surface">
            <table className="w-full text-sm">
              <thead className="border-b border-line bg-canvas text-left">
                <tr>
                  <th className="px-3 py-2">案件番号</th>
                  <th className="px-3 py-2">品目</th>
                  <th className="px-3 py-2 text-right">枚数</th>
                  <th className="px-3 py-2">希望納期</th>
                  <th className="px-3 py-2">状態</th>
                  <th className="px-3 py-2">担当</th>
                  <th className="px-3 py-2">作成日</th>
                </tr>
              </thead>
              <tbody>
                {quotes.map((q) => (
                  <tr key={q.id} className="border-b border-line last:border-b-0">
                    <td className="px-3 py-2 tabular-nums">
                      <Link href={`/admin/inquiries/custom/${q.id}`} className="font-bold text-primary hover:underline">
                        {q.quoteNumber}
                      </Link>
                    </td>
                    <td className="px-3 py-2">{q.itemType ?? "−"}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{q.quantity ? formatQuantity(q.quantity, "枚") : "−"}</td>
                    <td className="px-3 py-2 tabular-nums">{q.desiredDate ? formatDate(q.desiredDate) : "−"}</td>
                    <td className="px-3 py-2">{quoteStatusLabel(q.status)}</td>
                    <td className="px-3 py-2">{q.assigneeName ?? "−"}</td>
                    <td className="px-3 py-2 tabular-nums">{formatDate(q.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="flex flex-col gap-3 rounded-lg border border-line bg-surface p-5">
        <h2 className="text-lg font-bold">フォローの記録</h2>
        <FollowLogForm action={addFollowLogAction.bind(null, lead.id)} today={today} />
        {logs.length === 0 ? (
          <p className="text-sm text-ink-muted">まだ記録はありません。</p>
        ) : (
          <ul className="flex flex-col divide-y divide-line text-sm">
            {logs.map((g) => (
              <li key={g.id} className="py-2">
                <span className="tabular-nums font-bold">{formatDateShort(g.followedOn)}</span>{" "}
                <span className="whitespace-pre-wrap break-words">{g.note}</span>
                {g.nextFollowOn && <span className="tabular-nums"> → 次 {formatDateShort(g.nextFollowOn)}</span>}
                <span className="text-ink-muted">（{g.createdByName ?? "−"}）</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
