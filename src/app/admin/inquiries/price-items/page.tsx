import Link from "next/link";
import { requireAccess } from "@/utils/auth";
import { PRICE_KINDS, PRICE_UNITS, SHOW_PROVISIONAL_PRICE_NOTICE, isPriceKind, type PriceItem, type PriceKind } from "@/utils/customQuote";
import { formatQuantity } from "@/utils/format";
import { UUID_PATTERN } from "@/utils/inquiries";
import { Alert } from "@/components/Alert";
import { AutoSubmitCheckbox } from "@/components/AutoSubmitCheckbox";
import { EmptyState } from "@/components/EmptyState";
import { LinkButton } from "@/components/LinkButton";
import { PageHeading } from "@/components/PageHeading";
import { TABLE_BODY_ROW, TABLE_HEAD_CELL, TABLE_SCROLL_BOX } from "@/components/tableStyle";
import { savePriceItem } from "./actions";
import { PriceItemForm } from "./PriceItemForm";
import { listPriceItems } from "./priceItemData";

const str = (v: string | string[] | undefined): string => (typeof v === "string" ? v : "");

// 区分の札(文字と一緒に出す)
const KIND_PILL: Record<PriceKind, string> = {
  sewing: "bg-primary-soft text-primary",
  fabric: "bg-success-soft text-success",
  print: "bg-[#FBEAE5] text-[#A8361F]",
  setup: "bg-[#F1EAF7] text-[#6B3FA0]",
};

const initialValuesOf = (item: PriceItem | null, kind: string): Record<string, string> =>
  item
    ? {
        kind: item.kind,
        item_type: item.itemType ?? "",
        name: item.name,
        unit: item.unit,
        unit_price: String(item.unitPrice),
        qty_from: String(item.qtyFrom),
        qty_to: item.qtyTo === null ? "" : String(item.qtyTo),
        sort_order: String(item.sortOrder),
        note: item.note ?? "",
        is_active: item.isActive ? "1" : "",
      }
    : { kind, unit: kind === "setup" ? "per_order" : "per_piece", qty_from: "1", sort_order: "0", is_active: "1" };

