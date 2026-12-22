"use client";

// ボタンにカーソルを合わせる・押すと、小窓で中身を出す部品(2026-12-22。在庫の指標の「数字の注意」、受注の「CROSS MALL」)。
// 押しても開くのは、スマホ・タブレットやキーボードでも見られるようにするため。押すと開いたまま、もう一度押す・外を押す・Esc で閉じる。
import { useEffect, useId, useRef, useState } from "react";

const TONES = {
  warning: "border-warning-line bg-warning-soft text-warning",
  danger: "border-danger bg-[#FCEDEA] text-danger",
  neutral: "border-line-strong bg-surface text-ink-muted",
} as const;
const BORDER = { warning: "border-warning-line", danger: "border-danger", neutral: "border-line-strong" } as const;

export function PopoverButton({
  tone,
  label,
  count,
  panelLabel,
  children,
}: {
  tone: keyof typeof TONES;
  label: React.ReactNode;
  count?: number;
  panelLabel: string;
  children: React.ReactNode;
}) {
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

  return (
    <div ref={ref} className="relative" onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setPinned((v) => !v)}
        className={`inline-flex min-h-10 items-center gap-1.5 rounded-full border px-3.5 text-sm font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${TONES[tone]}`}
      >
        {label}
        {count !== undefined && (
          <span className={`inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-xs text-white ${tone === "danger" ? "bg-danger" : "bg-warning"}`}>
            {count}
          </span>
        )}
      </button>
      {open && (
        // 上の余白は pt で取る(ボタンと小窓のすき間でカーソルが外れて閉じないように)
        <div className="absolute top-full right-0 z-20 pt-1.5">
          <div
            id={id}
            role="region"
            aria-label={panelLabel}
            className={`flex w-[min(460px,calc(100vw-2rem))] flex-col gap-1.5 rounded-lg border bg-surface p-3.5 text-sm shadow-lg ${BORDER[tone]}`}
          >
            {children}
          </div>
        </div>
      )}
    </div>
  );
}
