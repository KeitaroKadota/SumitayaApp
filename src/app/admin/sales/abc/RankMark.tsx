import type { AbcRank } from "@/utils/abc";

// ランクの色(A-02 02 G01 の見直し。A-02-仮-08)。順番のある区分なので、藍の濃い→淡いの1つの色相にする
export const RANK_STYLE: Record<AbcRank, { bg: string; fg: string; name: string; policy: string }> = {
  A: { bg: "#1E3A6E", fg: "#FFFFFF", name: "よく売れる主力", policy: "切らさないことを優先" },
  B: { bg: "#4F6FA8", fg: "#FFFFFF", name: "中くらい", policy: "標準" },
  C: { bg: "#C9D5E8", fg: "#1E3A6E", name: "たまに売れる", policy: "持ちすぎないことを優先" },
};

// ランクの色の印(四角の中に A・B・C)
export function RankMark({ rank, size = 22 }: { rank: AbcRank; size?: number }) {
  const s = RANK_STYLE[rank];
  return (
    <span
      className="inline-flex shrink-0 items-center justify-center rounded-[5px] font-bold"
      style={{ width: size, height: size, background: s.bg, color: s.fg, fontSize: Math.round(size * 0.58) }}
      aria-label={`ランク${rank}`}
    >
      {rank}
    </span>
  );
}
