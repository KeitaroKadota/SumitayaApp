"use client";

// G02 1品ぶんの「数えた数」の入力(B-04 02 G02、03 EV-03)。差が大きいときは確認を出し、「このまま登録」も選べる(CH-06)
import { useActionState } from "react";
import { Alert } from "@/components/Alert";
import { Field } from "@/components/Field";
import { SubmitButton } from "@/components/SubmitButton";
import { TextInput } from "@/components/TextInput";
import type { CountState } from "./actions";

const initial: CountState = { error: null, result: null, quantity: "", note: "" };

export function CountForm({
  id,
  action,
}: {
  id: string;
  action: (prev: CountState, formData: FormData) => Promise<CountState>;
}) {
  const [state, formAction] = useActionState(action, initial);

  if (state.result === "matched" || state.result === "adjusted") {
    return <Alert tone={state.result === "matched" ? "success" : "warning"}>{state.result === "matched" ? "登録しました（一致）" : "登録しました（差あり）"}</Alert>;
  }
  const confirm = state.result === "confirm";
  return (
    <form action={formAction} className="flex flex-col gap-3">
      {state.error && <Alert tone="error">{state.error}</Alert>}
      {confirm && <Alert tone="warning">帳簿と大きく違います。もう一度数えてから登録してください。数え直しても同じなら「このまま登録」を押してください。</Alert>}
      <Field id={`q_${id}`} label="数えた数">
        <TextInput id={`q_${id}`} name="quantity" type="number" inputMode="numeric" min={0} max={99999} required defaultValue={state.quantity} />
      </Field>
      <Field id={`n_${id}`} label="メモ（任意）">
        <TextInput id={`n_${id}`} name="note" maxLength={500} defaultValue={state.note} />
      </Field>
      {confirm && <input type="hidden" name="force" value="1" />}
      <SubmitButton size="lg" className="w-full" pendingText="登録中…">
        {confirm ? "このまま登録" : "この数で登録する"}
      </SubmitButton>
    </form>
  );
}
