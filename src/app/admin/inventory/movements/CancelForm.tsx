"use client";

// G02 1行ぶんの「取消」(B-03 03 EV-07)。理由は必須(CH-08)
import { useActionState } from "react";
import { ConfirmSubmitButton } from "@/components/ConfirmSubmitButton";
import { TextInput } from "@/components/TextInput";
import type { CancelState } from "./actions";

export function CancelForm({
  id,
  action,
  reasonMax,
}: {
  id: string;
  action: (prev: CancelState, formData: FormData) => Promise<CancelState>;
  reasonMax: number;
}) {
  const [state, formAction] = useActionState(action, { error: null, done: false });
  if (state.done) return <p className="text-xs text-ink-muted">取消しました。CROSS MALL の在庫に入力していた場合は、元に戻してください。</p>;
  return (
    <form action={formAction} className="flex flex-col gap-1">
      <div className="flex items-center gap-1">
        <label htmlFor={`cancel_${id}`} className="sr-only">
          取消の理由
        </label>
        <TextInput id={`cancel_${id}`} name="cancel_reason" placeholder="取消の理由" required maxLength={reasonMax} className="w-40" />
        <ConfirmSubmitButton pendingText="取消中…" confirmMessage="この記録を取消して、在庫の数を元に戻します。よろしいですか？">
          取消
        </ConfirmSubmitButton>
      </div>
      {state.error && <p className="text-xs text-danger">{state.error}</p>}
    </form>
  );
}
