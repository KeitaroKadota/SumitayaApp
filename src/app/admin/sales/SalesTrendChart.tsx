"use client";

// 売上の推移の積み上げ棒グラフ(A-01 G01 の見直し。03 EV-08 手順6)。新しい部品を入れず SVG で描く。
// 棒(の列)にマウスを乗せると、その期間の販路ごとの金額と合計を出す。数字は下の表にもある。
import { useState } from "react";
import { SALES_CHANNELS, type SalesChannel } from "@/utils/csvImport/kinds/salesColumns";
import { formatQuantity } from "@/utils/format";
import { CHANNEL_COLORS, niceMax, shortYen, topRoundedPath } from "./salesChart";
import { useChartWidth } from "./useChartWidth";

export type TrendPoint = {
  // 横の目盛りに書く短い名前(間引くときは空)と、乗せたときの見出し
  tick: string;
  title: string;
  byChannel: Partial<Record<SalesChannel, number>>;
  total: number;
};

// 幅は置く場所の実際の幅(px)で描く(文字の大きさを変えないため)。測れるまでは 900
const H = 300;
const PAD = { l: 60, r: 8, t: 18, b: 28 };
const GAP = 2; // 積み上げの区切りの間のすき間

export function SalesTrendChart({ points, channels }: { points: TrendPoint[]; channels: SalesChannel[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const { ref, width: W } = useChartWidth(900);
  if (points.length === 0) return null;

  const max = niceMax(Math.max(...points.map((p) => p.total)));
  const iw = W - PAD.l - PAD.r;
  const ih = H - PAD.t - PAD.b;
  const band = iw / points.length;
  const bw = Math.max(2, Math.min(40, band * 0.62));
  const y = (v: number) => PAD.t + ih - (Math.max(0, v) / max) * ih;
  const peak = points.reduce((a, b, i) => (b.total > points[a].total ? i : a), 0);
  const hp = hover === null ? null : points[hover];

  return (
    <figure className="flex flex-col gap-2 rounded-lg border border-line bg-surface p-4">
      <figcaption className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="font-bold">売上の推移（円・税込、販路ごとに積み上げ）</span>
        <Legend channels={channels} />
      </figcaption>
      <div ref={ref} className="relative">
        <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} className="block max-w-full" role="img" aria-label="期間ごとの売上の推移（販路ごとの積み上げ）。数字は下の表にあります">
          {[0, 1, 2, 3, 4].map((k) => {
            const v = (max / 4) * k;
            return (
              <g key={k}>
                <line x1={PAD.l} x2={W - PAD.r} y1={y(v)} y2={y(v)} stroke={k === 0 ? "#8A857C" : "#ECEAE5"} strokeWidth={1} />
                <text x={PAD.l - 6} y={y(v) + 4} textAnchor="end" fontSize={11} className="fill-ink-muted">
                  {k === 0 ? "0" : `${shortYen(v)}円`}
                </text>
              </g>
            );
          })}
          {points.map((p, i) => {
            const x = PAD.l + band * i + (band - bw) / 2;
            const parts = channels.filter((c) => (p.byChannel[c] ?? 0) > 0);
            let acc = 0;
            return (
              <g key={i}>
                {parts.map((c, j) => {
                  const v = p.byChannel[c] ?? 0;
                  const y0 = y(acc);
                  const y1 = y(acc + v);
                  acc += v;
                  const h = y0 - y1 - (j > 0 ? GAP : 0);
                  if (h <= 0) return null;
                  return j === parts.length - 1 ? (
                    <path key={c} d={topRoundedPath(x, y1, bw, h)} fill={CHANNEL_COLORS[c]} />
                  ) : (
                    <rect key={c} x={x} y={y1} width={bw} height={h} fill={CHANNEL_COLORS[c]} />
                  );
                })}
                {p.tick && (
                  <text x={x + bw / 2} y={H - 10} textAnchor="middle" fontSize={11} className="fill-ink-muted">
                    {p.tick}
                  </text>
                )}
                <rect
                  x={PAD.l + band * i}
                  y={PAD.t}
                  width={band}
                  height={ih}
                  fill={hover === i ? "rgba(30,58,110,0.07)" : "transparent"}
                  onMouseEnter={() => setHover(i)}
                  onMouseLeave={() => setHover(null)}
                />
              </g>
            );
          })}
          {points[peak].total > 0 && (
            <text
              x={PAD.l + band * peak + band / 2}
              y={y(points[peak].total) - 6}
              textAnchor="middle"
              fontSize={11}
              fontWeight={700}
              className="fill-ink"
            >
              {shortYen(points[peak].total)}円
            </text>
          )}
        </svg>
        {hp && hover !== null && (
          <Tooltip
            style={
              hover < points.length * 0.6
                ? { left: `calc(${((PAD.l + band * (hover + 1)) / W) * 100}% + 4px)`, top: 8 }
                : { right: `calc(${((W - PAD.l - band * hover) / W) * 100}% + 4px)`, top: 8 }
            }
            title={hp.title}
            rows={[...channels].reverse().map((c) => ({
              channel: c,
              text: hp.byChannel[c] !== undefined ? `${formatQuantity(hp.byChannel[c] as number)}円` : "−",
            }))}
            total={`${formatQuantity(hp.total)}円`}
          />
        )}
      </div>
    </figure>
  );
}

export function Legend({ channels }: { channels: SalesChannel[] }) {
  return (
    <span className="flex flex-wrap gap-3 text-xs">
      {channels.map((c) => (
        <span key={c} className="inline-flex items-center gap-1.5">
          <span className="inline-block size-2.5 rounded-sm" style={{ background: CHANNEL_COLORS[c] }} aria-hidden="true" />
          {SALES_CHANNELS[c]}
        </span>
      ))}
    </span>
  );
}

export function Tooltip({
  style,
  title,
  rows,
  total,
}: {
  style: React.CSSProperties;
  title: string;
  rows: { channel: SalesChannel; text: string }[];
  total: string;
}) {
  return (
    <div
      className="pointer-events-none absolute z-10 min-w-48 rounded-md border border-line-strong bg-surface px-3 py-2 text-xs shadow-md"
      style={style}
    >
      <div className="mb-1 font-bold">{title}</div>
      {rows.map((r) => (
        <div key={r.channel} className="flex justify-between gap-3">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block size-2 rounded-sm" style={{ background: CHANNEL_COLORS[r.channel] }} aria-hidden="true" />
            {SALES_CHANNELS[r.channel]}
          </span>
          <span className="tabular-nums">{r.text}</span>
        </div>
      ))}
      <div className="mt-1 flex justify-between gap-3 border-t border-line pt-1 font-bold">
        <span>合計</span>
        <span className="tabular-nums">{total}</span>
      </div>
    </div>
  );
}
