"use client";

// G02 見込み顧客の基本の情報の編集(D-05 02 G02、03 EV-04、04 CH-02・CH-03)
import { useActionState } from "react";
import { Alert } from "@/components/Alert";
import { Field, fieldDescribedBy } from "@/components/Field";
import { Select } from "@/components/Select";
import { SubmitButton } from "@/components/SubmitButton";
import { TextArea } from "@/components/TextArea";
import { TextInput } from "@/components/TextInput";
import { LEAD_RULES, LEAD_STATUSES, type LeadRaw, type LeadStatus } from "@/utils/leadRules";
import type { LeadFormState } from "../actions";

export function LeadForm({
  action,
  initial,
}: {
  action: (prev: LeadFormState, formData: FormData) => Promise<LeadFormState>;
  initial: LeadRaw;
}) {
  const [state, formAction] = useActionState(action, { errors: {}, formError: null, values: initial, saved: false });
  const v = state.values;
  const e = state.errors;
  const r = LEAD_RULES;

  const text = (id: keyof LeadRaw, label: string, max: number, opts: { required?: boolean; type?: string; className?: string } = {}) => (
    <Field id={id} label={label} required={opts.required} error={e[id]}>
      <TextInput
        id={id}
        name={id}
        type={opts.type ?? "text"}
        maxLength={max}
        required={opts.required}
        defaultValue={v[id]}
        invalid={!!e[id]}
        className={opts.className ?? "w-64"}
        aria-describedby={fieldDescribedBy(id, { error: e[id] })}
      />
    </Field>
  );

  return (
    <form action={formAction} className="flex flex-col gap-4 rounded-lg border border-line bg-surface p-5">
      <h2 className="text-lg font-bold">基本の情報</h2>
      {state.formError && <Alert tone="error">{state.formError}</Alert>}
      <div className="flex flex-wrap gap-4">
        {text("organization_name", "団体名", r.nameMax, { required: true, className: "w-72" })}
        {text("contact_name", "ご担当", r.contactMax)}
      </div>
      <div className="flex flex-wrap gap-4">
        {text("email", "メール", r.emailMax, { type: "email", className: "w-72" })}
        {text("phone", "電話", r.phoneMax, { type: "tel", className: "w-48" })}
        {text("area", "地域（市区町村）", r.areaMax, { className: "w-48" })}
      </div>
      <div className="flex flex-wrap gap-4">
        <Field id="status" label="状態" required error={e.status}>
          <Select id="status" name="status" defaultValue={v.status} invalid={!!e.status} className="w-48">
            {(Object.keys(LEAD_STATUSES) as LeadStatus[]).map((s) => (
              <option key={s} value={s}>
                {LEAD_STATUSES[s]}
              </option>
            ))}
          </Select>
        </Field>
        <Field id="next_follow_on" label="次のフォロー日" error={e.next_follow_on}>
          <TextInput
            id="next_follow_on"
            name="next_follow_on"
            type="date"
            defaultValue={v.next_follow_on}
            invalid={!!e.next_follow_on}
            className="w-44"
            aria-describedby={fieldDescribedBy("next_follow_on", { error: e.next_follow_on })}
          />
        </Field>
      </div>
      <Field id="memo" label="メモ" error={e.memo}>
        <TextArea
          id="memo"
          name="memo"
          rows={4}
          maxLength={r.memoMax}
          defaultValue={v.memo}
          invalid={!!e.memo}
          aria-describedby={fieldDescribedBy("memo", { error: e.memo })}
        />
      </Field>
      <p className="text-xs text-ink-muted">
        ※ 地域に「浜松」が入っていると、見込み度に浜松市内の点が付きます（地域が空のときは、電話が053で始まるかで見ます）。
      </p>
      <div>
        <SubmitButton pendingText="保存中…">保存</SubmitButton>
      </div>
    </form>
  );
}
