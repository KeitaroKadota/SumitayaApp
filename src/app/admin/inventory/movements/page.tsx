import Link from "next/link";
import { requireAccess } from "@/utils/auth";
import { formatDateShort, formatDateTime, formatQuantity } from "@/utils/format";
import {
  MOVEMENT_ADMIN_URL,
  MOVEMENT_NEW_URL,
  MOVEMENT_RULES,
  MOVEMENT_TYPES,
  listMovements,
  parseMovementFilter,
  summarizeMovements,
  type MovementFilter,
  type MovementRow,
  type MovementType,
  type MovementTypeSummary,
} from "@/utils/inventoryMovements";
import { Alert } from "@/components/Alert";
import { buttonClassName } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { Field } from "@/components/Field";
import { LinkButton } from "@/components/LinkButton";
import { TextInput } from "@/components/TextInput";
import { TABLE_BODY_ROW, TABLE_HEAD_CELL, TABLE_SCROLL_BOX } from "@/components/tableStyle";
import { cancelMovementAction } from "./actions";
import { CancelForm } from "./CancelForm";

// 種類の札の色(仕入れ 藍・完成品 緑・返品 紫・戻せない返品 灰・棚卸の差 赤・手での調整 黄。2026-12-23 G02 の見直し)
const TYPE_TONE: Record<MovementType, { tag: string; bar: string }> = {
  purchase_receipt: { tag: "bg-primary-soft text-primary", bar: "bg-primary" },
  production_receipt: { tag: "bg-success-soft text-success", bar: "bg-success" },
  return_receipt: { tag: "bg-ai-soft text-ai", bar: "bg-ai" },
  return_damaged: { tag: "bg-[#EEEDEA] text-ink-muted", bar: "bg-[#B8B4AC]" },
  stocktake_adjust: { tag: "bg-[#FCEDEA] text-danger", bar: "bg-danger" },
  manual_adjust: { tag: "bg-warning-soft text-warning", bar: "bg-warning" },
};
const TYPE_KEYS = Object.keys(MOVEMENT_TYPES) as MovementType[];
const signed = (n: number) => (n > 0 ? `+${formatQuantity(n)}` : n < 0 ? `−${formatQuantity(-n)}` : "0");

