import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAccess } from "@/utils/auth";
import { formatDateShort, formatDateTime, formatQuantity } from "@/utils/format";
import {
  PRODUCTION_ADMIN_URL,
  PRODUCTION_RULES,
  PRODUCTION_SOURCES,
  canOperateProduction,
  getProductionOrder,
} from "@/utils/productionOrders";
import { Alert } from "@/components/Alert";
import { ConfirmSubmitButton } from "@/components/ConfirmSubmitButton";
import { Field } from "@/components/Field";
import { LinkButton } from "@/components/LinkButton";
import { TextInput } from "@/components/TextInput";
import { cancelAction, completeAction, issueAction, saveDraftAction } from "../actions";
import { DraftForm } from "./DraftForm";
import { todayJST } from "@/utils/jst";
import { ProductionSourceBadge, ProductionStatusBadge } from "../ProductionBadges";

// 手順の帯(02 G02 の見直し。発注の詳細と同じ形)
const STEPS = ["下書きを直す", "工場へ指示を出す", "工場で作る（スマホで「できた」）", "完成・在庫に入る"];
const NEXT_TEXT: Record<string, string> = {
  draft: "中身を確かめて、工場へ出してください。工場の方にタスクが出て、毎朝のLINEのまとめで届きます。直したときは、先に「保存」を押してください。",
  issued: "工場で作っています。できたら工場の方がスマホで「できた」を押します。ここから完成にもできます。",
  completed: "完成しました。",
  cancelled: "取消しました。",
};

const MESSAGES: Record<string, { tone: "success" | "error"; text: string }> = {
  issued: { tone: "success", text: "工場へ指示を出しました。工場の方にタスクで届きます。" },
  completed: { tone: "success", text: "完成にしました。" },
  cancelled: { tone: "success", text: "取消しました。" },
  status: { tone: "error", text: "今の状態ではこの操作はできません。" },
  due_past: { tone: "error", text: "納期が過ぎています。納期を直して保存してから、指示を出してください。" },
  quantity: { tone: "error", text: `在庫に入れる数は0〜${PRODUCTION_RULES.quantityMax.toLocaleString()}の整数で入力してください。` },
  movement: { tone: "error", text: "在庫に入れられませんでした（商品が見つからないか、すでに受け入れてあります）。" },
};

