"use client";

// G02 製造指示の下書きの編集(A-04 02 G02、03 EV-03、04 CH-02)
import { useActionState } from "react";
import { Alert } from "@/components/Alert";
import { Field, fieldDescribedBy } from "@/components/Field";
import { SubmitButton } from "@/components/SubmitButton";
import { TextArea } from "@/components/TextArea";
import { TextInput } from "@/components/TextInput";
import type { DraftFormState } from "../actions";

export function DraftForm({
  action,
  initial,
  limits,
}: {
  action: (prev: DraftFormState, formData: FormData) => Promise<DraftFormState>;
  initial: Record<"item_description" | "quantity" | "due_on" | "instructions", string>;
  limits: { descriptionMax: number; instructionsMax: number; quantityMax: number };
}) {
  const [state, formAction] = useActionState(action, { errors: {}, formError: null, values: initial, saved: false });
  const v = state.values;
  const e = state.errors;

  return (
    <form action={formAction} className="flex flex-col gap-4">
      {state.saved && <Alert tone="success">保存しました。</Alert>}
      {state.formError && <Alert tone="error">{state.formError}</Alert>}
      <Field id="item_description" label="品名・仕様" required error={e.item_description}>
        <TextArea
          id="item_description"
          name="item_description"
          rows={6}
          maxLength={limits.descriptionMax}
          required
          defaultValue={v.item_description}
          invalid={!!e.item_description}
          aria-describedby={fieldDescribedBy("item_description", { error: e.item_description })}
        />
      </Field>
      <div className="flex flex-wrap gap-4">
        <Field id="quantity" label="数量（個）" required error={e.quantity}>
          <TextInput
            id="quantity"
            name="quantity"
            type="number"
            inputMode="numeric"
            min={1}
            max={limits.quantityMax}
            required
            defaultValue={v.quantity}
            invalid={!!e.quantity}
            className="w-32"
            aria-describedby={fieldDescribedBy("quantity", { error: e.quantity })}
          />
        </Field>
        <Field id="due_on" label="納期" required error={e.due_on}>
          <TextInput
            id="due_on"
            name="due_on"
            type="date"
            required
            defaultValue={v.due_on}
            invalid={!!e.due_on}
            className="w-44"
            aria-describedby={fieldDescribedBy("due_on", { error: e.due_on })}
          />
        </Field>
      </div>
      <Field id="instructions" label="工場への指示（任意）" error={e.instructions}>
        <TextArea
          id="instructions"
          name="instructions"
          rows={3}
          maxLength={limits.instructionsMax}
          defaultValue={v.instructions}
          invalid={!!e.instructions}
          aria-describedby={fieldDescribedBy("instructions", { error: e.instructions })}
        />
      </Field>
      <div className="flex justify-end">
        <SubmitButton variant="secondary" pendingText="保存中…">
          保存
        </SubmitButton>
      </div>
    </form>
  );
}
