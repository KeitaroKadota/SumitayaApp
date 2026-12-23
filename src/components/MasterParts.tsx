// マスタの画面(CMN-02 と CMN-01 G08)で使う、管理画面の形の基準(00_画面共通ルール 5.4)の部品。
// 2026-12-23 マスタの見直し(商品を見本にした案。角田さん)で、全部のマスタを同じ形にそろえるために作った。
import Link from "next/link";

export type StatTone = "warn" | "danger";

// 数字のタイル(warn は黄・danger は赤)
export function StatTile({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: StatTone }) {
  const box = tone === "danger" ? "border-danger bg-danger-soft" : tone === "warn" ? "border-warning-line bg-warning-soft" : "border-line bg-surface";
  const ink = tone === "danger" ? "text-danger" : tone === "warn" ? "text-warning" : "";
  return (
    <div className={`flex min-w-[200px] flex-1 flex-col gap-0.5 rounded-lg border px-4 py-3 ${box}`}>
      <span className={`text-xs ${tone ? `font-bold ${ink}` : "text-ink-muted"}`}>{label}</span>
      <span className={`text-[22px] font-bold break-words tabular-nums ${ink}`}>{value}</span>
      {sub && <span className="text-xs break-words text-ink-muted">{sub}</span>}
    </div>
  );
}

export function StatRow({ children }: { children: React.ReactNode }) {
  return <div className="flex flex-wrap gap-3">{children}</div>;
}

// 藍の帯のカード。tabs を渡すと帯の下にタブを置く
export function BandCard({
  title,
  right,
  tabs,
  children,
}: {
  title: string;
  right?: React.ReactNode;
  tabs?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="overflow-hidden rounded-lg border border-line bg-surface">
      <h2 className="flex flex-wrap items-center justify-between gap-2 bg-primary px-5 py-3 font-bold text-white">
        <span>{title}</span>
        {right && <span className="text-xs font-normal opacity-90">{right}</span>}
      </h2>
      {tabs}
      <div className="flex flex-col gap-3 p-5">{children}</div>
    </section>
  );
}

export type CountTab = { key: string; label: string; href: string; count?: number };

// 件数付きの下線のタブ
export function CountTabs({ tabs, current, label }: { tabs: CountTab[]; current: string; label: string }) {
  return (
    <nav className="flex flex-wrap gap-1 border-b border-line px-3" aria-label={label}>
      {tabs.map((t) => {
        const on = t.key === current;
        return (
          <Link
            key={t.key}
            href={t.href}
            aria-current={on ? "page" : undefined}
            className={`-mb-px inline-flex min-h-11 items-center gap-1.5 border-b-[3px] px-3.5 font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
              on ? "border-primary text-primary" : "border-transparent text-ink-muted hover:text-ink"
            }`}
          >
            {t.label}
            {t.count !== undefined && <span className="text-xs font-normal">{t.count.toLocaleString("ja-JP")}</span>}
          </Link>
        );
      })}
    </nav>
  );
}

export type Chip = { key: string; label: string; href: string; count?: number };

// 絞り込みの札(丸い札。選んでいるものは藍)
export function ChipLinks({ chips, current, label, caption }: { chips: Chip[]; current: string; label: string; caption?: string }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-sm" role="group" aria-label={label}>
      {caption && <span className="mr-1 text-ink-muted">{caption}</span>}
      {chips.map((c) => {
        const on = c.key === current;
        return (
          <Link
            key={c.key}
            href={c.href}
            aria-current={on ? "page" : undefined}
            className={`inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3.5 ${
              on ? "border-primary bg-primary font-bold text-white" : "border-line-strong bg-surface hover:bg-canvas"
            }`}
          >
            {c.label}
            {c.count !== undefined && <span className="text-xs font-normal opacity-80">{c.count.toLocaleString("ja-JP")}</span>}
          </Link>
        );
      })}
    </div>
  );
}

// 編集の画面の2列(左に入力、右の脇に状態など)
export function TwoColumn({ main, aside }: { main: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-start gap-4">
      <div className="flex min-w-0 flex-[999_1_560px] flex-col gap-4">{main}</div>
      {aside && <aside className="flex min-w-0 flex-[1_1_320px] flex-col gap-3.5 lg:max-w-[360px]">{aside}</aside>}
    </div>
  );
}

// 下に固定する操作の帯のクラス
export const STICKY_ACTION_BAR =
  "sticky bottom-0 z-10 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line-strong bg-surface p-3 shadow-[0_-2px_8px_rgba(0,0,0,0.06)]";
