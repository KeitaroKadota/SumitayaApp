"use client";

// グラフを置く場所の実際の幅(px)を測る(A-01 G01。2026-12-22)。
// SVG を決まった幅で描いて引き伸ばすと、広い画面で文字まで大きくなるため、実際の幅で描く。
// 測れるまで(サーバーで描くときなど)は fallback の幅を使う。
import { useEffect, useRef, useState } from "react";

export const useChartWidth = (fallback: number) => {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(fallback);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const w = Math.round(entries[0]?.contentRect.width ?? 0);
      if (w > 0) setWidth(w);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return { ref, width };
};
