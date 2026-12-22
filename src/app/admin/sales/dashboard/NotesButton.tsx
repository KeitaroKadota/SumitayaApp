"use client";

// 数字の注意のボタン(A-05 G01。2026-12-22)。ふだんは件数だけを出し、カーソルを合わせる・押すと小窓で中身を出す。
// 押しても開くのは、スマホ・タブレットやキーボードでも見られるようにするため。Esc・外を押すと閉じる。
import { useEffect, useId, useRef, useState } from "react";

export function NotesButton({ notes }: { notes: string[] }) {
  const [hover, setHover] = useState(false);
  const [pinned, setPinned] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const id = useId();
  const open = hover || pinned;

  useEffect(() => {
    if (!pinned) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setPinned(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPinned(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [pinned]);

  if (notes.length === 0) return null;
  return (
    <div ref={ref} className="relative" onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setPinned((v) => !v)}
        className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-warning-line bg-warning-soft px-3.5 text-sm font-bold text-warning focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
      >
        <span aria-hidden="true">⚠</span>
        数字の注意
        <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-warning px-1.5 text-xs text-white">{notes.length}</span>
      </button>
      {open && (
        // 上の余白は pt で取る(ボタンと小窓のすき間でカーソルが外れて閉じないように)
        <div className="absolute top-full right-0 z-20 pt-1.5">
          <div
            id={id}
            role="region"
            aria-label="数字の注意"
            className="flex w-[min(460px,calc(100vw-2rem))] flex-col gap-1.5 rounded-lg border border-warning-line bg-surface p-3.5 text-sm shadow-lg"
          >
            <strong className="text-warning">数字の注意（{notes.length}件）</strong>
            {notes.map((n) => (
              <span key={n}>・{n}</span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
