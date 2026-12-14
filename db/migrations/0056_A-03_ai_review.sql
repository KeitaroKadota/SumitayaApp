-- 0056 A-03 AI(Gemini)による発注の提案の見直し(A-03 01 の 13章。2026-12-14)
-- 0055 の後に1回だけ実行する。
-- 計算で出した提案(replenishment_suggestions)ごとに、AIの判断・理由・見直した時刻を持つ。
-- - AIは数量を決めない。判断は「今週発注(order)・見送り(defer)・減らす(reduce)」の印だけで、提案数(suggested_qty)は変えない。
-- - 新しい予測の回は新しい行を入れるので、3列は空から始まる(前の回の判断は写さない。在庫・売上が変わるため)。
-- - 空(null)は「AI未判定」(まだ見直していない・AIの答えにその商品が無かった)。
-- - 見直しの回の記録(いつ・何件・止まった理由)は analysis_runs.summary の aiReview に入れる(列は足さない)。

alter table public.replenishment_suggestions
  add column ai_decision text constraint replenishment_suggestions_ai_decision_check check (ai_decision in ('order', 'defer', 'reduce')),
  add column ai_reason text constraint replenishment_suggestions_ai_reason_check check (char_length(ai_reason) <= 200),
  add column ai_reviewed_at timestamptz;
