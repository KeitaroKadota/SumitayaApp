// G02 の切替日の結果の文(A-01 04 CH-17。cutoverActions.ts と CutoverPanel.tsx で使う)。
// "use server" のファイルは関数しか書き出せないため、別のファイルに置く。
export const CUTOVER_ERRORS = [
  "切替日を選んでください。",
  "切替日の形が正しくありません。",
  "切替日は今日までの日にしてください。",
  "保存できませんでした。何も変えていません。もう一度お試しください。",
] as const;
