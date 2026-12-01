import Link from "next/link";
import { fullName, requireAccess } from "@/utils/auth";
import { formatQuantity } from "@/utils/format";
import { addDays } from "@/utils/holidays";
import {
  MOVEMENT_NEW_URL,
  MOVEMENT_RULES,
  getMovementProduct,
  listOpenReturnItems,
  searchMovementProducts,
  type MovementProduct,
  type OpenReturnItem,
} from "@/utils/inventoryMovements";
import { todayJST } from "@/utils/jst";
import { Alert } from "@/components/Alert";
import { Badge } from "@/components/Badge";
import { Field } from "@/components/Field";
import { BackLink } from "@/components/LinkButton";
import { StaffHeader } from "@/components/StaffHeader";
import { SubmitButton } from "@/components/SubmitButton";
import { TextInput } from "@/components/TextInput";
import { registerManualAction, registerReturnAction } from "./actions";
import { ManualMovementForm, ReturnArrivalForm } from "./MovementForms";

const str = (v: string | string[] | undefined): string => (typeof v === "string" ? v.trim() : "");
const stockText = (n: number | null) => (n === null ? "在庫 未取り込み" : `在庫 ${formatQuantity(n)}`);

// G01 在庫の増減の登録(スマホ。B-03 02 G01、03 EV-02〜EV-04)。
// 商品を探して選ぶ(?q= で検索、?product= で選んだ商品)→ 種類・数・日付を入れて登録。返品依頼から届いた返品は下の一覧から登録する
export default async function MovementNewPage({ searchParams }: PageProps<"/inventory/movements/new">) {
  const me = await requireAccess("inventory", MOVEMENT_NEW_URL);
  const sp = await searchParams;
  const q = str(sp.q).slice(0, 100);
  const productId = str(sp.product);

  let results: MovementProduct[] = [];
  let product: MovementProduct | null = null;
  let returns: OpenReturnItem[] | null = null;
  let failed = false;
  try {
    // DB の接続は1本なので順番に読む
    if (productId) product = await getMovementProduct(productId);
    if (!product && q) results = await searchMovementProducts(q);
    returns = await listOpenReturnItems();
  } catch (e) {
    console.error("在庫の増減の画面を読めませんでした:", e instanceof Error ? e.message : e);
    failed = true;
  }
  const today = todayJST();
  const range = { today, min: addDays(today, -MOVEMENT_RULES.backDays), quantityMax: MOVEMENT_RULES.quantityMax };

  return (
    <>
      <StaffHeader name={fullName(me)} />
      <main className="mx-auto flex w-full max-w-md flex-col gap-4 px-4 py-5">
        <div>
          <BackLink href="/" label="ホームへ" />
        </div>
        <h1 className="text-xl font-bold">在庫の増減</h1>
        <p className="text-sm text-ink-muted">
          完成品の受け入れ・返品の入荷・数の直しを登録すると、このアプリの在庫の数に足し引きします。CROSS MALL の在庫は今までどおり CROSS MALL
          の画面で入力してください（次に在庫を取り込むと、CROSS MALL の数に置き換わります）。
        </p>
        {failed && <Alert tone="error">データを読み込めませんでした。時間をおいてもう一度お試しください。</Alert>}

        <section className="flex flex-col gap-3 rounded-lg border border-line bg-surface p-4">
          <h2 className="font-bold">商品を選んで登録</h2>
          {product ? (
            <>
              <div className="flex flex-col gap-1">
                <p className="font-bold break-words">
                  {product.name}（<span className="font-mono">{product.productCode}</span>）
                </p>
                <p className="text-sm tabular-nums text-ink-muted">{stockText(product.stock)}</p>
                <p>
                  <Link href={MOVEMENT_NEW_URL} className="text-sm font-bold text-primary underline">
                    別の商品を選ぶ
                  </Link>
                </p>
              </div>
              <ManualMovementForm
                action={registerManualAction.bind(null, product.id, product.name)}
                range={range}
                reasonMax={MOVEMENT_RULES.reasonMax}
              />
            </>
          ) : (
            <>
              <form method="get" action={MOVEMENT_NEW_URL} className="flex flex-col gap-2">
                <Field id="q" label="商品コード・商品名・JANコード" description={`${MOVEMENT_RULES.searchMinChars}文字以上で探します`}>
                  <TextInput id="q" name="q" type="search" defaultValue={q} minLength={MOVEMENT_RULES.searchMinChars} required />
                </Field>
                <SubmitButton pendingText="検索中…">検索</SubmitButton>
              </form>
              {productId && !failed && <Alert tone="error">商品が見つかりません。もう一度探してください。</Alert>}
              {q && !failed && results.length === 0 && <p className="text-sm text-ink-muted">見つかりませんでした。</p>}
              {results.length > 0 && (
                <ul className="flex flex-col divide-y divide-line">
                  {results.map((p) => (
                    <li key={p.id}>
                      <Link
                        href={`${MOVEMENT_NEW_URL}?product=${p.id}`}
                        className="flex min-h-11 items-center justify-between gap-2 py-2 hover:bg-canvas"
                      >
                        <span className="min-w-0 break-words">
                          {p.name}
                          <span className="block font-mono text-xs text-ink-muted">{p.productCode}</span>
                        </span>
                        <span className="shrink-0 text-sm tabular-nums">{stockText(p.stock)}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
              {results.length >= MOVEMENT_RULES.searchLimit && (
                <p className="text-xs text-ink-muted">先頭の{MOVEMENT_RULES.searchLimit}件です。見つからなければ、言葉を足して探してください。</p>
              )}
            </>
          )}
        </section>

        {returns && (
          <section className="flex flex-col gap-3">
            <h2 className="font-bold">返品依頼から届いた返品</h2>
            {returns.length === 0 ? (
              <p className="text-sm text-ink-muted">届くのを待っている返品はありません。</p>
            ) : (
              <ul className="flex flex-col gap-3">
                {returns.map((r) => {
                  const remaining = r.quantity - r.received;
                  return (
                    <li key={r.itemId} className="flex flex-col gap-3 rounded-lg border border-line bg-surface p-4">
                      <div className="flex flex-col gap-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-sm text-ink-muted tabular-nums">
                            {r.returnNumber}
                            {r.customerName ? `　${r.customerName} 様` : ""}
                          </span>
                          {remaining <= 0 && <Badge tone="success">入荷済み</Badge>}
                        </div>
                        <p className="font-bold break-words">
                          {r.productName}（<span className="font-mono">{r.productCode}</span>）
                        </p>
                        <p className="text-sm tabular-nums">
                          返品 {formatQuantity(r.quantity, "個")}・届いた {formatQuantity(r.received, "個")}
                        </p>
                      </div>
                      <ReturnArrivalForm
                        id={r.itemId}
                        action={registerReturnAction.bind(null, r.itemId, r.productName)}
                        remaining={remaining}
                        range={range}
                        reasonMax={MOVEMENT_RULES.reasonMax}
                      />
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        )}
      </main>
    </>
  );
}
