"use client";

// G01 予測と発注の提案のフォーム(A-03 EV-02・EV-03・EV-17)。結果のエラーはフォームの上に出す。
// 2026-12-22 02 の「G01 の見直し（2026-12-22）」の形にした(計算はたたむ・AIは小さな紫のカード・下書きは藍の帯)
import { useActionState, useState } from "react";
import { Alert } from "@/components/Alert";
import { SubmitButton } from "@/components/SubmitButton";
import type { ForecastActionState } from "./actions";

type Action = (prev: ForecastActionState, formData: FormData) => Promise<ForecastActionState>;
const EMPTY: ForecastActionState = { error: null, notes: [] };

// 「計算し直す ▾」で開く欄。中身(予測する期間・使うデータ・計算のボタン)は children で受け取る
export function ForecastCalcToggle({ lastRunText, defaultOpen, children }: { lastRunText: string; defaultOpen: boolean; children: React.ReactNode }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex flex-wrap items-center gap-2.5">
        <button
          type="button"
          aria-expanded={open}
          aria-controls="forecast-calc"
          onClick={() => setOpen((o) => !o)}
          className="inline-flex min-h-10 items-center rounded-md border border-primary bg-surface px-4 font-bold text-primary hover:bg-primary-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          {open ? "計算の欄を閉じる ▴" : "計算し直す ▾"}
        </button>
        <span className="text-sm text-ink-muted">{lastRunText}</span>
      </div>
      <div id="forecast-calc" hidden={!open} className="flex flex-col gap-2 rounded-lg border border-line bg-surface p-4">
        {children}
      </div>
    </div>
  );
}

// EV-02 「予測を計算する」。数十秒かかることがあるので「計算中…（閉じないでください）」を出し、二重に押せない
export function ForecastRunForm({ action, disabled }: { action: Action; disabled: boolean }) {
  const [state, formAction] = useActionState(action, EMPTY);
  return (
    <form action={formAction} className="flex flex-col gap-2">
      {state.error && <Alert tone="error">{state.error}</Alert>}
      <div>
        <SubmitButton pendingText="計算中…（閉じないでください）" disabled={disabled}>
          予測を計算する
        </SubmitButton>
      </div>
    </form>
  );
}

// EV-17 「AIで見直す」(A-03 01 13章)。30品ずつ AI を呼ぶので時間がかかる。二重に押せない
export function AiReviewForm({ action, disabled }: { action: Action; disabled: boolean }) {
  const [state, formAction] = useActionState(action, EMPTY);
  return (
    <form action={formAction} className="flex flex-col gap-2">
      {state.error && <Alert tone="error">{state.error}</Alert>}
      <div>
        <SubmitButton pendingText="AIで見直し中…（閉じないでください）" disabled={disabled} className="bg-ai! hover:bg-[#4A3285]!">
          AIで見直す
        </SubmitButton>
      </div>
    </form>
  );
}

// EV-03 「発注の下書きを作る」。表(チェックボックス)は children で受け取り、一番下の藍の帯にボタンを置く
export function DraftCreateForm({ action, children, canSubmit }: { action: Action; children: React.ReactNode; canSubmit: boolean }) {
  const [state, formAction] = useActionState(action, EMPTY);
  return (
    <form action={formAction} className="flex flex-col gap-3">
      {state.error && (
        <Alert tone="error">
          {state.error}
          {state.notes.length > 0 && (
            <ul className="mt-1 list-disc pl-5">
              {state.notes.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          )}
        </Alert>
      )}
      {children}
      {canSubmit && (
        <div className="sticky bottom-3 z-[2] flex flex-wrap items-center gap-3 rounded-lg bg-primary px-4 py-3 text-white shadow-md">
          <span className="text-sm">チェックした商品を、仕入先ごとに1つの発注の下書きにします。</span>
          <SubmitButton pendingText="作成中…" className="ml-auto bg-surface! text-primary! hover:bg-primary-soft!">
            発注の下書きを作る
          </SubmitButton>
        </div>
      )}
    </form>
  );
}
