import Link from "next/link";
import { requireAccess } from "@/utils/auth";
import { CUSTOMER_TYPES, formatClosingAndPayment, type CustomerType } from "@/utils/masterRules";
import { Badge } from "@/components/Badge";
import { buttonClassName } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { LinkButton } from "@/components/LinkButton";
import { BandCard, ChipLinks, CountTabs, StatRow, StatTile } from "@/components/MasterParts";
import { PageHeading } from "@/components/PageHeading";
import { TABLE_BODY_ROW, TABLE_HEAD_CELL, TABLE_SCROLL_BOX } from "@/components/tableStyle";
import { TextInput } from "@/components/TextInput";
import { listCustomers } from "./customerData";

type Status = "active" | "inactive" | "all";
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");

// G09 取引先の一覧(CMN-02 EV-14)。数十件の想定なので全件表示
// 2026-12-23 マスタの見直し(商品を見本にした案。角田さん): タイル・取引のタブ・種別の札・共通の表
export default async function CustomersPage({ searchParams }: PageProps<"/admin/customers">) {
  await requireAccess("customers", "/admin/customers");
  const params = await searchParams;
  const q = one(params.q).trim();
  // 前の「取引をやめた取引先も表示」(?all=1)は「すべて」にする
  const statusParam = one(params.status) || (one(params.all) === "1" ? "all" : "active");
  const status: Status = statusParam === "inactive" || statusParam === "all" ? statusParam : "active";
  const type = one(params.type) in CUSTOMER_TYPES ? (one(params.type) as CustomerType) : "";

  // タイルは全体の数、タブ・札の数は検索に合わせた数
  const everyone = await listCustomers("", true);
  const found = q ? await listCustomers(q, true) : everyone;
  const byStatus = status === "active" ? found.filter((c) => c.isActive) : status === "inactive" ? found.filter((c) => !c.isActive) : found;
  const customers = type ? byStatus.filter((c) => c.customerType === type) : byStatus;
  const active = everyone.filter((c) => c.isActive);
  // 締め日が空 = 都度(設定漏れではない)
  const perDeal = active.filter((c) => c.closingDay === null).length;
  const typeSummary = (Object.keys(CUSTOMER_TYPES) as CustomerType[])
    .map((t) => [CUSTOMER_TYPES[t], active.filter((c) => c.customerType === t).length] as const)
    .filter(([, n]) => n > 0)
    .map(([label, n]) => `${label} ${n}`)
    .join("・");

  const urlOf = (patch: { status?: Status; type?: string }) => {
    const next = { status, type: type as string, ...patch };
    const search = new URLSearchParams();
    if (q) search.set("q", q);
    if (next.status !== "active") search.set("status", next.status);
    if (next.type) search.set("type", next.type);
    const s = search.toString();
    return s ? `/admin/customers?${s}` : "/admin/customers";
  };

  return (
    <div className="flex flex-col gap-4">
      <PageHeading title="取引先">
        <LinkButton href="/admin/customers/new" variant="primary">
          ＋ 新規登録
        </LinkButton>
        <span className="text-xs text-ink-muted">請求書を出す相手です。入金消込の振込名義もここで決めます。</span>
      </PageHeading>

      <StatRow>
        <StatTile label="取引中" value={`${active.length}件`} sub={typeSummary || undefined} />
        <StatTile label="締めて請求" value={`${active.length - perDeal}件`} sub={`都度 ${perDeal}件`} />
        <StatTile label="取引終了" value={`${everyone.length - active.length}件`} />
      </StatRow>

      <BandCard
        title="取引先の一覧"
        right="名前を押すと編集します"
        tabs={
          <CountTabs
            label="取引で切り替える"
            current={status}
            tabs={[
              { key: "active", label: "取引中", href: urlOf({ status: "active" }), count: found.filter((c) => c.isActive).length },
              { key: "inactive", label: "取引終了", href: urlOf({ status: "inactive" }), count: found.filter((c) => !c.isActive).length },
              { key: "all", label: "すべて", href: urlOf({ status: "all" }), count: found.length },
            ]}
          />
        }
      >
        <form method="get" className="flex flex-wrap items-center gap-2">
          {status !== "active" && <input type="hidden" name="status" value={status} />}
          {type && <input type="hidden" name="type" value={type} />}
          <TextInput name="q" defaultValue={q} placeholder="コード・名前・ふりがな" className="w-72" aria-label="検索" />
          <button type="submit" className={buttonClassName("secondary")}>
            検索する
          </button>
        </form>
        <ChipLinks
          label="種別で絞り込む"
          caption="種別"
          current={type}
          chips={[
            { key: "", label: "すべて", href: urlOf({ type: "" }), count: byStatus.length },
            ...(Object.keys(CUSTOMER_TYPES) as CustomerType[]).map((t) => ({
              key: t,
              label: CUSTOMER_TYPES[t],
              href: urlOf({ type: t }),
              count: byStatus.filter((c) => c.customerType === t).length,
            })),
          ]}
        />

        {customers.length === 0 ? (
          <EmptyState
            message={q ? "条件に合う取引先はありません。" : everyone.length === 0 ? "取引先はまだありません。" : "この条件の取引先はありません。"}
            action={
              <LinkButton href="/admin/customers/new" variant="primary">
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
                  <th className={TABLE_HEAD_CELL}>種別</th>
                  <th className={TABLE_HEAD_CELL}>担当者</th>
                  <th className={TABLE_HEAD_CELL}>電話</th>
                  <th className={TABLE_HEAD_CELL}>締め/支払期限</th>
                </tr>
              </thead>
              <tbody>
                {customers.map((c) => (
                  <tr key={c.id} className={`${TABLE_BODY_ROW} ${c.isActive ? "" : "text-ink-muted"}`}>
                    <td className="px-3 py-2 tabular-nums">{c.code}</td>
                    <td className="px-3 py-2 break-words">
                      <Link href={`/admin/customers/${c.id}`} className="font-bold text-primary hover:underline">
                        {c.name} {c.honorific}
                      </Link>
                      {!c.isActive && (
                        <span className="ml-1.5">
                          <Badge tone="neutral">取引終了</Badge>
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2">
                      <span className="rounded-full bg-primary-soft px-2.5 py-0.5 text-xs font-bold text-primary">{CUSTOMER_TYPES[c.customerType]}</span>
                    </td>
                    <td className="px-3 py-2">{c.contactName}</td>
                    <td className="px-3 py-2 tabular-nums">{c.phone}</td>
                    <td className="px-3 py-2">
                      {formatClosingAndPayment(c.closingDay, c.paymentMonthOffset, c.paymentDay)}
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