// G02 製造指示の詳細(A-04 02 G02、03 EV-03〜EV-07)
export default async function ProductionOrderPage({ params, searchParams }: PageProps<"/admin/production/[id]">) {
  const { id } = await params;
  const sp = await searchParams;
  await requireAccess("production", `${PRODUCTION_ADMIN_URL}/${id}`);
  const o = await getProductionOrder(id);
  if (!o) notFound();
  const draft = o.status === "draft";
  const today = todayJST();
  const late = o.status === "issued" && o.dueOn < today;
  const step = o.status === "draft" ? { done: 0, current: [0, 1] } : o.status === "issued" ? { done: 2, current: [2] } : o.status === "completed" ? { done: 4, current: [] } : null;

  const flag = Object.keys(MESSAGES).find((k) => sp[k] === "1") ?? (typeof sp.error === "string" ? sp.error : null);
  const message = flag ? MESSAGES[flag] : undefined;

  // 記録(作成 → 指示 → 完成／取消)
  const history = [
    `${formatDateTime(o.createdAt)} 作成（${o.createdByName ?? "自動"}）`,
    ...(o.issuedAt ? [`${formatDateTime(o.issuedAt)} 指示（${o.issuedByName ?? "−"}）`] : []),
    ...(o.completedAt ? [`${formatDateTime(o.completedAt)} 完成（${o.completedByName ?? "−"}）`] : []),
    ...(o.cancelledAt ? [`${formatDateTime(o.cancelledAt)} 取消（${o.cancelledByName ?? "−"}）`] : []),
  ];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col items-start gap-2.5">
        <div className="flex items-center gap-3">
          <span className="h-7 w-1.5 rounded-sm bg-accent" aria-hidden="true" />
          <h1 className="text-2xl font-bold">製造指示 {o.orderNo}</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm text-ink-muted">
          <ProductionStatusBadge status={o.status} />
          <ProductionSourceBadge source={o.source} />
          <span>
            {PRODUCTION_SOURCES[o.source]}
            {o.source === "suggestion" && o.runCreatedAt && `（${formatDateTime(o.runCreatedAt)} の予測）`}
            {o.createdByName ? "" : "・自動で作成"}
          </span>
        </div>
        <LinkButton href={PRODUCTION_ADMIN_URL}>製造指示の一覧へ</LinkButton>
      </div>

      {message && <Alert tone={message.tone}>{message.text}</Alert>}
      {late && <Alert tone="warning">納期（{formatDateShort(o.dueOn)}）を過ぎています。工場に様子を確かめてください。</Alert>}

      {/* 手順の帯 */}
      {step ? (
        <ol className="flex flex-wrap gap-1.5">
          {STEPS.map((t, i) => {
            const done = i < step.done;
            const current = step.current.includes(i);
            return (
              <li
                key={t}
                aria-current={current ? "step" : undefined}
                className={`min-w-[180px] flex-1 rounded-lg px-3 py-2.5 text-sm font-bold ${
                  done ? "bg-success-soft text-success" : current ? "bg-primary text-white" : "bg-[#F4F4F3] text-ink-muted"
                }`}
              >
                {done ? "✓ " : `${"①②③④"[i]} `}
                {t}
              </li>
            );
          })}
        </ol>
      ) : (
        <p className="text-sm text-ink-muted">この製造指示は取消しました。</p>
      )}

      <div className="flex flex-wrap items-start gap-4">
        {/* 左: 指示の中身 */}
        <section className="flex-[999_1_560px] overflow-hidden rounded-lg border border-line bg-surface">
          <h2 className="bg-primary px-5 py-3 font-bold text-white">指示の中身</h2>
          <div className="flex flex-col gap-4 px-5 py-4">
            {o.productCode && (
              <div>
                <p className="text-sm font-bold">品番・商品</p>
                <p>
                  <span className="font-mono">{o.productCode}</span> {o.productName ?? ""}
                </p>
              </div>
            )}
            {draft ? (
              <DraftForm
                action={saveDraftAction.bind(null, o.id)}
                initial={{
                  item_description: o.itemDescription,
                  quantity: String(o.quantity),
                  due_on: o.dueOn,
                  instructions: o.instructions ?? "",
                }}
                limits={{
                  descriptionMax: PRODUCTION_RULES.descriptionMax,
                  instructionsMax: PRODUCTION_RULES.instructionsMax,
                  quantityMax: PRODUCTION_RULES.quantityMax,
                }}
              />
            ) : (
              <>
                <div>
                  <p className="text-sm font-bold">品名・仕様</p>
                  <p className="whitespace-pre-wrap break-words">{o.itemDescription}</p>
                </div>
                <dl className="flex flex-wrap gap-x-8 gap-y-2 tabular-nums">
                  <div>
                    <dt className="text-sm font-bold">数量</dt>
                    <dd>{formatQuantity(o.quantity, "個")}</dd>
                  </div>
                  <div>
                    <dt className="text-sm font-bold">納期</dt>
                    <dd className={late ? "font-bold text-danger" : ""}>{formatDateShort(o.dueOn)}</dd>
                  </div>
                  {o.status === "completed" && o.productCode && (
                    <div>
                      <dt className="text-sm font-bold">在庫に入れた数</dt>
                      <dd>{formatQuantity(o.receivedQty, "個")}</dd>
                    </div>
                  )}
                </dl>
                {o.instructions && (
                  <div>
                    <p className="text-sm font-bold">工場への指示</p>
                    <p className="whitespace-pre-wrap break-words">{o.instructions}</p>
                  </div>
                )}
              </>
            )}
          </div>
        </section>

        {/* 右: 次にすること・元の情報・記録 */}
        <aside className="flex flex-[1_1_320px] flex-col gap-4 lg:max-w-[360px]">
          <section className="overflow-hidden rounded-lg border border-line bg-surface">
            <h2 className="border-b border-line px-4 py-3 font-bold">次にすること</h2>
            <div className="flex flex-col items-start gap-3 px-4 py-3.5 text-sm">
              <p>{NEXT_TEXT[o.status]}</p>
              {canOperateProduction(o.status, "issue") && (
                <form action={issueAction.bind(null, o.id)}>
                  <ConfirmSubmitButton
                    variant="primary"
                    className="bg-success! hover:bg-[#186440]!"
                    pendingText="送信中…"
                    confirmMessage={`${o.orderNo} を工場へ出します。保存した内容で指示が届きます。よろしいですか？`}
                  >
                    工場へ指示を出す
                  </ConfirmSubmitButton>
                </form>
              )}
              {canOperateProduction(o.status, "complete") && (
                <form action={completeAction.bind(null, o.id)} className="flex flex-wrap items-end gap-2">
                  {/* B-03 完成品の受け入れ: 定番品(商品のある指示)だけ、在庫に入れる数を入れる */}
                  {o.productCode && (
                    <div className="w-36">
                      <Field id="received_qty" label="在庫に入れる数">
                        <TextInput
                          id="received_qty"
                          name="received_qty"
                          type="number"
                          inputMode="numeric"
                          min={0}
                          max={PRODUCTION_RULES.quantityMax}
                          defaultValue={o.quantity}
                        />
                      </Field>
                    </div>
                  )}
                  <ConfirmSubmitButton variant="primary" pendingText="処理中…" confirmMessage={`${o.orderNo} を完成にしてよいですか？`}>
                    完成にする
                  </ConfirmSubmitButton>
                </form>
              )}
              {canOperateProduction(o.status, "cancel") && (
                <form action={cancelAction.bind(null, o.id)}>
                  <ConfirmSubmitButton
                    variant="secondary"
                    className="border-danger! text-danger!"
                    pendingText="取消中…"
                    confirmMessage={`${o.orderNo} を取消してよいですか？（同じ元から作り直しません）`}
                  >
                    取消
                  </ConfirmSubmitButton>
                </form>
              )}
            </div>
          </section>

          <section className="overflow-hidden rounded-lg border border-line bg-surface">
            <h2 className="border-b border-line px-4 py-3 font-bold">元の情報</h2>
            <div className="flex flex-col gap-1 px-4 py-3 text-sm">
              {o.source === "custom_quote" && o.quoteId ? (
                <p>
                  特注{" "}
                  <Link href={`/admin/inquiries/custom/${o.quoteId}`} className="font-bold text-primary hover:underline">
                    {o.quoteNumber}
                  </Link>
                  {o.quoteOrganization && `（${o.quoteOrganization}）`}
                </p>
              ) : o.source === "suggestion" ? (
                <>
                  <p>予測と発注の提案の「工場で作る候補」{o.runCreatedAt && `（${formatDateTime(o.runCreatedAt)}）`}</p>
                  {o.runId && o.productId && (
                    <Link href={`/admin/forecast/${o.runId}/products/${o.productId}`} className="font-bold text-primary hover:underline">
                      予測の詳細を見る
                    </Link>
                  )}
                </>
              ) : (
                <p>{PRODUCTION_SOURCES[o.source]}</p>
              )}
            </div>
          </section>

          <section className="overflow-hidden rounded-lg border border-line bg-surface">
            <h2 className="border-b border-line px-4 py-3 font-bold">記録</h2>
            <ul className="flex flex-col gap-1 px-4 py-3 text-sm">
              {history.map((h) => (
                <li key={h}>{h}</li>
              ))}
            </ul>
          </section>
        </aside>
      </div>
    </div>
  );
}
