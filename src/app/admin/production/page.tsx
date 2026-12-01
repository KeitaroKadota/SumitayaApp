import Link from "next/link";
import { requireAccess } from "@/utils/auth";
import { formatDateShort, formatQuantity } from "@/utils/format";
import {
  PRODUCTION_ADMIN_URL,
  PRODUCTION_RULES,
  PRODUCTION_SOURCES,
  PRODUCTION_STATUSES,
  PRODUCTION_STATUS_TONES,
  firstLine,
  listProductionOrders,
  parseProductionListFilter,
  type ProductionStatus,
} from "@/utils/productionOrders";
import { Alert } from "@/components/Alert";
import { Badge } from "@/components/Badge";
import { EmptyState } from "@/components/EmptyState";
import { Field } from "@/components/Field";
import { Pagination } from "@/components/Pagination";
import { Select } from "@/components/Select";
import { SubmitButton } from "@/components/SubmitButton";
import { createDraftsAction } from "./actions";

// G01 製造指示の一覧(A-04 02 G01、03 EV-01・EV-07)
export default async function ProductionOrdersPage({ searchParams }: PageProps<"/admin/production">) {
  await requireAccess("production", PRODUCTION_ADMIN_URL);
  const params = await searchParams;
  const filter = parseProductionListFilter(params);
  let data: Awaited<ReturnType<typeof listProductionOrders>> | null = null;
  try {
    data = await listProductionOrders(filter);
  } catch (e) {
    console.error("製造指示の一覧を読めませんでした:", e instanceof Error ? e.message : e);
  }
  const created = typeof params.created === "string" ? params.created : null;
  const hrefOf = (page: number) => `${PRODUCTION_ADMIN_URL}?${new URLSearchParams({ status: filter.status, page: String(page) })}`;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold">製造指示</h1>
        <form action={createDraftsAction}>
          <SubmitButton pendingText="作成中…">候補と受注した特注から下書きを作る</SubmitButton>
        </form>
      </div>
      <p className="text-sm text-ink-muted">
        毎朝、予測で選ばれた「工場で作る候補」（自社縫製の商品）と、受注になった特注から、製造指示の下書きを自動で作ります（納期の初めの値は、候補は{PRODUCTION_RULES.defaultDueDays}日後、特注は希望納期）。数量・納期を確かめて「工場へ指示を出す」を押すと、工場の方にタスクで届きます。
      </p>
      {created === "failed" ? (
        <Alert tone="error">下書きを作れませんでした。時間をおいてもう一度お試しください。</Alert>
      ) : created === "0" ? (
        <Alert tone="info">新しく作る下書きはありませんでした。</Alert>
      ) : created && /^\d+$/.test(created) ? (
        <Alert tone="success">下書きを {formatQuantity(Number(created))}件作りました。</Alert>
      ) : null}

      <form method="get" className="flex flex-wrap items-end gap-3 rounded-lg border border-line bg-surface p-4">
        <Field id="status" label="状態">
          <Select id="status" name="status" defaultValue={filter.status} className="w-64">
            <option value="open">未完了（下書き・指示済み）</option>
            <option value="all">すべて</option>
            {(Object.keys(PRODUCTION_STATUSES) as ProductionStatus[]).map((s) => (
              <option key={s} value={s}>
                {PRODUCTION_STATUSES[s]}
              </option>
            ))}
          </Select>
        </Field>
        <SubmitButton variant="secondary" pendingText="表示中…">
          表示
        </SubmitButton>
      </form>

      {!data ? (
        <Alert tone="error">データを読み込めませんでした。時間をおいてもう一度お試しください。</Alert>
      ) : data.rows.length === 0 ? (
        <EmptyState message="この条件の製造指示はありません。" />
      ) : (
        <>
          <div className="overflow-x-auto rounded-lg border border-line bg-surface">
            <table className="w-full text-sm">
              <thead className="border-b border-line bg-canvas text-left">
                <tr>
                  <th className="px-3 py-2">指示番号</th>
                  <th className="px-3 py-2">元</th>
                  <th className="px-3 py-2">品番</th>
                  <th className="px-3 py-2">品名・仕様</th>
                  <th className="px-3 py-2 text-right">数量</th>
                  <th className="px-3 py-2">納期</th>
                  <th className="px-3 py-2">状態</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((r) => (
                  <tr key={r.id} className="border-b border-line last:border-b-0">
                    <td className="px-3 py-2 tabular-nums">
                      <Link href={`${PRODUCTION_ADMIN_URL}/${r.id}`} className="font-bold text-primary hover:underline">
                        {r.orderNo}
                      </Link>
                    </td>
                    <td className="px-3 py-2">{PRODUCTION_SOURCES[r.source]}</td>
                    <td className="px-3 py-2 font-mono">{r.productCode ?? "−"}</td>
                    <td className="px-3 py-2">{firstLine(r.itemDescription)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatQuantity(r.quantity, "個")}</td>
                    <td className="px-3 py-2 tabular-nums">{formatDateShort(r.dueOn)}</td>
                    <td className="px-3 py-2">
                      <Badge tone={PRODUCTION_STATUS_TONES[r.status]}>{PRODUCTION_STATUSES[r.status]}</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination total={data.total} page={filter.page} pageSize={PRODUCTION_RULES.pageSize} hrefOf={hrefOf} />
        </>
      )}
    </div>
  );
}