function TypeTag({ type }: { type: MovementType }) {
  return <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-bold whitespace-nowrap ${TYPE_TONE[type].tag}`}>{MOVEMENT_TYPES[type]}</span>;
}

// 数の表示(＋5・−1。戻せない返品は記録だけ)
const quantityText = (m: MovementRow): string =>
  m.type === "return_damaged"
    ? `(${formatQuantity(m.noteQuantity ?? 0)})`
    : m.quantity > 0
      ? `+${formatQuantity(m.quantity)}`
      : formatQuantity(m.quantity);

// G02 増減の履歴(PC。B-03 02 G02、03 EV-05・EV-07)。条件は URL の ?from=&to=&type=&q= で持つ
// 2026-12-23 G02 の見直し(案2): タイル4つ、左に藍の帯のカード(種類のタブ＋表)、右に CROSS MALL の注意・種類ごとの棒・登録のしかた
export default async function MovementsPage({ searchParams }: PageProps<"/admin/inventory/movements">) {
  await requireAccess("inventory", MOVEMENT_ADMIN_URL);
  const filter = parseMovementFilter(await searchParams);
  let rows: MovementRow[] | null = null;
  let sum: Record<MovementType, MovementTypeSummary> | null = null;
  try {
    [rows, sum] = await Promise.all([listMovements(filter), summarizeMovements(filter)]);
  } catch (e) {
    console.error("在庫の増減の履歴を読めませんでした:", e instanceof Error ? e.message : e);
  }

  const hrefOf = (type: MovementType | "") => {
    const sp = new URLSearchParams();
    const f: MovementFilter = { ...filter, type };
    sp.set("from", f.from);
    sp.set("to", f.to);
    if (f.type) sp.set("type", f.type);
    if (f.q) sp.set("q", f.q);
    return `${MOVEMENT_ADMIN_URL}?${sp.toString()}`;
  };
  // タイル: 入った数(足した数の合計)・出した数(引いた数の合計。戻せない返品は数に入れない)
  const inQty = sum ? TYPE_KEYS.filter((k) => k !== "return_damaged").reduce((t, k) => t + Math.max(0, sum![k].quantity), 0) : 0;
  const outQty = sum ? TYPE_KEYS.filter((k) => k !== "return_damaged").reduce((t, k) => t + Math.min(0, sum![k].quantity), 0) : 0;
  const inParts = sum ? TYPE_KEYS.filter((k) => k !== "return_damaged" && sum![k].quantity > 0).map((k) => `${MOVEMENT_TYPES[k]} ${formatQuantity(sum![k].quantity)}`) : [];
  const outParts = sum ? TYPE_KEYS.filter((k) => k !== "return_damaged" && sum![k].quantity < 0).map((k) => `${MOVEMENT_TYPES[k]} ${formatQuantity(-sum![k].quantity)}`) : [];
  const total = sum ? TYPE_KEYS.reduce((t, k) => t + sum![k].count, 0) : 0;
  const cancelled = sum ? TYPE_KEYS.reduce((t, k) => t + sum![k].cancelled, 0) : 0;
  const barMax = sum ? Math.max(1, ...TYPE_KEYS.map((k) => Math.abs(k === "return_damaged" ? sum![k].noteQuantity : sum![k].quantity))) : 1;
  const period = `${formatDateShort(filter.from)}〜${formatDateShort(filter.to)}`;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col items-start gap-2.5">
        <div className="flex items-center gap-3">
          <span className="h-7 w-1.5 rounded-sm bg-accent" aria-hidden="true" />
          <h1 className="text-2xl font-bold">在庫の増減</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <LinkButton href={MOVEMENT_NEW_URL} variant="primary">
            増減を登録する
          </LinkButton>
          <LinkButton href="/admin/inventory">在庫の一覧へ</LinkButton>
          <LinkButton href="/admin/stocktake">循環棚卸へ</LinkButton>
        </div>
      </div>

      {/* タイル(検索の期間・商品の条件で数える) */}
      {sum && (
        <div className="flex flex-wrap gap-3">
          <Stat label={`入った数（${period}）`} value={signed(inQty)} sub={inParts.join("・") || "ありません"} tone={inQty > 0 ? "success" : ""} />
          <Stat label={`出した数（${period}）`} value={signed(outQty)} sub={outParts.join("・") || "ありません"} tone={outQty < 0 ? "danger" : ""} />
          <Stat label="返品（戻せない）" value={formatQuantity(sum.return_damaged.noteQuantity)} sub="在庫には足していない数" />
          <Stat label="記録の件数" value={`${formatQuantity(total)}件`} sub={`取消 ${formatQuantity(cancelled)}件`} />
        </div>
      )}

      <div className="flex flex-wrap items-start gap-4">
        {/* 主役: 増減の記録 */}
        <section className="min-w-0 flex-[999_1_560px] overflow-hidden rounded-lg border border-line bg-surface">
          <h2 className="flex flex-wrap items-center justify-between gap-2 bg-primary px-5 py-3 font-bold text-white">
            <span>増減の記録</span>
            <span className="text-xs font-normal opacity-90">新しい順</span>
          </h2>
          <nav className="flex flex-wrap gap-1 border-b border-line px-3" aria-label="種類">
            {(["", ...TYPE_KEYS] as (MovementType | "")[]).map((k) => {
              const current = filter.type === k;
              const n = !sum ? null : k === "" ? total : sum[k].count;
              return (
                <Link
                  key={k || "all"}
                  href={hrefOf(k)}
                  aria-current={current ? "page" : undefined}
                  className={`-mb-px inline-flex min-h-11 items-center gap-1.5 border-b-[3px] px-3 font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                    current ? "border-primary text-primary" : "border-transparent text-ink-muted hover:text-ink"
                  }`}
                >
                  {k ? MOVEMENT_TYPES[k] : "すべて"}
                  {n !== null && <span className="text-xs font-normal">{formatQuantity(n)}</span>}
                </Link>
              );
            })}
          </nav>
          <div className="flex flex-col gap-3 p-5">
            <form method="get" className="flex flex-wrap items-end gap-3">
              {filter.type && <input type="hidden" name="type" value={filter.type} />}
              <Field id="from" label="期間（から）">
                <TextInput id="from" name="from" type="date" defaultValue={filter.from} className="w-44" />
              </Field>
              <Field id="to" label="期間（まで）">
                <TextInput id="to" name="to" type="date" defaultValue={filter.to} className="w-44" />
              </Field>
              <Field id="q" label="商品">
                <TextInput id="q" name="q" defaultValue={filter.q} placeholder="商品コード・商品名" className="w-60" />
              </Field>
              <button type="submit" className={buttonClassName("secondary")}>
                検索
              </button>
            </form>

            {!rows ? (
              <Alert tone="error">データを読み込めませんでした。時間をおいてもう一度お試しください。</Alert>
            ) : rows.length === 0 ? (
              <EmptyState message="条件に合う記録はありません。" />
            ) : (
              <>
                {rows.length >= MOVEMENT_RULES.listLimit && (
                  <p className="text-sm text-ink-muted">新しい順に{MOVEMENT_RULES.listLimit}件を出しています。期間を絞ってください。</p>
                )}
                <div className={TABLE_SCROLL_BOX}>
                  <table className="w-full text-sm">
                    <thead className="text-left">
                      <tr>
                        <th className={TABLE_HEAD_CELL}>日付</th>
                        <th className={TABLE_HEAD_CELL}>商品</th>
                        <th className={TABLE_HEAD_CELL}>種類</th>
                        <th className={`${TABLE_HEAD_CELL} text-right`}>数</th>
                        <th className={TABLE_HEAD_CELL}>元・理由</th>
                        <th className={TABLE_HEAD_CELL}>登録者・日時</th>
                        <th className={TABLE_HEAD_CELL}></th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((m) => (
                        <tr key={m.id} className={`${TABLE_BODY_ROW} align-top ${m.cancelledAt ? "text-ink-muted" : ""}`}>
                          <td className="px-3 py-2 whitespace-nowrap tabular-nums">{formatDateShort(m.occurredOn)}</td>
                          <td className="px-3 py-2">
                            {m.productName}
                            <div className="text-xs text-ink-muted tabular-nums">{m.productCode}</div>
                          </td>
                          <td className="px-3 py-2">
                            <TypeTag type={m.type} />
                          </td>
                          <td
                            className={`px-3 py-2 text-right font-bold tabular-nums ${
                              m.cancelledAt ? "line-through" : m.type === "return_damaged" ? "text-ink-muted" : m.quantity > 0 ? "text-success" : "text-danger"
                            }`}
                          >
                            {quantityText(m)}
                          </td>
                          <td className="px-3 py-2 text-xs">
                            {m.sourceLabel && <div>{m.sourceLabel}</div>}
                            {m.reason && <div className="break-words">{m.reason}</div>}
                            {!m.levelApplied && m.type !== "return_damaged" && !m.cancelledAt && (
                              <div className="text-ink-muted">在庫が未取り込みの商品のため、在庫の数には足していません</div>
                            )}
                            {m.cancelledAt && (
                              <div>
                                取消 {formatDateTime(m.cancelledAt)}：{m.cancelReason}
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-2 text-xs">
                            {m.createdByName ?? (m.sourceType === "delivery_slip" ? "（自動の検収）" : "−")}
                            <div className="text-ink-muted tabular-nums">{formatDateTime(m.createdAt)}</div>
                          </td>
                          <td className="px-3 py-2">
                            {m.cancellable && (
                              <CancelForm id={m.id} action={cancelMovementAction.bind(null, m.id)} reasonMax={MOVEMENT_RULES.reasonMax} />
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
            <p className="text-xs text-ink-muted">
              ※ 仕入れの入荷は検収の画面で取消してください。取消できるのは登録から{MOVEMENT_RULES.cancelDays}日以内です（それより前は手での調整で直します）。
            </p>
          </div>
        </section>

        {/* 脇: CROSS MALL の注意・種類ごと・登録のしかた */}
        <aside className="flex min-w-0 flex-[1_1_320px] flex-col gap-3.5 lg:max-w-[360px]">
          <section className="flex flex-col gap-1.5 rounded-lg border border-warning-line bg-warning-soft p-4 text-sm">
            <h2 className="font-bold text-warning">⚠ CROSS MALL にも入れてください</h2>
            <p>
              ここで登録した増減は、アプリの
              <Link href="/admin/inventory" className="font-bold text-primary hover:underline">
                在庫
              </Link>
              に足し引きするだけです。次に CROSS MALL から在庫を取り込むと、CROSS MALL の数に置き換わります。
            </p>
            <p className="text-xs text-ink-muted">CROSS MALL の在庫は、今までどおり CROSS MALL の画面で入力してください。</p>
          </section>
          {sum && (
            <section className="flex flex-col gap-2.5 rounded-lg border border-line bg-surface p-4 text-sm">
              <h2 className="font-bold">種類ごと（{period}）</h2>
              <ul className="flex flex-col gap-1.5">
                {TYPE_KEYS.map((k) => {
                  const v = k === "return_damaged" ? sum![k].noteQuantity : sum![k].quantity;
                  return (
                    <li key={k}>
                      <Link
                        href={hrefOf(k)}
                        className={`grid grid-cols-[minmax(0,8.5rem)_1fr_3rem] items-center gap-2 rounded px-1 py-0.5 hover:bg-canvas ${filter.type === k ? "bg-primary-soft" : ""} ${sum![k].count === 0 ? "opacity-60" : ""}`}
                      >
                        <span className="truncate">{MOVEMENT_TYPES[k]}</span>
                        <span className="h-2 rounded-full bg-[#EEEDEA]" aria-hidden="true">
                          <span className={`block h-2 rounded-full ${TYPE_TONE[k].bar}`} style={{ width: `${(Math.abs(v) / barMax) * 100}%` }} />
                        </span>
                        <b className="text-right tabular-nums">{k === "return_damaged" ? `(${formatQuantity(v)})` : signed(v)}</b>
                      </Link>
                    </li>
                  );
                })}
              </ul>
              <p className="text-xs text-ink-muted">数は足し引きした数の合計です（取消は除く）。戻せない返品は括弧で、在庫には足していません。押すとその種類だけを出します。</p>
            </section>
          )}
          <section className="flex flex-col gap-1.5 rounded-lg border border-line bg-surface p-4 text-sm">
            <h2 className="font-bold">登録のしかた</h2>
            <p>［増減を登録する］（スマホの「在庫の増減」）から、完成品の受け入れ・返品の入荷・手での調整を登録します。</p>
            <p className="text-xs text-ink-muted">仕入れの入荷は検収、完成品は製造指示の「できた」「完成にする」からも自動で入ります。</p>
          </section>
        </aside>
      </div>
    </div>
  );
}

// 数字のタイル
function Stat({ label, value, sub, tone = "" }: { label: string; value: string; sub: string; tone?: "success" | "danger" | "" }) {
  const ink = tone === "success" ? "text-success" : tone === "danger" ? "text-danger" : "";
  return (
    <div className="flex min-w-[200px] flex-1 flex-col gap-0.5 rounded-lg border border-line bg-surface px-4 py-3">
      <span className="text-xs text-ink-muted">{label}</span>
      <span className={`text-[22px] font-bold tabular-nums ${ink}`}>{value}</span>
      <span className="text-xs text-ink-muted">{sub}</span>
    </div>
  );
}
