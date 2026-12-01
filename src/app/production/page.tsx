import { canAccess, fullName, requireAccess } from "@/utils/auth";
import { MOVEMENT_NEW_URL } from "@/utils/inventoryMovements";
import { formatDateShort, formatQuantity } from "@/utils/format";
import { todayJST } from "@/utils/jst";
import { PRODUCTION_FACTORY_URL, PRODUCTION_RULES, listFactoryOrders } from "@/utils/productionOrders";
import { Alert } from "@/components/Alert";
import { Badge } from "@/components/Badge";
import { ConfirmSubmitButton } from "@/components/ConfirmSubmitButton";
import { EmptyState } from "@/components/EmptyState";
import { Field } from "@/components/Field";
import { BackLink, LinkButton } from "@/components/LinkButton";
import { StaffHeader } from "@/components/StaffHeader";
import { TextInput } from "@/components/TextInput";
import { markDoneAction } from "./actions";

// G03 製造指示(工場・スマホ。A-04 02 G03、03 EV-05・EV-07)
export default async function FactoryProductionPage({ searchParams }: PageProps<"/production">) {
  const me = await requireAccess("production", PRODUCTION_FACTORY_URL);
  const sp = await searchParams;
  let data: Awaited<ReturnType<typeof listFactoryOrders>> | null = null;
  try {
    data = await listFactoryOrders();
  } catch (e) {
    console.error("製造指示を読めませんでした:", e instanceof Error ? e.message : e);
  }
  const today = todayJST();

  return (
    <>
      <StaffHeader name={fullName(me)} />
      <main className="mx-auto flex w-full max-w-md flex-col gap-4 px-4 py-5">
        <div>
          <BackLink href="/" label="ホームへ" />
        </div>
        <div className="flex flex-col gap-1">
          <h1 className="text-xl font-bold">製造指示</h1>
          {data && <p className="text-sm text-ink-muted tabular-nums">指示済み {formatQuantity(data.issued.length)}件</p>}
        </div>
        {sp.done === "1" && (
          <Alert tone="success">
            完成にしました。
            {typeof sp.received === "string" && sp.received !== "0" && `在庫に ${sp.received}個 入れました。`}
          </Alert>
        )}
        {sp.error === "quantity" && (
          <Alert tone="error">在庫に入れる数は0〜{PRODUCTION_RULES.quantityMax.toLocaleString()}の整数で入力してください。</Alert>
        )}
        {sp.error === "movement" && <Alert tone="error">在庫に入れられませんでした（商品が見つからないか、すでに受け入れてあります）。</Alert>}
        {sp.error === "status" && <Alert tone="error">この指示は、もう完成または取消になっています。</Alert>}
        {sp.error === "failed" && <Alert tone="error">登録できませんでした。時間をおいてもう一度お試しください。</Alert>}

        {!data ? (
          <Alert tone="error">データを読み込めませんでした。時間をおいてもう一度お試しください。</Alert>
        ) : (
          <>
            {data.issued.length === 0 ? (
              <EmptyState message="いま出ている製造指示はありません。" />
            ) : (
              <ul className="flex flex-col gap-3">
                {data.issued.map((o) => (
                  <li key={o.id} className="flex flex-col gap-3 rounded-lg border border-line bg-surface p-4">
                    <div className="flex flex-col gap-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-sm text-ink-muted tabular-nums">{o.orderNo}</span>
                        <span className="text-sm font-bold tabular-nums">納期 {formatDateShort(o.dueOn)}</span>
                      </div>
                      {o.dueOn < today && (
                        <p>
                          <Badge tone="danger">納期を過ぎています</Badge>
                        </p>
                      )}
                      {o.productCode && <p className="font-mono text-sm">{o.productCode}</p>}
                      <p className="font-bold whitespace-pre-wrap break-words">{o.itemDescription}</p>
                      <p className="text-lg font-bold tabular-nums">{formatQuantity(o.quantity, "個")}</p>
                      {o.instructions && (
                        <p className="text-sm whitespace-pre-wrap break-words">工場への指示: {o.instructions}</p>
                      )}
                    </div>
                    <form action={markDoneAction.bind(null, o.id)} className="flex flex-col gap-3">
                      {/* B-03 完成品の受け入れ: 定番品だけ、在庫に入れる数を入れる(特注はお客様へ届けるので在庫に入れない) */}
                      {o.productCode && (
                        <Field id={`received_${o.id}`} label="在庫に入れる数" description="できた数のうち、店の在庫にする数（0 なら在庫に入れません）">
                          <TextInput
                            id={`received_${o.id}`}
                            name="received_qty"
                            type="number"
                            inputMode="numeric"
                            min={0}
                            max={PRODUCTION_RULES.quantityMax}
                            defaultValue={o.quantity}
                          />
                        </Field>
                      )}
                      <ConfirmSubmitButton
                        variant="primary"
                        pendingText="登録中…"
                        className="w-full"
                        confirmMessage={`${o.orderNo} を「できた」にしてよいですか？`}
                      >
                        できた
                      </ConfirmSubmitButton>
                    </form>
                  </li>
                ))}
              </ul>
            )}
            {data.recent.length > 0 && (
              <section className="flex flex-col gap-2">
                <h2 className="text-sm font-bold text-ink-muted">最近できたもの（{PRODUCTION_RULES.recentCompletedDays}日）</h2>
                <ul className="flex flex-col gap-1">
                  {data.recent.map((o) => (
                    <li key={o.id} className="flex items-center justify-between gap-2 text-sm">
                      <span className="min-w-0 break-words">
                        {o.orderNo} {o.itemDescription.split(/\r?\n/)[0]}
                      </span>
                      <span className="shrink-0 tabular-nums">
                        {o.receivedQty > 0 && `在庫 +${formatQuantity(o.receivedQty)} `}
                        {o.completedAt ? formatDateShort(o.completedAt) : ""}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </>
        )}
        {/* B-03 製造指示の無い完成品の受け入れは「在庫の増減」で入れる */}
        {canAccess(me.roles, "inventory") && (
          <LinkButton href={MOVEMENT_NEW_URL} size="lg" className="w-full">
            指示の無い完成品を在庫に入れる
          </LinkButton>
        )}
      </main>
    </>
  );
}
