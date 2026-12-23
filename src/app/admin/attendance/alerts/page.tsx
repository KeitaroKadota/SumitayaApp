// G05 勤怠の異常の一覧(E-02 03 の EV-10)。機能キー attendance_admin。
// 行を押すと G02(その人・その日)を開く。月の時間外の行は G01 のその人の行へ移る。
import Link from "next/link";
import { requireAccess } from "@/utils/auth";
import { OVERTIME_ALERT_KINDS, SEVERITY_LABELS, type AlertSeverity } from "@/utils/attendance";
import {
  ALERT_STATUS_LABELS,
  countAlerts,
  isAlertStatus,
  listAlerts,
  listAttendanceEmployees,
  type AlertFilter,
} from "@/utils/attendanceServer";
import { formatDateShort, formatQuantity } from "@/utils/format";
import { todayJST } from "@/utils/jst";
import { payrollPeriodOf, payrollPeriodOfMonth, shiftPayrollPeriod } from "@/utils/payrollPeriod";
import { AutoSubmitSelect } from "@/components/AutoSubmitSelect";
import { Badge } from "@/components/Badge";
import { EmptyState } from "@/components/EmptyState";
import { LinkButton } from "@/components/LinkButton";
import { PageHeading } from "@/components/PageHeading";
import { Pagination } from "@/components/Pagination";
import { TABLE_BODY_ROW, TABLE_HEAD_CELL, TABLE_SCROLL_BOX } from "@/components/tableStyle";
import { SEVERITY_TONES, attendanceUrl, isUuid } from "../attendanceView";

const PAGE_SIZE = 50;
const MONTH_PATTERN = /^20\d{2}-(0[1-9]|1[0-2])$/;
// 月の選択肢(今の期間から前の12か月)
const MONTH_OPTIONS = 12;

const isSeverity = (v: string): v is AlertSeverity => v === "fix" || v === "legal" || v === "info";

