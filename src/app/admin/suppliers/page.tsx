import Link from "next/link";
import { requireAccess } from "@/utils/auth";
import { formatClosingAndPayment, ORDER_METHODS } from "@/utils/masterRules";
import { Badge } from "@/components/Badge";
import { buttonClassName } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { LinkButton } from "@/components/LinkButton";
import { BandCard, CountTabs, StatRow, StatTile } from "@/components/MasterParts";
import { PageHeading } from "@/components/PageHeading";
import { TABLE_BODY_ROW, TABLE_HEAD_CELL, TABLE_SCROLL_BOX } from "@/components/tableStyle";
import { TextInput } from "@/components/TextInput";
import { listSuppliers } from "./supplierData";

type Status = "active" | "inactive" | "all";
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");

// G07 仕入先の一覧(CMN-02 EV-14)。数十件の想定なので全件表示
// 2026-12-23 マスタの見直し(商品を見本にした案。角田さん): タイル・取引のタブ・共通の表
export default async function SuppliersPage({ searchParams }: PageProps<"/admin/suppliers">) {
  await requireAccess("suppliers", "/admin/suppliers");
  const params = await searchParams;
  const q = one(params.q).trim();
  // 前の「取引をやめた仕入先も表示」(?all=1)は「すべて」にする
  const statusParam = one(params.status) || (one(params.all) === "1" ? "all" : "active");
  const status: Status = statusParam === "inactive" || statusParam === "all" ? statusParam : "active";

  // タイルは全体の数、タブの数は検索に合わせた数
  const everyone = await listSuppliers("", true);
  const found = q ? await listSuppliers(q, true) : everyone;
  const suppliers = status === "active" ? found.filter((s) => s.isActive) : status === "inactive" ? found.filter((s) => !s.isActive) : found;
  const active = everyone.filter((s) => s.isActive);
  // 締め日が空 = 都度払い(設定漏れではない)
  const perDeal = active.filter((s) => s.closingDay === null).length;
  const noMethod = active.filter((s) => !s.orderMethod).length;

  const urlOf = (patch: { status?: Status }) => {
    const next = { status, ...patch };
    const search = new URLSearchParams();
    if (q) search.set("q", q);
    if (next.status !== "active") search.set("status", next.status);
    const s = search.toString();
    return s ? `/admin/suppliers?${s}` : "/admin/suppliers";
  };

  return (
    <div className="flex flex-col gap-4">
      <PageHeading title="仕入先">
        <LinkButton href="/admin/suppliers/new" variant="primary">
          ＋ 新規登録
        </LinkButton>
        <span className="text-xs text-ink-muted">発注・納品書の読み取り・支払予定で使います。</span>
      </PageHeading>

      <StatRow>
        <StatTile label="取引中" value={`${active.length}社`} />
        <StatTile label="締めて払う" value={`${active.length - perDeal}社`} sub={`都度払い ${perDeal}社`} />
        <StatTile label="発注方法が未設定" value={`${noMethod}社`} sub="FAX・メール・電話など" tone={noMethod > 0 ? "warn" : undefined} />
        <StatTile label="取引終了" value={`${everyone.length - active.length}社`} />
      </StatRow>

      <BandCard
        title="仕入先の一覧"
        right="名前を押すと編集します"
        tabs={
          <CountTabs
            label="取引で切り替える"
            current={status}
            tabs={[
              { key: "active", label: "取引中", href: urlOf({ status: "active" }), count: found.filter((s) => s.isActive).length },
              { key: "inactive", label: "取引終了", href: urlOf({ status: "inactive" }), count: found.filter((s) => !s.isActive).length },
              { key: "all", label: "すべて", href: urlOf({ status: "all" }), count: found.length },
            ]}
          />
        }
      >
        <form method="get" className="flex flex-wrap items-center gap-2">
          {status !== "active" && <input type="hidden" name="status" value={status} />}
          <TextInput name="q" defaultValue={q} placeholder="コード・名前・ふりがな・別名" className="w-72" aria-label="検索" />
          <button type="submit" className={buttonClassName("secondary")}>
            検索する
          </button>
        </form>

        {suppliers.length === 0 ? (
          <EmptyState
            message={q ? "条件に合う仕入先はありません。" : everyone.length === 0 ? "仕入先はまだありません。" : "この条件の仕入先はありません。"}
            action={
              <LinkButton href="/admin/suppliers/new" variant="primary">
                ＋ 新規登録
              </LinkButton>
            }
          />
        ) : (
          <div className={TABLE_SCROLL_BOX}>
            <table className="w-full text-sm">
              <thead className="text-left">
                <tr>
                  <th className={TABLE_HEAD_CELL}>コード</th>
                  <th className={TABLE_HEAD_CELL}>名前</th>
                  <th className={TABLE_HEAD_CELL}>電話</th>
                  <th className={TABLE_HEAD_CELL}>発注方法</th>
                  <th className={`${TABLE_HEAD_CELL} text-right`}>届くまで（日）</th>
                  <th className={TABLE_HEAD_CELL}>締め/支払</th>
                </tr>
              </thead>
              <tbody>
                {suppliers.map((s) => (
                  <tr key={s.id} className={`${TABLE_BODY_ROW} ${s.isActive ? "" : "text-ink-muted"}`}>
                    <td className="px-3 py-2 tabular-nums">{s.code}</td>
                    <td className="px-3 py-2 break-words">
                      <Link href={`/admin/suppliers/${s.id}`} className="font-bold text-primary hover:underline">
                        {s.name}
                      </Link>
                      {!s.isActive && (
                        <span className="ml-1.5">
                          <Badge tone="neutral">取引終了</Badge>
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2 tabular-nums">{s.phone}</td>
                    <td className="px-3 py-2">
                      {s.orderMethod ? ORDER_METHODS[s.orderMethod] : s.isActive ? <Badge tone="warning">未設定</Badge> : ""}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{s.leadTimeDays ?? ""}</td>
                    <td className="px-3 py-2">
                      {formatClosingAndPayment(s.closingDay, s.paymentMonthOffset, s.paymentDay)}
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
