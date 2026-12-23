import Link from "next/link";
import { requireAccess } from "@/utils/auth";
import { formatRoles } from "@/utils/permissions";
import { DEPARTMENTS, EMPLOYMENT_TYPES, type Department } from "@/utils/masterRules";
import { Badge } from "@/components/Badge";
import { EmptyState } from "@/components/EmptyState";
import { LinkButton } from "@/components/LinkButton";
import { BandCard, ChipLinks, CountTabs, StatRow, StatTile } from "@/components/MasterParts";
import { PageHeading } from "@/components/PageHeading";
import { TABLE_BODY_ROW, TABLE_HEAD_CELL, TABLE_SCROLL_BOX } from "@/components/tableStyle";
import { LOGIN_STATUS_LABELS, listEmployeesForAdmin } from "./employeeData";

type Status = "active" | "retired" | "all";
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");

// G01 従業員の一覧(CMN-02 EV-01)
// 2026-12-23 マスタの見直し(商品を見本にした案。角田さん): タイル・在籍のタブ・所属の札・共通の表
export default async function EmployeesPage({ searchParams }: PageProps<"/admin/employees">) {
  await requireAccess("employees", "/admin/employees");
  const params = await searchParams;
  // 前の「在籍中だけ表示」を外した形(?all=1)は「すべて」にする
  const statusParam = one(params.status) || (one(params.all) === "1" && one(params.active) !== "1" ? "all" : "active");
  const status: Status = statusParam === "retired" || statusParam === "all" ? statusParam : "active";
  const dept = one(params.dept) in DEPARTMENTS ? (one(params.dept) as Department) : "";

  // 数十人の想定なので全員を読んで、タブ・札・タイルの数はここで数える
  const everyone = await listEmployeesForAdmin(true);
  const active = everyone.filter((e) => e.isActive);
  const byStatus = status === "active" ? active : status === "retired" ? everyone.filter((e) => !e.isActive) : everyone;
  const employees = dept ? byStatus.filter((e) => e.department === dept) : byStatus;

  const urlOf = (patch: { status?: Status; dept?: string }) => {
    const next = { status, dept: dept as string, ...patch };
    const search = new URLSearchParams();
    if (next.status !== "active") search.set("status", next.status);
    if (next.dept) search.set("dept", next.dept);
    const s = search.toString();
    return s ? `/admin/employees?${s}` : "/admin/employees";
  };

  const deptCounts = (Object.keys(DEPARTMENTS) as Department[]).map((d) => `${DEPARTMENTS[d]} ${active.filter((e) => e.department === d).length}`);
  const loginTrouble = active.filter((e) => e.loginStatus !== "set");
  const lineMissing = active.filter((e) => !e.lineLinked);

  return (
    <div className="flex flex-col gap-4">
      <PageHeading title="従業員">
        <LinkButton href="/admin/employees/new" variant="primary">
          ＋ 新規登録
        </LinkButton>
        <span className="text-xs text-ink-muted">ログインのIDと権限、打刻の対象、LINE通知の連携をここで決めます。</span>
      </PageHeading>

      <StatRow>
        <StatTile label="在籍" value={`${active.length}人`} sub={deptCounts.join("・")} />
        <StatTile label="打刻の対象" value={`${active.filter((e) => e.usesTimecard).length}人`} sub="勤怠・給与CSVの対象" />
        <StatTile
          label="ログインがまだの人"
          value={`${loginTrouble.length}人`}
          sub="未発行・初期PWのまま・ロック中"
          tone={loginTrouble.length > 0 ? "warn" : undefined}
        />
        <StatTile
          label="LINE通知が未連携"
          value={`${lineMissing.length}人`}
          sub="本人がスマホで連携します"
          tone={lineMissing.length > 0 ? "warn" : undefined}
        />
      </StatRow>

      <BandCard
        title="従業員の一覧"
        right="氏名を押すと編集します"
        tabs={
          <CountTabs
            label="在籍で切り替える"
            current={status}
            tabs={[
              { key: "active", label: "在籍中", href: urlOf({ status: "active" }), count: active.length },
              { key: "retired", label: "退職", href: urlOf({ status: "retired" }), count: everyone.length - active.length },
              { key: "all", label: "すべて", href: urlOf({ status: "all" }), count: everyone.length },
            ]}
          />
        }
      >
        <ChipLinks
          label="所属で絞り込む"
          caption="所属"
          current={dept}
          chips={[
            { key: "", label: "すべて", href: urlOf({ dept: "" }), count: byStatus.length },
            ...(Object.keys(DEPARTMENTS) as Department[]).map((d) => ({
              key: d,
              label: DEPARTMENTS[d],
              href: urlOf({ dept: d }),
              count: byStatus.filter((e) => e.department === d).length,
            })),
          ]}
        />

        {employees.length === 0 ? (
          <EmptyState
            message={everyone.length === 0 ? "従業員はまだありません。" : "この条件の従業員はいません。"}
            action={
              <LinkButton href="/admin/employees/new" variant="primary">
                ＋ 新規登録
              </LinkButton>
            }
          />
        ) : (
          <div className={TABLE_SCROLL_BOX}>
            <table className="w-full text-sm">
              <thead className="text-left">
                <tr>
                  <th className={TABLE_HEAD_CELL}>社員番号</th>
                  <th className={TABLE_HEAD_CELL}>氏名</th>
                  <th className={TABLE_HEAD_CELL}>所属</th>
                  <th className={TABLE_HEAD_CELL}>雇用形態</th>
                  <th className={TABLE_HEAD_CELL}>権限</th>
                  <th className={TABLE_HEAD_CELL}>打刻</th>
                  <th className={TABLE_HEAD_CELL}>ログイン</th>
                  <th className={TABLE_HEAD_CELL}>LINE通知</th>
                </tr>
              </thead>
              <tbody>
                {employees.map((e) => (
                  <tr key={e.id} className={`${TABLE_BODY_ROW} ${e.isActive ? "" : "text-ink-muted"}`}>
                    <td className="px-3 py-2 tabular-nums">{e.employeeCode}</td>
                    <td className="px-3 py-2 whitespace-nowrap">
                      <Link href={`/admin/employees/${e.id}`} className="font-bold text-primary hover:underline">
                        {e.lastName} {e.firstName}
                      </Link>
                      {!e.isActive && (
                        <span className="ml-1.5">
                          <Badge tone="neutral">退職</Badge>
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2">{DEPARTMENTS[e.department]}</td>
                    <td className="px-3 py-2">{EMPLOYMENT_TYPES[e.employmentType]}</td>
                    <td className="px-3 py-2">{formatRoles(e.roles)}</td>
                    <td className="px-3 py-2">{!e.usesTimecard ? "しない" : (e.homeLocationName ?? "対象")}</td>
                    <td className="px-3 py-2">
                      {!e.isActive ? (
                        "—"
                      ) : e.loginStatus === "set" ? (
                        LOGIN_STATUS_LABELS[e.loginStatus]
                      ) : (
                        <Badge tone={e.loginStatus === "locked" ? "danger" : "warning"}>{LOGIN_STATUS_LABELS[e.loginStatus]}</Badge>
                      )}
                    </td>
                    {/* LINE通知の状態は CMN-03 が書く列(line_user_id)を見るだけ */}
                    <td className="px-3 py-2">{e.isActive ? (e.lineLinked ? "連携済み" : <Badge tone="warning">未連携</Badge>) : "—"}</td>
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
