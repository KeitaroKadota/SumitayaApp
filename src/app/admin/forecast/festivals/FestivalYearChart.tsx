"use client";

// G03 祭礼カレンダーの年の帯(A-03。2026-12-22 案2)。
// 横は1月〜12月。祭りの日程を藍、その前の売れ始めの期間と最終日のあとの期間を淡い藍で描く。今日の位置に赤の点線。
// 行の名前を押すと編集の小窓が開く。
import Link from "next/link";
import { useChartWidth } from "@/app/admin/sales/useChartWidth";

export type FestivalBar = {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  influenceDaysBefore: number;
  influenceDaysAfter: number;
  isHeld: boolean;
  editHref: string;
};

const LABEL_W = 190;
const ROW_H = 24;
const TOP = 26;
const DAY = 86_400_000;

const toTime = (d: string) => Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10)));
const md = (t: number) => {
  const d = new Date(t);
  return `${String(d.getUTCMonth() + 1).padStart(2, "0")}/${String(d.getUTCDate()).padStart(2, "0")}`;
};

export function FestivalYearChart({ year, festivals, today }: { year: number; festivals: FestivalBar[]; today: string }) {
  const { ref, width } = useChartWidth(1000);
  const yStart = Date.UTC(year, 0, 1);
  const yEnd = Date.UTC(year + 1, 0, 1);
  const plotW = Math.max(width - LABEL_W - 8, 200);
  const x = (t: number) => LABEL_W + ((Math.min(Math.max(t, yStart), yEnd) - yStart) / (yEnd - yStart)) * plotW;
  const height = TOP + festivals.length * ROW_H + 18;
  const bottom = TOP + festivals.length * ROW_H;
  const todayT = toTime(today);
  const showToday = todayT >= yStart && todayT < yEnd;

  return (
    <div ref={ref} className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-4 text-xs text-ink-muted">
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-6 rounded-sm bg-[#C9D5E8]" aria-hidden="true" />
          売れ始め〜最終日のあと（影響の期間）
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-3 w-6 rounded-sm bg-primary" aria-hidden="true" />
          祭りの日程
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-3 w-6 rounded-sm bg-[#B8B4AC]" aria-hidden="true" />
          中止
        </span>
        {showToday && <span className="text-danger">┆ 今日</span>}
      </div>
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`${year}年の祭礼の日程`} className="block max-w-full">
        {Array.from({ length: 12 }, (_, i) => {
          const x0 = x(Date.UTC(year, i, 1));
          const x1 = x(Date.UTC(year, i + 1, 1));
          return (
            <g key={i}>
              <text x={(x0 + x1) / 2} y={16} textAnchor="middle" fontSize={12} fill="#5A6270">
                {i + 1}月
              </text>
              <line x1={x0} x2={x0} y1={TOP - 4} y2={bottom} stroke="#E6E3DC" />
            </g>
          );
        })}
        {festivals.map((f, i) => {
          const y = TOP + i * ROW_H;
          const s = toTime(f.startDate);
          const e = toTime(f.endDate) + DAY;
          const lead = s - f.influenceDaysBefore * DAY;
          const after = e + f.influenceDaysAfter * DAY;
          const bx = x(s);
          const bw = Math.max(x(e) - bx, 3);
          const tip = `${f.name}　${md(s)}〜${md(e - DAY)}　売れ始め ${md(lead)} から（${f.influenceDaysBefore}日前）${f.isHeld ? "" : "　中止"}`;
          return (
            <g key={f.id}>
              <title>{tip}</title>
              {i % 2 === 1 && <rect x={0} y={y} width={width} height={ROW_H} fill="#F4F4F3" />}
              <Link href={f.editHref} scroll={false}>
                <text x={LABEL_W - 10} y={y + 16} textAnchor="end" fontSize={12} fill="#1E3A6E" className="hover:underline">
                  {f.name.length > 14 ? `${f.name.slice(0, 14)}…` : f.name}
                </text>
              </Link>
              <rect x={x(lead)} y={y + 7} width={Math.max(x(after) - x(lead), 0)} height={10} rx={2} fill="#C9D5E8" />
              <rect x={bx} y={y + 4} width={bw} height={16} rx={3} fill={f.isHeld ? "#1E3A6E" : "#B8B4AC"} />
            </g>
          );
        })}
        {showToday && (
          <g>
            <line x1={x(todayT)} x2={x(todayT)} y1={TOP - 4} y2={bottom} stroke="#B3261E" strokeWidth={2} strokeDasharray="4 3" />
            <text x={x(todayT) - 4} y={bottom + 13} textAnchor="end" fontSize={11} fill="#B3261E">
              今日
            </text>
          </g>
        )}
      </svg>
    </div>
  );
}
