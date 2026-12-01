"use client";

// G02 フォローの記録を足す(D-05 02 G02、03 EV-05、04 CH-04)
import { useActionState } from "react";
import { Alert } from "@/components/Alert";
import { Field, fieldDescribedBy } from "@/components/Field";
import { SubmitButton } from "@/components/SubmitButton";
import { TextInput } from "@/components/TextInput";
import { LEAD_RULES } from "@/utils/leadRules";
import type { LeadFormState } from "../actions";

export function FollowLogForm({
  action,
  today,
}: {
  action: (prev: LeadFormState, formData: FormData) => Promise<LeadFormState>;
  today: string;
}) {
  const initial = { followed_on: today, note: "", next_follow_on: "" };
  const [state, formAction] = useActionState(action, { errors: {}, formError: null, values: initial, saved: false });
  const v = state.values;
  const e = state.errors;

  return (
    <form action={formAction} className="flex flex-col gap-3">
      {state.formError && <Alert tone="error">{state.formError}</Alert>}
      <div className="flex flex-wrap items-start gap-4">
        <Field id="log_followed_on" label="連絡した日" required error={e.followed_on}>
          <TextInput
            id="log_followed_on"
            name="followed_on"
            type="date"
            required
            max={today}
            defaultValue={v.followed_on}
            invalid={!!e.followed_on}
            className="w-44"
            aria-describedby={fieldDescribedBy("log_followed_on", { error: e.followed_on })}
          />
        </Field>
        <Field id="log_note" label="内容" required error={e.note}>
          <TextInput
            id="log_note"
            name="note"
            required
            maxLength={LEAD_RULES.noteMax}
            defaultValue={v.note}
            invalid={!!e.note}
            className="w-96 max-w-full"
            aria-describedby={fieldDescribedBy("log_note", { error: e.note })}
          />
        </Field>
        <Field id="log_next_follow_on" label="次のフォロー日（任意）" error={e.next_follow_on}>
          <TextInput
            id="log_next_follow_on"
            name="next_follow_on"
            type="date"
            defaultValue={v.next_follow_on}
            invalid={!!e.next_follow_on}
            className="w-44"
            aria-describedby={fieldDescribedBy("log_next_follow_on", { error: e.next_follow_on })}
          />
        </Field>
      </div>
      <div>
        <SubmitButton pendingText="記録中…">記録を足す</SubmitButton>
      </div>
    </form>
  );
}
