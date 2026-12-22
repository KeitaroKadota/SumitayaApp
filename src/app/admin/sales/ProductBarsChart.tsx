"use client";

// 売上の多い商品 上位10 の横棒グラフ(A-01 G01 の見直し。03 EV-08 手順7)。棒は販路の内訳(税込金額の割合)で色を分ける。
// 行にマウスを乗せると、販路ごとの値と割合を出す。数字は下の表にもある。
import { useState } from "react";
import type { SalesChannel } from "@/utils/csvImport/kinds/salesColumns";
import { formatPercent, formatQuantity } from "@/utils/format";
import { CHANNEL_COLORS, rightRoundedPath, shortYen } from "./salesChart";
import { Tooltip } from "./SalesTrendChart";
import { useChartWidth } from "./useChartWidth";

export type ProductBar = {
  code: string;
  name: string;
  value: number;
  shares: { channel: SalesChannel; ratio: number }[];
};

// 幅は置く場所の実際の幅(px)で描く(文字の大きさを変えないため)。測れるまでは 900
const ROW_H = 30;
const BAR_H = 16;
const PAD = { l: 230, r: 90, t: 4, b: 4 };
const GAP = 2;
// 商品名は長いと切る(全部は乗せたときの見出しと表で見られる)
const NAME_MAX = 18;

export function ProductBarsChart({ rows, unit }: { rows: ProductBar[]; unit: "円" | "点" }) {
  const [hover, setHover] = useState<number | null>(null);
  const { ref, width: W } = useChartWidth(900);
  if (rows.length === 0) return null;

  const H = PAD.t + PAD.b + ROW_H * rows.length;
  const max = Math.max(1, ...rows.map((r) => r.value));
  const iw = W - PAD.l - PAD.r;
  const valueLabel = (v: number) => (unit === "円" ? `${shortYen(v)}円` : `${formatQuantity(v)}点`);
  const hr = hover === null ? null : rows[hover];

  return (
    <div ref={ref} className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} className="block max-w-full" role="img" aria-label="売上の多い商品の上位10と販路の内訳。数字は下の表にあります">
        <line x1={PAD.l} x2={PAD.l} y1={PAD.t} y2={H - PAD.b} stroke="#8A857C" strokeWidth={1} />
        {rows.map((r, i) => {
          const cy = PAD.t + ROW_H * i + ROW_H / 2;
          const top = cy - BAR_H / 2;
          const full = (Math.max(0, r.value) / max) * iw;
          const parts = r.shares.filter((s) => s.ratio > 0);
          let x = PAD.l;
          return (
            <g key={r.code}>
              <text x={PAD.l - 8} y={cy + 4} textAnchor="end" fontSize={12} className="fill-ink">
                {r.name.length > NAME_MAX ? `${r.name.slice(0, NAME_MAX)}…` : r.name}
              </text>
              {parts.map((s, j) => {
                const w = full * s.ratio - (j < parts.length - 1 ? GAP : 0);
                const x0 = x;
                x += full * s.ratio;
                if (w <= 0) return null;
                return j === parts.length - 1 ? (
                  <path key={s.channel} d={rightRoundedPath(x0, top, w, BAR_H)} fill={CHANNEL_COLORS[s.channel]} />
                ) : (
                  <rect key={s.channel} x={x0} y={top} width={w} height={BAR_H} fill={CHANNEL_COLORS[s.channel]} />
                );
              })}
              <text x={PAD.l + full + 6} y={cy + 4} fontSize={11} className="fill-ink-muted">
                {valueLabel(r.value)}
              </text>
              <rect
                x={0}
                y={PAD.t + ROW_H * i}
                width={W}
                height={ROW_H}
                fill={hover === i ? "rgba(30,58,110,0.07)" : "transparent"}
                onMouseEnter={() => setHover(i)}
                onMouseLeave={() => setHover(null)}
              />
            </g>
          );
        })}
      </svg>
      {hr && hover !== null && (
        <Tooltip
          style={{ right: 8, top: `${(Math.min(hover, rows.length - 4) / rows.length) * 100}%` }}
          title={`${hr.code} ${hr.name}`}
          rows={hr.shares
            .filter((s) => s.ratio > 0)
            .map((s) => ({
              channel: s.channel,
              text: `${formatQuantity(Math.round(hr.value * s.ratio))}${unit}（${formatPercent(s.ratio)}）`,
            }))}
          total={`${formatQuantity(hr.value)}${unit}`}
        />
      )}
    </div>
  );
}
