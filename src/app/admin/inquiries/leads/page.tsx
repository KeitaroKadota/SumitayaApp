import Link from "next/link";
import { requireAccess } from "@/utils/auth";
import { formatDate, formatDateShort, formatQuantity } from "@/utils/format";
import { todayJST } from "@/utils/jst";
import { LEAD_RANKS, LEAD_RANK_TONES, LEAD_RULES, LEAD_STATUSES, LEAD_STATUS_TONES, plusDays, type LeadStatus } from "@/utils/leadRules";
import { LEADS_URL, leadUrl, listLeads, parseLeadListFilter, quoteStatusLabel } from "@/utils/leads";
import { Alert } from "@/components/Alert";
import { Badge } from "@/components/Badge";
import { EmptyState } from "@/components/EmptyState";
import { Field } from "@/components/Field";
import { Pagination } from "@/components/Pagination";
import { Select } from "@/components/Select";
import { SubmitButton } from "@/components/SubmitButton";
import { TextInput } from "@/components/TextInput";
import { resyncLeadsAction } from "./actions";

const countParam = (v: string | string[] | undefined): number | null => (typeof v === "string" && /^\d+$/.test(v) ? Number(v) : null);

// G01 見込み顧客の一覧(D-05 02 G01、03 EV-03・EV-06)
export default async function LeadsPage({ searchParams }: PageProps<"/admin/inquiries/leads">) {
  await requireAccess("inquiries", LEADS_URL);
  const params = await searchParams;
  const filter = parseLeadListFilter(params);
  const today = todayJST();
  let data: Awaited<ReturnType<typeof listLeads>> | null = null;
  try {
    data = await listLeads(filter);
  } catch (e) {
    console.error("見込み顧客の一覧を読めませんでした:", e instanceof Error ? e.message : e);
  }
  const synced = params.synced;
  const created = countParam(params.created);
  const linked = countParam(params.linked);
  const hrefOf = (page: number) =>
    `${LEADS_URL}?${new URLSearchParams({ status: filter.status, rank: filter.rank, q: filter.q, page: String(page) })}`;
  // 1年より先の日は年も出す(00_画面共通ルール 6.2)
  const followText = (d: string) => (d > plusDays(today, 365) ? formatDate(d) : formatDateShort(d));

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold">見込み顧客</h1>
        <form action={resyncLeadsAction}>
          <SubmitButton variant="secondary" pendingText="取り込み中…">
            特注の案件から取り込み直す
          </SubmitButton>
        </form>
      </div>
      <p className="text-sm text-ink-muted">
        特注の案件から団体ごとに自動で載り、枚数・希望納期・地域・案件の状態から見込み度（A・B・C）を付けます。次のフォロー日の朝に、担当者へタスクが届きます。
      </p>
      {synced === "failed" ? (
        <Alert tone="error">取り込み直せませんでした。時間をおいてもう一度お試しください。</Alert>
      ) : synced === "1" && created !== null && linked !== null ? (
        <Alert tone="success">
          取り込み直しました（新しい見込み顧客 {formatQuantity(created)}件、つないだ案件 {formatQuantity(linked)}件）。
        </Alert>
      ) : null}

      <form method="get" className="flex flex-wrap items-end gap-3 rounded-lg border border-line bg-surface p-4">
        <Field id="status" label="状態">
          <Select id="status" name="status" defaultValue={filter.status} className="w-60">
            <option value="following">追いかける・来年まで休む</option>
            {(Object.keys(LEAD_STATUSES) as LeadStatus[]).map((s) => (
              <option key={s} value={s}>
                {LEAD_STATUSES[s]}
              </option>
            ))}
            <option value="all">すべて</option>
          </Select>
        </Field>
        <Field id="rank" label="見込み度">
          <Select id="rank" name="rank" defaultValue={filter.rank} className="w-32">
            <option value="">すべて</option>
            {LEAD_RANKS.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </Select>
        </Field>
        <Field id="q" label="団体名">
          <TextInput id="q" name="q" defaultValue={filter.q} maxLength={100} className="w-56" />
        </Field>
        <SubmitButton variant="secondary" pendingText="表示中…">
          表示
        </SubmitButton>
      </form>

      {!data ? (
        <Alert tone="error">データを読み込めませんでした。時間をおいてもう一度お試しください。</Alert>
      ) : data.rows.length === 0 ? (
        <EmptyState message="この条件の見込み顧客はありません。" />
      ) : (
        <>
          <div className="overflow-x-auto rounded-lg border border-line bg-surface">
            <table className="w-full text-sm">
              <thead className="border-b border-line bg-canvas text-left">
                <tr>
                  <th className="px-3 py-2">団体名</th>
                  <th className="px-3 py-2">地域</th>
                  <th className="px-3 py-2">見込み度</th>
                  <th className="px-3 py-2 text-right">案件</th>
                  <th className="px-3 py-2">最新の案件の状態</th>
                  <th className="px-3 py-2">次のフォロー</th>
                  <th className="px-3 py-2">状態</th>
                  <th className="px-3 py-2">担当</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((r) => (
                  <tr key={r.id} className="border-b border-line last:border-b-0">
                    <td className="px-3 py-2">
                      <Link href={leadUrl(r.id)} className="font-bold text-primary hover:underline">
                        {r.organizationName}
                      </Link>
                    </td>
                    <td className="px-3 py-2">{r.area ?? "−"}</td>
                    <td className="px-3 py-2 whitespace-nowrap">
                      <Badge tone={LEAD_RANK_TONES[r.rank]}>{r.rank}</Badge>{" "}
                      <span className="tabular-nums text-ink-muted">{r.score}点</span>
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatQuantity(r.quoteCount)}</td>
                    <td className="px-3 py-2">{quoteStatusLabel(r.latestQuoteStatus)}</td>
                    <td className="px-3 py-2 whitespace-nowrap tabular-nums">
                      {r.nextFollowOn ? (
                        <>
                          {followText(r.nextFollowOn)}
                          {r.nextFollowOn <= today && r.status !== "closed" && (
                            <>
                              {" "}
                              {r.nextFollowOn < today ? <Badge tone="danger">期限切れ</Badge> : <Badge tone="warning">今日</Badge>}
                            </>
                          )}
                        </>
                      ) : (
                        "−"
                      )}
                    </td>
                    <td className="px-3 py-2">
                      <Badge tone={LEAD_STATUS_TONES[r.status]}>{LEAD_STATUSES[r.status]}</Badge>
                    </td>
                    <td className="px-3 py-2">{r.assigneeName ?? "−"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination total={data.total} page={filter.page} pageSize={LEAD_RULES.pageSize} hrefOf={hrefOf} />
        </>
      )}
    </div>
  );
}
