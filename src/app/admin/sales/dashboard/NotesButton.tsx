// 数字の注意のボタン(A-05 G01。2026-12-22)。ふだんは件数だけを出し、カーソルを合わせる・押すと小窓で中身を出す(PopoverButton)
import { PopoverButton } from "@/components/PopoverButton";

export function NotesButton({ notes }: { notes: string[] }) {
  if (notes.length === 0) return null;
  return (
    <PopoverButton
      tone="warning"
      panelLabel="数字の注意"
      count={notes.length}
      label={
        <>
          <span aria-hidden="true">⚠</span>数字の注意
        </>
      }
    >
      <strong className="text-warning">数字の注意（{notes.length}件）</strong>
      {notes.map((n) => (
        <span key={n}>・{n}</span>
      ))}
    </PopoverButton>
  );
}