export default async function AttendanceAlertsPage({ searchParams }: PageProps<"/admin/attendance/alerts">) {
  const params = await searchParams;
  const str = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");
  const today = todayJST();
  const current = payrollPeriodOf(today);

  // 手順1 絞り込み(初期値は「未対応」「すべて」「すべて」「今の期間」)
  const statusParam = str(params.status) || "open";
  const status = isAlertStatus(statusParam) ? statusParam : null;
  const severity = isSeverity(str(params.severity)) ? (str(params.severity) as AlertSeverity) : null;
  const employeeId = isUuid(str(params.employee)) ? str(params.employee) : null;
  const month = MONTH_PATTERN.test(str(params.month)) ? str(params.month) : current.month;
  const period = payrollPeriodOfMonth(month);
  const page = Math.max(1, Number.parseInt(str(params.page), 10) || 1);

  const query = new URLSearchParams({ status: status ?? "all", month });
  if (severity) query.set("severity", severity);
  if (employeeId) query.set("employee", employeeId);
  await requireAccess("attendance_admin", `/admin/attendance/alerts?${query.toString()}`);

  // 手順2
  const filter: AlertFilter = { status, severity, employeeId, from: period.from, to: period.to };
  const total = await countAlerts(filter);
  const alerts = await listAlerts(filter, { limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE });
  const employees = await listAttendanceEmployees(period.from, period.to);

  // タイルと状態のタブの件数(2026-12-23 G05 の見直し 案1。従業員・重さの絞り込みはタブの件数にだけ効かせる)
  const periodOnly: AlertFilter = { from: period.from, to: period.to };
  const openFix = await countAlerts({ ...periodOnly, status: "open", severity: "fix" });
  const openLegal = await countAlerts({ ...periodOnly, status: "open", severity: "legal" });
  const openInfo = await countAlerts({ ...periodOnly, status: "open", severity: "info" });
  const doneCount = (await countAlerts({ ...periodOnly, status: "resolved" })) + (await countAlerts({ ...periodOnly, status: "dismissed" }));
  const tabFilter: AlertFilter = { severity, employeeId, from: period.from, to: period.to };
  const TABS = [
    { key: "open", label: "未対応" },
    { key: "resolved", label: "解決" },
    { key: "dismissed", label: "確認済み" },
    { key: "all", label: "すべて" },
  ] as const;
  const tabCounts: Record<string, number> = {};
  for (const t of TABS) tabCounts[t.key] = await countAlerts({ ...tabFilter, status: t.key === "all" ? null : t.key });
  const hrefWith = (patch: Record<string, string | null>) => {
    const q = new URLSearchParams(query);
    for (const [k, v] of Object.entries(patch)) {
      if (v === null) q.delete(k);
      else q.set(k, v);
    }
    q.delete("page");
    return `/admin/attendance/alerts?${q.toString()}`;
  };

  const months: string[] = [];
  for (let i = 0, p = current; i < MONTH_OPTIONS; i++, p = shiftPayrollPeriod(p, -1)) months.push(p.month);
  if (!months.includes(month)) months.push(month);
  const hrefOf = (n: number) => {
    const q = new URLSearchParams(query);
    q.set("page", String(n));
    return `/admin/attendance/alerts?${q.toString()}`;
  };

  return (
    <div className="flex flex-col gap-4">
      {/* 2026-12-23 G05 の見直し(案1): タイル・状態のタブ・重さの札・表 */}
      <PageHeading title="勤怠の異常">
        <LinkButton href={attendanceUrl(month)}>勤怠の一覧へ</LinkButton>
        <LinkButton href="/admin/payroll">給与CSV</LinkButton>
        <span className="text-xs text-ink-muted">毎朝7時に、前の日までの打刻をチェックします。</span>
      </PageHeading>

      <div className="flex flex-wrap gap-3">
        <Stat label="要修正" value={`${formatQuantity(openFix)}件`} sub="直さないと締められません" tone={openFix > 0 ? "danger" : undefined} />
        <Stat
          label="法令・確認"
          value={`${formatQuantity(openLegal + openInfo)}件`}
          sub={`法令 ${openLegal}・確認 ${openInfo}（締める前に確かめる）`}
          tone={openLegal + openInfo > 0 ? "warn" : undefined}
        />
        <Stat label="対応済み（この期間）" value={`${formatQuantity(doneCount)}件`} sub="解決・確認済み" />
        <Stat label="対象期間" value={`${formatDateShort(period.from)}〜${formatDateShort(period.to)}`} sub={`${month.slice(0, 4)}年${Number(month.slice(5))}月分`} />
      </div>

      <section className="overflow-hidden rounded-lg border border-line bg-surface">
        <h2 className="flex flex-wrap items-center justify-between gap-2 bg-primary px-5 py-3 font-bold text-white">
          <span>異常</span>
          <span className="text-xs font-normal opacity-90">押すと、その人のその日の詳細を開きます</span>
        </h2>
        <nav className="flex flex-wrap gap-1 border-b border-line px-3" aria-label="状態で絞り込む">
          {TABS.map((t) => {
            const current = (status ?? "all") === t.key;
            return (
              <Link
                key={t.key}
                href={hrefWith({ status: t.key })}
                aria-current={current ? "page" : undefined}
                className={`-mb-px inline-flex min-h-11 items-center gap-1.5 border-b-[3px] px-3.5 font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                  current ? "border-primary text-primary" : "border-transparent text-ink-muted hover:text-ink"
                }`}
              >
                {t.label}
                <span className="text-xs font-normal">{formatQuantity(tabCounts[t.key])}</span>
              </Link>
            );
          })}
        </nav>
        <div className="flex flex-col gap-3 p-5">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex flex-wrap items-center gap-1.5 text-sm" role="group" aria-label="重さで絞り込む">
              <span className="mr-1 text-ink-muted">重さ</span>
              {([null, "fix", "legal", "info"] as const).map((sv) => {
                const current = severity === sv;
                return (
                  <Link
                    key={sv ?? "all"}
                    href={hrefWith({ severity: sv })}
                    aria-current={current ? "page" : undefined}
                    className={`inline-flex min-h-9 items-center rounded-full border px-3.5 ${
                      current ? "border-primary bg-primary font-bold text-white" : "border-line-strong bg-surface hover:bg-canvas"
                    }`}
                  >
                    {sv ? SEVERITY_LABELS[sv] : "すべて"}
                  </Link>
                );
              })}
            </div>
            <form method="get" className="flex flex-wrap items-center gap-2 text-sm">
              <input type="hidden" name="status" value={status ?? "all"} />
              {severity && <input type="hidden" name="severity" value={severity} />}
              <AutoSubmitSelect name="employee" defaultValue={employeeId ?? ""} className="w-44" aria-label="従業員">
                <option value="">従業員：すべて</option>
                {employees.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.lastName} {e.firstName}
                  </option>
                ))}
              </AutoSubmitSelect>
              <AutoSubmitSelect name="month" defaultValue={month} className="w-40" aria-label="月">
                {months.map((m) => (
                  <option key={m} value={m}>
                    {m.slice(0, 4)}年{Number(m.slice(5))}月分
                  </option>
                ))}
              </AutoSubmitSelect>
            </form>
          </div>

          {alerts.length === 0 ? (
            <EmptyState message={status === "open" ? "未対応の異常はまだありません。" : "該当する異常はありません。"} />
          ) : (
            <>
              <div className={TABLE_SCROLL_BOX}>
                <table className="w-full text-sm">
                  <thead className="text-left">
                    <tr>
                      <th className={TABLE_HEAD_CELL}>重さ</th>
                      <th className={TABLE_HEAD_CELL}>日付</th>
                      <th className={TABLE_HEAD_CELL}>従業員</th>
                      <th className={TABLE_HEAD_CELL}>内容</th>
                      <th className={TABLE_HEAD_CELL}>状態</th>
                    </tr>
                  </thead>
                  <tbody>
                    {alerts.map((a) => {
                      const overtime = OVERTIME_ALERT_KINDS.includes(a.kind);
                      const alertMonth = payrollPeriodOf(a.workDate).month;
                      const href = overtime
                        ? `${attendanceUrl(alertMonth)}#emp-${a.employeeId}`
                        : attendanceUrl(alertMonth, `&edit=${a.employeeId}:${a.workDate}`);
                      return (
                        <tr key={a.id} className={TABLE_BODY_ROW}>
                          <td className="px-3 py-2">
                            <Badge tone={SEVERITY_TONES[a.severity]}>{SEVERITY_LABELS[a.severity]}</Badge>
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap tabular-nums">
                            {overtime ? `${Number(alertMonth.slice(5))}月` : formatDateShort(a.workDate)}
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap">{a.employeeName}</td>
                          <td className="px-3 py-2">
                            <Link href={href} className="font-bold text-primary break-words hover:underline">
                              {a.message}
                            </Link>
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap" title={a.status === "dismissed" ? (a.resolutionNote ?? undefined) : undefined}>
                            {ALERT_STATUS_LABELS[a.status]}
                            {a.status === "dismissed" && a.resolutionNote && (
                              <span className="block max-w-48 truncate text-xs text-ink-muted">{a.resolutionNote}</span>
                            )}
                          </td>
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

function Stat({ label, value, sub, tone }: { label: string; value: string; sub: string; tone?: "warn" | "danger" }) {
  const box = tone === "danger" ? "border-danger bg-danger-soft" : tone === "warn" ? "border-warning-line bg-warning-soft" : "border-line bg-surface";
  const ink = tone === "danger" ? "text-danger" : tone === "warn" ? "text-warning" : "";
  return (
    <div className={`flex min-w-[200px] flex-1 flex-col gap-0.5 rounded-lg border px-4 py-3 ${box}`}>
      <span className={`text-xs ${tone ? `font-bold ${ink}` : "text-ink-muted"}`}>{label}</span>
      <span className={`text-[22px] font-bold tabular-nums ${ink}`}>{value}</span>
      <span className="text-xs text-ink-muted">{sub}</span>
    </div>
  );
}
