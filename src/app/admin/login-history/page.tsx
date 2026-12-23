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
import { BandCard, CountTabs, StatRow, StatTile } from "@/components/MasterParts";
import { PageHeading } from "@/components/PageHeading";
import { TABLE_BODY_ROW, TABLE_HEAD_CELL, TABLE_SCROLL_BOX } from "@/components/tableStyle";

// G08 ログインの記録(CMN-01 03 の EV-13。2026-12-22 追加)
export default async function LoginHistoryPage({ searchParams }: PageProps<"/admin/login-history">) {
  const params = await searchParams;
  const failedOnly = params.failed === "1";
  // 手順1
  await requireAccess("accounts", failedOnly ? "/admin/login-history?failed=1" : "/admin/login-history");
  // 手順2
  const rows = await listLoginHistory(failedOnly);
  // タイルとタブの数(2026-12-23 マスタの見直し)。直近の記録(すべて)から数える
  const all = failedOnly ? await listLoginHistory(false) : rows;
  const failures = all.filter((r) => !isLoginSuccess(r.result));
  const lastFailure = failures[0] ?? null;

  return (
    <div className="flex flex-col gap-4">
      {/* 2026-12-23 マスタの見直し: タイル・件数付きのタブ・共通の表 */}
      <PageHeading title="ログインの記録">
        <span className="text-xs text-ink-muted">
          新しい順に直近{LOGIN_HISTORY_RULES.listLimit}件・1年分まで。知らない時刻・場所・端末からのログインや、失敗が続いていないかを確かめてください。パスワードは記録していません。
        </span>
      </PageHeading>

      <StatRow>
        <StatTile label="成功" value={`${all.length - failures.length}件`} sub="直近の記録のうち" />
        <StatTile label="失敗" value={`${failures.length}件`} sub="IDやパスワードの間違い・ロック中など" tone={failures.length > 0 ? "warn" : undefined} />
        <StatTile
          label="最後の失敗"
          value={lastFailure ? `${formatDateShort(lastFailure.createdAt)} ${formatTime(lastFailure.createdAt)}` : "−"}
          sub={lastFailure ? `ID ${lastFailure.loginId}` : "失敗はありません"}
        />
      </StatRow>

      <BandCard
        title="記録"
        right="新しい順"
        tabs={
          <CountTabs
            label="表示する記録"
            current={failedOnly ? "failed" : "all"}
            tabs={[
              { key: "all", label: "すべて", href: "/admin/login-history", count: all.length },
              { key: "failed", label: "失敗だけ", href: "/admin/login-history?failed=1", count: failedOnly ? rows.length : failures.length },
            ]}
          />
        }
      >
        {rows.length === 0 ? (
          <EmptyState message={failedOnly ? "失敗の記録はありません。" : "まだ記録がありません。"} />
        ) : (
          <div className={TABLE_SCROLL_BOX}>
            <table className="w-full text-sm">
              <thead className="text-left">
                <tr>
                  <th className={TABLE_HEAD_CELL}>日時</th>
                  <th className={TABLE_HEAD_CELL}>ログインID</th>
                  <th className={TABLE_HEAD_CELL}>従業員</th>
                  <th className={TABLE_HEAD_CELL}>結果</th>
                  <th className={TABLE_HEAD_CELL}>IPアドレス</th>
                  <th className={TABLE_HEAD_CELL}>端末</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className={TABLE_BODY_ROW}>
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
      </BandCard>
    </div>
  );
}
