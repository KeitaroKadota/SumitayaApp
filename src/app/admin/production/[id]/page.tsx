import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAccess } from "@/utils/auth";
import { formatDateShort, formatDateTime, formatQuantity } from "@/utils/format";
import {
  PRODUCTION_ADMIN_URL,
  PRODUCTION_RULES,
  PRODUCTION_SOURCES,
  PRODUCTION_STATUSES,
  PRODUCTION_STATUS_TONES,
  canOperateProduction,
  getProductionOrder,
} from "@/utils/productionOrders";
import { Alert } from "@/components/Alert";
import { Badge } from "@/components/Badge";
import { ConfirmSubmitButton } from "@/components/ConfirmSubmitButton";
import { Field } from "@/components/Field";
import { BackLink } from "@/components/LinkButton";
import { TextInput } from "@/components/TextInput";
import { cancelAction, completeAction, issueAction, saveDraftAction } from "../actions";
import { DraftForm } from "./DraftForm";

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
      <div>
        <BackLink href={PRODUCTION_ADMIN_URL} label="製造指示の一覧へ" />
      </div>
      <h1 className="flex flex-wrap items-center gap-3 text-2xl font-bold">
        製造指示 {o.orderNo}
        <Badge tone={PRODUCTION_STATUS_TONES[o.status]}>{PRODUCTION_STATUSES[o.status]}</Badge>
      </h1>
      <p className="text-sm text-ink-muted">
        元: {PRODUCTION_SOURCES[o.source]}
        {o.source === "custom_quote" && o.quoteId && (
          <>
            {" "}
            <Link href={`/admin/inquiries/custom/${o.quoteId}`} className="font-bold text-primary hover:underline">
              {o.quoteNumber}
            </Link>
            {o.quoteOrganization && `（${o.quoteOrganization}）`}
          </>
        )}
        {o.source === "suggestion" && o.runCreatedAt && `（${formatDateTime(o.runCreatedAt)} の予測）`}
        {o.productCode && `　品番 ${o.productCode} ${o.productName ?? ""}`}
      </p>

      {message && <Alert tone={message.tone}>{message.text}</Alert>}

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
        <section className="flex flex-col gap-3 rounded-lg border border-line bg-surface p-5">
          <div>
            <p className="text-sm font-bold">品名・仕様</p>
            <p className="whitespace-pre-wrap break-words">{o.itemDescription}</p>
          </div>
          <p className="tabular-nums">
            数量 {formatQuantity(o.quantity, "個")}　納期 {formatDateShort(o.dueOn)}
            {o.status === "completed" && o.productCode && `　在庫に入れた数 ${formatQuantity(o.receivedQty, "個")}`}
          </p>
          {o.instructions && (
            <div>
              <p className="text-sm font-bold">工場への指示</p>
              <p className="whitespace-pre-wrap break-words">{o.instructions}</p>
            </div>
          )}
        </section>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {canOperateProduction(o.status, "issue") && (
          <form action={issueAction.bind(null, o.id)}>
            <ConfirmSubmitButton
              variant="primary"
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
            <ConfirmSubmitButton pendingText="取消中…" confirmMessage={`${o.orderNo} を取消してよいですか？（同じ元から作り直しません）`}>
              取消
            </ConfirmSubmitButton>
          </form>
        )}
      </div>
      {draft && <p className="text-xs text-ink-muted">※ 直したときは、先に「保存」を押してから「工場へ指示を出す」を押してください。</p>}

      <p className="text-xs text-ink-muted">記録: {history.join(" → ")}</p>
    </div>
  );
}
