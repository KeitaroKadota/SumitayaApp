"use client";

// G01 ABC分析の「計算し直す」(A-02 EV-02)。ふだんはたたみ、押すと期間の欄が開く(02 G01 の見直し。2026-12-22)
import { useActionState, useState } from "react";
import { Alert } from "@/components/Alert";
import { Field, fieldDescribedBy } from "@/components/Field";
import { SubmitButton } from "@/components/SubmitButton";
import { TextInput } from "@/components/TextInput";
import { emptyFormState, type FormState } from "@/utils/formState";

export function AbcCalcForm({
  action,
  defaultFrom,
  defaultTo,
  salesRangeText,
  lastRunText,
}: {
  action: (prev: FormState, formData: FormData) => Promise<FormState>;
  defaultFrom: string;
  defaultTo: string;
  salesRangeText: string;
  lastRunText: string | null;
}) {
  const [state, formAction] = useActionState(action, emptyFormState);
  const [open, setOpen] = useState(false);
  const v = state.values;
  const err = state.errors.period;
  // 期間が正しくなかったとき・計算できなかったときは、開いたまま出す
  const shown = open || !!err || !!state.formError;

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex flex-wrap items-center gap-2.5">
        <button
          type="button"
          aria-expanded={shown}
          aria-controls="abc-calc"
          onClick={() => setOpen((o) => !o)}
          className="inline-flex min-h-10 items-center rounded-md border border-primary bg-surface px-4 font-bold text-primary hover:bg-primary-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          {shown ? "計算の欄を閉じる ▴" : "計算し直す ▾"}
        </button>
        <span className="text-sm text-ink-muted">{lastRunText ? `最後の計算: ${lastRunText}` : "まだ計算していません"}</span>
      </div>
      <form id="abc-calc" hidden={!shown} action={formAction} className="flex flex-col gap-3 rounded-lg border border-line bg-surface p-4">
        {state.formError && <Alert tone="error">{state.formError}</Alert>}
        <div className="flex flex-wrap items-end gap-3">
          <Field id="abc_from" label="期間（始め）" error={err}>
            <TextInput
              id="abc_from"
              name="from"
              type="date"
              required
              defaultValue={v.from ?? defaultFrom}
              invalid={!!err}
              aria-describedby={fieldDescribedBy("abc_from", { error: err })}
              className="w-44"
            />
          </Field>
          <Field id="abc_to" label="期間（終わり）">
            <TextInput id="abc_to" name="to" type="date" required defaultValue={v.to ?? defaultTo} invalid={!!err} className="w-44" />
          </Field>
          <SubmitButton pendingText="計算中…">計算する</SubmitButton>
        </div>
        <p className="rounded-md border border-warning-line bg-warning-soft px-2.5 py-2 text-xs text-warning">
          計算すると、商品マスタのランクがすぐに書き換わります。既定は直近12か月（先月末まで）です。
        </p>
        <p className="text-xs text-ink-muted">売上が入っている期間: {salesRangeText}</p>
      </form>
    </div>
  );
}
