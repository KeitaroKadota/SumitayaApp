"use client";

// 売上の一覧の「表示の条件」(A-01 G01 の見直し。2026-12-22)。今の条件を札で見せ、「条件を変える」で検索の欄(children)を開く。
// 検索の欄はサーバーで描いたものを受け取る。「表示」を押すと画面ごと読み直すので、開いた状態は最初(defaultOpen)に戻る。
import { useState } from "react";

export function SalesConditions({
  chips,
  defaultOpen,
  tiles,
  children,
}: {
  chips: string[];
  defaultOpen: boolean;
  tiles: React.ReactNode;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex flex-wrap items-stretch gap-3">
        <div className="flex min-w-0 flex-[1_1_480px] flex-col justify-center gap-2 rounded-lg border border-line bg-surface px-4 py-3">
          <div className="flex items-center gap-1.5 text-sm font-bold text-ink-muted">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M3 5h18l-7 8v6l-4-2v-4z" />
            </svg>
            表示の条件
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {chips.map((c) => (
              <span key={c} className="rounded-full bg-primary-soft px-2.5 py-1 text-sm text-primary">
                {c}
              </span>
            ))}
            <button
              type="button"
              aria-expanded={open}
              aria-controls="sales-filter"
              onClick={() => setOpen((v) => !v)}
              className="ml-auto inline-flex min-h-9 items-center rounded-md border border-line-strong bg-surface px-3 text-sm hover:bg-canvas focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              {open ? "条件を閉じる ▴" : "条件を変える ▾"}
            </button>
          </div>
        </div>
        <div className="flex min-w-0 flex-[1_1_460px] gap-3">{tiles}</div>
      </div>
      <div id="sales-filter" hidden={!open}>
        {children}
      </div>
    </div>
  );
}
