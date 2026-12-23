import Link from "next/link";
import { requireAccess } from "@/utils/auth";
import { ITEM_CODES_URL, SLIPS_URL, getItemCodeOverview, isUuid, listItemCodeSuppliers, listItemCodes } from "@/utils/deliverySlipServer";
import { formatQuantity } from "@/utils/format";
import { RECEIVING_URL } from "@/utils/receiving";
import { EmptyState } from "@/components/EmptyState";
import { LinkButton } from "@/components/LinkButton";
import { TextInput } from "@/components/TextInput";
import { saveSupplierItemCode } from "./actions";
import { ITEM_CODE_GRID, ItemCodeForm } from "./ItemCodeForm";

const str = (v: string | string[] | undefined): string => (typeof v === "string" ? v.trim() : "");
const HEAD = "border-b border-[#C9D5E8] bg-primary-soft px-3 py-2 text-sm font-bold text-primary";

// G04 仕入先の品番の対応表(C-01 03 EV-12。2026-12-23 案2: 左に仕入先の一覧、右に対応の表)。機能キー purchasing。
// 条件は URL の ?supplier=(選んだ仕入先)&sq=(仕入先を探す)&list=all(すべての仕入先)&q=(品番・品名)&tab=stopped で持つ。
// まとめて取り込む仕組みは作らない(1件ずつ。C-01 01 0.3)
export default async function ItemCodesPage({
  searchParams,
}: {
  // (props の型は PageProps<"/admin/purchasing/item-codes"> と同じ形。型の生成〔next typegen〕の前でも通るように書いた)
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // 手順1
  await requireAccess("purchasing", ITEM_CODES_URL);
  const params = await searchParams;
  const sq = str(params.sq).slice(0, 50);
  const q = str(params.q).slice(0, 50);
  const tab = str(params.tab) === "stopped" ? "stopped" : "active";
  const supplierParam = str(params.supplier);

  const [overview, suppliers] = await Promise.all([getItemCodeOverview(), listItemCodeSuppliers(sq)]);
  // 左の一覧: 対応のある仕入先だけ(既定。1社も無ければすべて)か、すべて
  const withCount = suppliers.filter((s) => s.count > 0 || s.unselected > 0).length;
  const listAll = str(params.list) === "all" || withCount === 0;
  const shown = listAll ? suppliers : suppliers.filter((s) => s.count > 0 || s.unselected > 0);
  const supplier = isUuid(supplierParam) ? suppliers.find((s) => s.id === supplierParam) : undefined;

  // 手順2: 仕入先を選ぶと、その仕入先の対応を品番の順に出す(使用中・停止はタブで分ける)
  const rows = supplier ? await listItemCodes(supplier.id, q) : [];
  const activeRows = rows.filter((r) => r.isActive);
  const stoppedRows = rows.filter((r) => !r.isActive);
  const tabRows = tab === "stopped" ? stoppedRows : activeRows;

  const hrefOf = (o: { supplier?: string; list?: boolean; tab?: string; keepQ?: boolean }) => {
    const sp = new URLSearchParams();
    const sid = o.supplier ?? supplier?.id;
    if (sid) sp.set("supplier", sid);
    if (sq) sp.set("sq", sq);
    if (o.list ?? (listAll && withCount > 0)) sp.set("list", "all");
    if (o.keepQ && q) sp.set("q", q);
    if (o.tab === "stopped") sp.set("tab", "stopped");
    const qs = sp.toString();
    return `${ITEM_CODES_URL}${qs ? `?${qs}` : ""}`;
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col items-start gap-2.5">
        <div className="flex items-center gap-3">
          <span className="h-7 w-1.5 rounded-sm bg-accent" aria-hidden="true" />
          <h1 className="text-2xl font-bold">品番の対応表</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <LinkButton href={SLIPS_URL}>納品書へ</LinkButton>
          <LinkButton href={RECEIVING_URL}>検収へ</LinkButton>
        </div>
      </div>

      <div className="flex flex-wrap gap-3">
        <Stat label="対応の数" value={`${formatQuantity(overview.total)}件`} sub={`使用中 ${formatQuantity(overview.active)}・停止 ${formatQuantity(overview.total - overview.active)}`} />
        <Stat label="対応のある仕入先" value={`${formatQuantity(overview.suppliersWith)}社`} sub={`全${formatQuantity(overview.suppliersAll)}社`} />
        <Stat
          label="自社の商品が未選択の明細"
          value={`${formatQuantity(overview.unselectedLines)}行`}
          sub="確かめ中の納品書の中"
          warn={overview.unselectedLines > 0}
          href={overview.unselectedLines > 0 ? `${SLIPS_URL}?status=draft` : undefined}
        />
      </div>

      <div className="flex flex-wrap items-start gap-4">
        {/* 左: 仕入先の一覧 */}
        <aside className="flex min-w-0 flex-[1_1_280px] flex-col overflow-hidden rounded-lg border border-line bg-surface lg:max-w-[300px]">
          <h2 className="flex items-center justify-between gap-2 bg-primary px-4 py-2.5 font-bold text-white">
            <span>仕入先</span>
            <span className="text-xs font-normal opacity-90">{formatQuantity(suppliers.length)}社</span>
          </h2>
          <form method="get" className="border-b border-line p-3">
            {supplier && <input type="hidden" name="supplier" value={supplier.id} />}
            {listAll && withCount > 0 && <input type="hidden" name="list" value="all" />}
            <TextInput name="sq" defaultValue={sq} placeholder="仕入先を探す" aria-label="仕入先を探す" className="w-full" />
          </form>
          {withCount > 0 && (
            <div className="flex gap-1.5 px-3 pt-2.5 text-xs">
              <SwitchChip href={hrefOf({ list: false })} current={!listAll}>
                対応あり {formatQuantity(withCount)}
              </SwitchChip>
              <SwitchChip href={hrefOf({ list: true })} current={listAll}>
                すべて {formatQuantity(suppliers.length)}
              </SwitchChip>
            </div>
          )}
          {shown.length === 0 ? (
            <p className="p-4 text-sm text-ink-muted">見つかりません。</p>
          ) : (
            <ul className="max-h-[520px] overflow-auto py-1.5 text-sm">
              {shown.map((s) => {
                const current = s.id === supplier?.id;
                return (
                  <li key={s.id}>
                    <Link
                      href={hrefOf({ supplier: s.id })}
                      aria-current={current ? "page" : undefined}
                      className={`flex items-center justify-between gap-2 border-l-4 px-3.5 py-2 hover:bg-canvas ${
                        current ? "border-primary bg-primary-soft font-bold text-primary" : "border-transparent"
                      }`}
                    >
                      <span className="truncate">{s.name}</span>
                      <span className="flex shrink-0 items-center gap-1.5">
                        {s.unselected > 0 && (
                          <span className="rounded-full bg-warning-soft px-2 py-0.5 text-xs font-bold whitespace-nowrap text-warning">未選択 {formatQuantity(s.unselected)}</span>
                        )}
                        <span className="text-xs font-normal text-ink-muted tabular-nums">{formatQuantity(s.count)}件</span>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </aside>

        {/* 右: 選んだ仕入先の対応 */}
        <section className="min-w-0 flex-[999_1_560px] overflow-hidden rounded-lg border border-line bg-surface">
          <h2 className="flex flex-wrap items-center justify-between gap-2 bg-primary px-5 py-3 font-bold text-white">
            <span>{supplier ? `${supplier.name} の対応` : "対応"}</span>
            {supplier && <span className="text-xs font-normal opacity-90">{formatQuantity(rows.length)}件・品番の順</span>}
          </h2>
          {!supplier ? (
            <div className="p-5">
              <EmptyState message="左の一覧から仕入先を選んでください。" />
            </div>
          ) : (
            <>
              <nav className="flex flex-wrap gap-1 border-b border-line px-3" aria-label="使用中・停止">
                {(
                  [
                    ["active", "使用中", activeRows.length],
                    ["stopped", "停止", stoppedRows.length],
                  ] as const
                ).map(([k, label, n]) => (
                  <Link
                    key={k}
                    href={hrefOf({ tab: k, keepQ: true })}
                    aria-current={tab === k ? "page" : undefined}
                    className={`-mb-px inline-flex min-h-11 items-center gap-1.5 border-b-[3px] px-3 font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                      tab === k ? "border-primary text-primary" : "border-transparent text-ink-muted hover:text-ink"
                    }`}
                  >
                    {label}
                    <span className="text-xs font-normal">{formatQuantity(n)}</span>
                  </Link>
                ))}
              </nav>
              <div className="flex flex-col gap-3 p-5">
                <form method="get" className="flex flex-wrap items-center gap-2">
                  <input type="hidden" name="supplier" value={supplier.id} />
                  {sq && <input type="hidden" name="sq" value={sq} />}
                  {listAll && withCount > 0 && <input type="hidden" name="list" value="all" />}
                  {tab === "stopped" && <input type="hidden" name="tab" value="stopped" />}
                  <TextInput name="q" defaultValue={q} placeholder="品番・品名で探す" aria-label="品番・品名で探す" className="w-60" />
                </form>
                <div className="overflow-x-auto rounded-lg border border-line">
                  <div className="min-w-[48rem]">
                    <div className={`${ITEM_CODE_GRID} ${HEAD}`}>
                      <span>仕入先の品番</span>
                      <span>仕入先の品名</span>
                      <span>自社の商品</span>
                      <span className="text-right">入数</span>
                      <span>使用</span>
                      <span />
                    </div>
                    <div className="max-h-[440px] overflow-auto [&>form]:border-b [&>form]:border-line [&>form:nth-child(even)]:bg-[#F4F4F3]">
                      {tabRows.length === 0 && (
                        <p className="px-3 py-3 text-sm text-ink-muted">{tab === "stopped" ? "停止している対応はありません。" : "対応はまだありません。"}</p>
                      )}
                      {tabRows.map((r) => (
                        <ItemCodeForm
                          key={`${r.id}-${r.supplierItemCode}-${r.productCode}-${r.packQuantity}-${r.isActive}`}
                          action={saveSupplierItemCode}
                          supplierId={supplier.id}
                          initial={{
                            id: r.id,
                            code: r.supplierItemCode,
                            name: r.supplierItemName ?? "",
                            productCode: r.productCode,
                            productName: r.productName,
                            pack: r.packQuantity,
                            active: r.isActive,
                          }}
                        />
                      ))}
                    </div>
                    {/* 新しい対応を足す行(朱の線の下) */}
                    <div className="border-t-2 border-accent bg-[#FFF8F5]">
                      <p className="px-3 pt-2 text-xs font-bold text-accent">＋ 対応を足す</p>
                      <ItemCodeForm action={saveSupplierItemCode} supplierId={supplier.id} initial={null} />
                    </div>
                  </div>
                </div>
                <p className="text-xs text-ink-muted">
                  「入数」は、伝票の1単位が自社の何個にあたるか（1箱＝10枚なら10）です。納品書の確定のときに選んだ商品は、ここに自動で足されます。「使用」を外すと停止になり、自動で選ばれなくなります。
                </p>
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}

function SwitchChip({ href, current, children }: { href: string; current: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      aria-current={current ? "page" : undefined}
      className={`rounded-full px-2.5 py-0.5 font-bold whitespace-nowrap ${current ? "bg-primary text-white" : "bg-[#EEEDEA] text-ink-muted hover:text-ink"}`}
    >
      {children}
    </Link>
  );
}

// 数字のタイル
function Stat({ label, value, sub, warn = false, href }: { label: string; value: string; sub: string; warn?: boolean; href?: string }) {
  const cls = `flex min-w-[200px] flex-1 flex-col gap-0.5 rounded-lg border px-4 py-3 ${warn ? "border-warning-line bg-warning-soft" : "border-line bg-surface"}`;
  const body = (
    <>
      <span className={`text-xs ${warn ? "font-bold text-warning" : "text-ink-muted"}`}>{label}</span>
      <span className={`text-[22px] font-bold tabular-nums ${warn ? "text-warning" : ""}`}>{value}</span>
      <span className="text-xs text-ink-muted">{sub}</span>
    </>
  );
  return href ? (
    <Link href={href} className={`${cls} hover:brightness-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary`}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}
