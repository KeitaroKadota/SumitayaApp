"use client";

// G01 在庫の増減の登録のフォーム(B-03 02 G01、03 EV-04)。登録した後も同じ画面で続けて入力できる
import { useActionState } from "react";
import { Alert } from "@/components/Alert";
import { Field } from "@/components/Field";
import { RadioGroup } from "@/components/RadioGroup";
import { SubmitButton } from "@/components/SubmitButton";
import { TextInput } from "@/components/TextInput";
import type { MovementFormState } from "./actions";

type Action = (prev: MovementFormState, formData: FormData) => Promise<MovementFormState>;
// 日付の範囲(CH-04)と、1回に登録できる数の上限(CH-03)
type DateRange = { today: string; min: string; quantityMax: number };

const KIND_OPTIONS = [
  { value: "production", label: "完成品の受け入れ" },
  { value: "return_ok", label: "返品の入荷（返品依頼なし）" },
  { value: "return_ng", label: "返品・売り物に戻せない" },
  { value: "adjust_plus", label: "調整で増やす" },
  { value: "adjust_minus", label: "調整で減らす" },
] as const;

function DateField({ id, value, range }: { id: string; value: string; range: DateRange }) {
  return (
    <Field id={id} label="日付" required>
      <TextInput id={id} name="occurred_on" type="date" required min={range.min} max={range.today} defaultValue={value || range.today} />
    </Field>
  );
}

// 商品を選んで登録する
export function ManualMovementForm({ action, range, reasonMax }: { action: Action; range: DateRange; reasonMax: number }) {
  const [state, formAction] = useActionState(action, { error: null, message: null, values: { kind: "production" } });
  const v = state.values;
  return (
    <form action={formAction} className="flex flex-col gap-3">
      {state.message && <Alert tone="success">{state.message}</Alert>}
      {state.error && <Alert tone="error">{state.error}</Alert>}
      {/* 登録のたびに入力欄を作り直して、空の値に戻す */}
      <div key={state.message ?? "input"} className="flex flex-col gap-3">
        <RadioGroup name="kind" label="種類" options={KIND_OPTIONS} defaultValue={v.kind ?? "production"} required />
        <Field id="m_quantity" label="数" required>
          <TextInput id="m_quantity" name="quantity" type="number" inputMode="numeric" min={1} max={range.quantityMax} required defaultValue={v.quantity ?? ""} />
        </Field>
        <DateField id="m_occurred_on" value={v.occurred_on ?? ""} range={range} />
        <Field id="m_reason" label="理由・メモ" description="調整のときは必ず書いてください">
          <TextInput id="m_reason" name="reason" maxLength={reasonMax} defaultValue={v.reason ?? ""} />
        </Field>
      </div>
      <SubmitButton size="lg" className="w-full" pendingText="登録中…">
        登録する
      </SubmitButton>
    </form>
  );
}

// 返品依頼の明細から返品の入荷を登録する(残りが0になったら入力欄を出さない)
export function ReturnArrivalForm({
  id,
  action,
  remaining,
  range,
  reasonMax,
}: {
  id: string;
  action: Action;
  remaining: number;
  range: DateRange;
  reasonMax: number;
}) {
  const [state, formAction] = useActionState(action, { error: null, message: null, values: {} });
  const v = state.values;
  return (
    <form action={formAction} className="flex flex-col gap-3">
      {state.message && <Alert tone="success">{state.message}</Alert>}
      {state.error && <Alert tone="error">{state.error}</Alert>}
      {remaining > 0 && (
        <>
          <div key={state.message ?? "input"} className="flex flex-col gap-3">
            <Field id={`r_q_${id}`} label="届いた数" required>
              <TextInput
                id={`r_q_${id}`}
                name="quantity"
                type="number"
                inputMode="numeric"
                min={1}
                max={remaining}
                required
                defaultValue={v.quantity || String(remaining)}
              />
            </Field>
            <RadioGroup
              name="resellable"
              label="売り物に戻せる？"
              options={[
                { value: "yes", label: "戻せる" },
                { value: "no", label: "戻せない" },
              ]}
              defaultValue={v.resellable ?? "yes"}
              required
            />
            <DateField id={`r_d_${id}`} value={v.occurred_on ?? ""} range={range} />
            <Field id={`r_n_${id}`} label="メモ（任意）">
              <TextInput id={`r_n_${id}`} name="reason" maxLength={reasonMax} defaultValue={v.reason ?? ""} />
            </Field>
          </div>
          <SubmitButton size="lg" className="w-full" pendingText="登録中…">
            入荷を登録する
          </SubmitButton>
        </>
      )}
    </form>
  );
}
