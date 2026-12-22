"use client";

// G02 週ごとの予測のグラフ(A-03。2026-12-22 案2)。
// 予測を藍の棒、基準(去年の同じ週)を朱の丸で描く。「届くまで」の週を黄色、「次の発注まで」の週を淡い紫で塗る。
import { useChartWidth } from "@/app/admin/sales/useChartWidth";

export type WeekPoint = { label: string; base: number; forecast: number; festival: string | null };

const LEFT = 36;
const H = 210;
const TOP = 22;
const BOTTOM = 26;

export function ForecastWeeksChart({ weeks, leadWeeks, reviewWeeks }: { weeks: WeekPoint[]; leadWeeks: number; reviewWeeks: number }) {
  const { ref, width } = useChartWidth(700);
  const n = Math.max(weeks.length, 1);
  const plotW = Math.max(width - LEFT - 8, 200);
  const bw = plotW / n;
  const rawMax = Math.max(1, ...weeks.map((w) => Math.max(w.base, w.forecast)));
  // 目盛りは 1・2・5 の倍数で4つほど
  const step = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000].find((s) => rawMax / s <= 4) ?? Math.ceil(rawMax / 4);
  const max = Math.ceil(rawMax / step) * step;
  const plotH = H - TOP - BOTTOM;
  const y = (v: number) => TOP + (1 - v / max) * plotH;
  const lead = Math.min(leadWeeks, n);
  const review = Math.min(reviewWeeks, n - lead);
  const ticks = Array.from({ length: Math.round(max / step) + 1 }, (_, i) => i * step);

  return (
    <div ref={ref} className="flex flex-col gap-2">
      <svg width={width} height={H} viewBox={`0 0 ${width} ${H}`} role="img" aria-label="週ごとの予測のグラフ" className="block max-w-full">
        {lead > 0 && (
          <g>
            <rect x={LEFT} y={TOP - 8} width={bw * lead} height={plotH + 8} fill="#FFF4DB" />
            <text x={LEFT + 4} y={TOP - 11} fontSize={11} fill="#8A5A00">
              届くまで
            </text>
          </g>
        )}
        {review > 0 && (
          <g>
            <rect x={LEFT + bw * lead} y={TOP - 8} width={bw * review} height={plotH + 8} fill="#F1ECFA" />
            <text x={LEFT + bw * lead + 4} y={TOP - 11} fontSize={11} fill="#5B3FA0">
              次の発注まで
            </text>
          </g>
        )}
        {ticks.map((v) => (
          <g key={v}>
            <line x1={LEFT} x2={width - 8} y1={y(v)} y2={y(v)} stroke="#E6E3DC" />
            <text x={LEFT - 6} y={y(v) + 4} textAnchor="end" fontSize={11} fill="#5A6270">
              {v}
            </text>
          </g>
        ))}
        {weeks.map((w, i) => {
          const cx = LEFT + i * bw + bw / 2;
          const barW = Math.min(bw * 0.56, 40);
          return (
            <g key={w.label}>
              <title>{`${w.label}の週　予測 ${w.forecast}　基準 ${w.base.toFixed(1)}${w.festival ? `　${w.festival}` : ""}`}</title>
              <rect x={LEFT + i * bw} y={TOP} width={bw} height={plotH} fill="transparent" />
              {w.forecast > 0 && <rect x={cx - barW / 2} y={y(w.forecast)} width={barW} height={y(0) - y(w.forecast)} rx={3} fill="#1E3A6E" />}
              {w.forecast > 0 && (
                <text x={cx} y={y(w.forecast) - 4} textAnchor="middle" fontSize={11} fill="#1F2328">
                  {w.forecast}
                </text>
              )}
              <circle cx={cx} cy={y(w.base)} r={3.5} fill="#FFFFFF" stroke="#C8442A" strokeWidth={2} />
              <text x={cx} y={H - 8} textAnchor="middle" fontSize={11} fill={w.festival ? "#C8442A" : "#5A6270"} fontWeight={w.festival ? 700 : 400}>
                {w.label}
              </text>
            </g>
          );
        })}
      </svg>
      <div className="flex flex-wrap gap-4 text-xs text-ink-muted">
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-3 w-3 rounded-sm bg-primary" aria-hidden="true" />
          予測
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-full border-2 border-accent bg-white" aria-hidden="true" />
          基準（去年の同じ週）
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-3 w-3 bg-[#FFF4DB]" aria-hidden="true" />
          届くまで
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-3 w-3 bg-[#F1ECFA]" aria-hidden="true" />
          次の発注まで
        </span>
        <span className="text-accent">朱の日付＝祭りの影響がある週</span>
      </div>
    </div>
  );
}