// D-04 G04 概算の単価表(03 EV-13)。数十〜数百行の想定なので全件を読み、区分のタブの件数も画面で数える
// 2026-12-23 G04 の見直し(案1): 区分のタブと表。行を押すと右の脇に入力欄、何も選んでいないときは計算のしかた
export default async function PriceItemsPage({ searchParams }: PageProps<"/admin/inquiries/price-items">) {
  await requireAccess("inquiry_settings", "/admin/inquiries/price-items");
  const params = await searchParams;
  const kindRaw = str(params.kind);
  const kind = isPriceKind(kindRaw) ? kindRaw : null;
  const includeInactive = params.all === "1";
  const edit = str(params.edit);
  const all = await listPriceItems({ kind: null, includeInactive });
  const items = kind ? all.filter((i) => i.kind === kind) : all;

  // 一覧の条件を残したURL(edit を付けると、右の脇にその行の入力欄が出る)
  const hrefWith = (editId: string | null, k: PriceKind | null = kind) => {
    const sp = new URLSearchParams();
    if (k) sp.set("kind", k);
    if (includeInactive) sp.set("all", "1");
    if (editId) sp.set("edit", editId);
    const qs = sp.toString();
    return `/admin/inquiries/price-items${qs ? `?${qs}` : ""}`;
  };
  const listHref = hrefWith(null);
  const filter = { kind: kind ?? "", all: includeInactive };
  const editItem = UUID_PATTERN.test(edit) ? (all.find((i) => i.id === edit) ?? null) : null;
  const editing = edit === "new" || editItem !== null;

  const tabs: { key: PriceKind | null; label: string; count: number }[] = [
    { key: null, label: "すべて", count: all.length },
    ...(Object.keys(PRICE_KINDS) as PriceKind[]).map((k) => ({ key: k, label: PRICE_KINDS[k], count: all.filter((i) => i.kind === k).length })),
  ];

  return (
    <div className="flex flex-col gap-4">
      <PageHeading title="概算の単価表">
        <LinkButton href={hrefWith("new")} variant="primary">
          ＋ 行を足す
        </LinkButton>
        <LinkButton href="/admin/inquiries/custom">特注へ</LinkButton>
      </PageHeading>
      {params.saved === "1" && <Alert tone="success">保存しました。</Alert>}
      {/* 01 の 7章: 出す・出さないは src/utils/customQuote.ts の定数で決める */}
      {SHOW_PROVISIONAL_PRICE_NOTICE && <Alert tone="warning">仮の単価です。すみたや様の単価表をいただいたら、入れ替えます。</Alert>}

      <div className="flex flex-wrap items-start gap-4">
        <section className="min-w-0 flex-[999_1_560px] overflow-hidden rounded-lg border border-line bg-surface">
          <h2 className="flex flex-wrap items-center justify-between gap-2 bg-primary px-5 py-3 font-bold text-white">
            <span>単価表</span>
            <span className="text-xs font-normal opacity-90">区分 → 並び順</span>
          </h2>
          <nav className="flex flex-wrap gap-1 border-b border-line px-3" aria-label="区分で絞り込む">
            {tabs.map((t) => {
              const current = kind === t.key;
              return (
                <Link
                  key={t.key ?? "all"}
                  href={hrefWith(null, t.key)}
                  aria-current={current ? "page" : undefined}
                  className={`-mb-px inline-flex min-h-11 items-center gap-1.5 border-b-[3px] px-3.5 font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                    current ? "border-primary text-primary" : "border-transparent text-ink-muted hover:text-ink"
                  }`}
                >
                  {t.label}
                  <span className="text-xs font-normal">{formatQuantity(t.count)}</span>
                </Link>
              );
            })}
          </nav>
          <div className="flex flex-col gap-3 p-5">
            <form method="get" className="flex flex-wrap items-center gap-3">
              {kind && <input type="hidden" name="kind" value={kind} />}
              <AutoSubmitCheckbox name="all" label="使わないものも出す" defaultChecked={includeInactive} />
            </form>

            {items.length === 0 ? (
              <EmptyState
                message={kind ? "この区分の行はありません。" : "単価表の行はまだありません。"}
                action={
                  <LinkButton href={hrefWith("new")} variant="primary">
                    ＋ 行を足す
                  </LinkButton>
                }
              />
            ) : (
              <div className={TABLE_SCROLL_BOX}>
                <table className="w-full text-sm">
                  <thead className="text-left">
                    <tr>
                      <th className={TABLE_HEAD_CELL}>区分</th>
                      <th className={TABLE_HEAD_CELL}>品目</th>
                      <th className={TABLE_HEAD_CELL}>名前</th>
                      <th className={TABLE_HEAD_CELL}>単位</th>
                      <th className={TABLE_HEAD_CELL}>枚数</th>
                      <th className={`${TABLE_HEAD_CELL} text-right`}>単価（税抜・円）</th>
                      <th className={`${TABLE_HEAD_CELL} text-center`}>使う</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((i) => {
                      const selected = editItem?.id === i.id;
                      return (
                        <tr
                          key={i.id}
                          aria-current={selected ? "true" : undefined}
                          className={`${TABLE_BODY_ROW} ${selected ? "!bg-primary-soft outline-2 -outline-offset-2 outline-primary" : ""}`}
                        >
                          <td className="px-3 py-2 whitespace-nowrap">
                            <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${KIND_PILL[i.kind]}`}>{PRICE_KINDS[i.kind]}</span>
                          </td>
                          <td className="px-3 py-2">{i.itemType ?? "−"}</td>
                          <td className="px-3 py-2">
                            {/* 行を押すと、右の脇にその行の入力欄が出る */}
                            <Link href={hrefWith(i.id)} className="font-bold text-primary hover:underline">
                              {i.name}
                            </Link>
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap">{PRICE_UNITS[i.unit]}</td>
                          <td className="px-3 py-2 whitespace-nowrap tabular-nums">
                            {i.kind === "setup" && i.qtyFrom === 1 && i.qtyTo === null
                              ? "−"
                              : `${formatQuantity(i.qtyFrom)}〜${i.qtyTo === null ? "" : formatQuantity(i.qtyTo)}`}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums">{formatQuantity(i.unitPrice)}</td>
                          <td className="px-3 py-2 text-center">
                            {i.isActive ? "○" : <span className="rounded bg-[#EEEDEA] px-1.5 py-0.5 text-xs font-bold text-ink-muted">使わない</span>}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>

        <aside className="flex min-w-0 flex-[1_1_320px] flex-col gap-4 lg:sticky lg:top-4 lg:max-w-[380px]">
          {editing && (
            <section id="price-item-form" className="overflow-hidden rounded-lg border border-primary bg-surface">
              <h2 className="flex items-center justify-between gap-2 bg-primary px-4 py-2.5 font-bold text-white">
                <span>{editItem ? "行を直す" : "行を足す"}</span>
                {editItem && <span className="truncate text-xs font-normal opacity-90">{editItem.name}</span>}
              </h2>
              <div className="p-4">
                <PriceItemForm
                  key={editItem?.id ?? "new"}
                  action={savePriceItem.bind(null, editItem?.id ?? null)}
                  initialValues={initialValuesOf(editItem, kind ?? "")}
                  filter={filter}
                  cancelHref={listHref}
                />
              </div>
            </section>
          )}
          <section className="overflow-hidden rounded-lg border border-line bg-surface">
            <h2 className="bg-primary px-4 py-2.5 font-bold text-white">概算の計算のしかた</h2>
            <div className="flex flex-col gap-2 p-4 text-sm">
              <p>特注の案件の［概算を計算］で、品目と枚数に合う「縫製」と、案件で選んだ「生地」「名入れ」を足します。名入れを選んだときは、その品目（または品目が空）の「版代」も足します。</p>
              <p>単位が「1枚」の行は枚数分、「1回」の行は1回分で計算します。</p>
              <p>枚数で単価が変わるときは、枚数（から・まで）を分けて行を作ります。</p>
              <p className="text-ink-muted">ここの単価は税抜です。消費税は計算のときに足します。「使う」を外した行は計算に使いません。</p>
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}
