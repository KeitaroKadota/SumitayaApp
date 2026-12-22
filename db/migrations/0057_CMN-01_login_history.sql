-- 0057 CMN-01 ログインの記録(login_history)
-- 設計書: CMN-01 01 の 6.1、02 の G08、03 の 0.5・EV-02・EV-07・EV-13(2026-12-22 追加。角田さん依頼)
-- 0056 の後に1回だけ実行する。
-- ログインを試すたびに1行足す(いつ・どのログインIDで・成功か失敗か・アクセス元のIPアドレス・端末)。パスワードは残さない。
-- 【仮】1年より古い行は、アプリが足すときに消す(00_仮決め一覧 CMN01-仮-20)。

create table public.login_history (
  id uuid primary key default gen_random_uuid(),
  -- 見つかった従業員(ログインIDが無いときは空。従業員を消したら空にする)
  employee_id uuid references public.employees (id) on delete set null,
  -- 入力されたログインID(前後の空白を取り、小文字にしたもの)
  login_id text not null check (char_length(login_id) <= 50),
  -- success: 成功 / reset: 再設定リンクから設定してログイン / wrong_password: パスワード違い /
  -- locked: ロック中 / unknown_id: IDが無い / unavailable: 退職・パスワード未発行
  result text not null check (result in ('success', 'reset', 'wrong_password', 'locked', 'unknown_id', 'unavailable')),
  -- アクセス元のIPアドレス(x-forwarded-for の先頭。無ければ x-real-ip)
  ip text check (char_length(ip) <= 100),
  -- 端末・ブラウザの情報(user-agent)
  user_agent text check (char_length(user_agent) <= 400),
  created_at timestamptz not null default now()
);

create index login_history_created_at_idx on public.login_history (created_at desc);
create index login_history_employee_id_idx on public.login_history (employee_id);

alter table public.login_history enable row level security;
