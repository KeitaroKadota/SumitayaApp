import { requireAccess } from "@/utils/auth";
import { formatDateShort, formatTime } from "@/utils/format";
import {
  LOGIN_HISTORY_RULES,
  LOGIN_RESULTS,
  isLoginSuccess,
  listLoginHistory,
  summarizeUserAgent,
} from "@/utils/loginHistory";
import { Badge } from "@/components/Badge";
import { EmptyState } from "@/components/EmptyState";
import { LinkButton } from "@/components/LinkButton";

// G08 ログインの記録(CMN-01 03 の EV-13。2026-12-22 追加)
export default async function LoginHistoryPage({ searchParams }: PageProps<"/admin/login-history">) {
  const params = await searchParams;
  const failedOnly = params.failed === "1";
  // 手順1
  await requireAccess("accounts", failedOnly ? "/admin/login-history?failed=1" : "/admin/login-history");
  // 手順2
  const rows = await listLoginHistory(failedOnly);

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-bold">ログインの記録</h1>
      <p className="text-sm text-ink-muted">
        ログインを試した記録です（新しい順に直近{LOGIN_HISTORY_RULES.listLimit}件・1年分まで）。知らない時刻・場所・端末からのログインや、失敗が続いていないかを確かめてください。パスワードは記録していません。
      </p>
      <nav className="flex flex-wrap gap-2" aria-label="表示する記録">
        <LinkButton href="/admin/login-history" variant={failedOnly ? "secondary" : "primary"}>
          すべて
        </LinkButton>
        <LinkButton href="/admin/login-history?failed=1" variant={failedOnly ? "primary" : "secondary"}>
          失敗だけ
        </LinkButton>
      </nav>

      {rows.length === 0 ? (
        <EmptyState message={failedOnly ? "失敗の記録はありません。" : "まだ記録がありません。"} />
      ) : (
        <div className="overflow-x-auto rounded-lg border border-line bg-surface">
          <table className="w-full text-sm">
            <thead className="border-b border-line bg-canvas text-left">
              <tr>
                <th className="px-3 py-2">日時</th>
                <th className="px-3 py-2">ログインID</th>
                <th className="px-3 py-2">従業員</th>
                <th className="px-3 py-2">結果</th>
                <th className="px-3 py-2">IPアドレス</th>
                <th className="px-3 py-2">端末</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-b border-line last:border-b-0">
                  <td className="px-3 py-2 whitespace-nowrap tabular-nums">
                    {formatDateShort(r.createdAt)} {formatTime(r.createdAt)}
                  </td>
                  <td className="px-3 py-2 break-all">{r.loginId}</td>
                  <td className="px-3 py-2">{r.employeeName ?? "−"}</td>
                  <td className="px-3 py-2">
                    <Badge tone={isLoginSuccess(r.result) ? "success" : "danger"}>{LOGIN_RESULTS[r.result]}</Badge>
                  </td>
                  <td className="px-3 py-2 tabular-nums break-all">{r.ip ?? "−"}</td>
                  <td className="px-3 py-2" title={r.userAgent ?? undefined}>
                    {summarizeUserAgent(r.userAgent)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
