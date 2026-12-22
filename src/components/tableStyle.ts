// 管理画面の表の見た目(00_画面共通ルール 5.4 の 9。2026-12-22)
// 10行分の高さで中をスクロール(見出しの行は残す)・見出しの行は淡い藍・1行おきに薄い灰色
export const TABLE_SCROLL_BOX = "max-h-[408px] overflow-auto rounded-lg border border-line bg-surface";
export const TABLE_HEAD_CELL = "sticky top-0 z-[1] border-b border-[#C9D5E8] bg-primary-soft px-3 py-2 text-primary";
export const TABLE_BODY_ROW = "border-b border-line last:border-b-0 even:bg-[#F4F4F3]";
// 記録など脇のカードの表は6行分の高さ(1行 約37px × 見出し＋6行。2026-12-22 角田さん)
export const TABLE_SCROLL_BOX_SHORT = "max-h-[262px] overflow-auto rounded-lg border border-line bg-surface";
