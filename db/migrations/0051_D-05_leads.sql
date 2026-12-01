-- 0051 D-05 見込み顧客(leads)・フォローの記録(lead_follow_logs)と、custom_quotes.lead_id の参照の制約
-- 設計書: D-05 01 4章・6章・7章(版0.4 最小限の版)、03 EV-01〜EV-06、04 CH-01〜CH-04、00_共通設計 3.2・7.1
-- 0050 の後に1回だけ実行する。
-- 見込み顧客は D-04 の特注の案件から自動で作る(手で作る画面は無い)。

create table public.leads (
  id uuid primary key default gen_random_uuid(),
  -- 団体名(案件に団体名が無いときは、お客様の名前かメールアドレス)
  organization_name text not null check (char_length(organization_name) between 1 and 100),
  -- 同じ団体を見分ける値(CH-01。org:そろえた団体名 / mail:メールアドレス)。空はまとめない
  match_key text check (char_length(match_key) between 5 and 300),
  contact_name text check (char_length(contact_name) <= 100),
  email text check (char_length(email) <= 254),
  phone text check (char_length(phone) <= 20),
  -- 地域(市区町村。担当者が入れる)
  area text check (char_length(area) <= 50),
  -- 見込み度(01 4.1)。点数・A/B/C・内訳([{"label":"…","points":2}])
  score integer not null default 0,
  rank text not null default 'C' check (rank in ('A', 'B', 'C')),
  score_detail jsonb not null default '[]'::jsonb,
  -- 次のフォロー日と、自動で決めたときの元(01 4.2。元が変わったときだけ決め直す)
  next_follow_on date,
  follow_basis text check (char_length(follow_basis) <= 300),
  -- active: 追いかける / dormant: 来年まで休む / closed: 追いかけない
  status text not null default 'active' check (status in ('active', 'dormant', 'closed')),
  memo text check (char_length(memo) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- 自動で作ったときは空
  created_by uuid references public.employees (id),
  updated_by uuid references public.employees (id)
);

-- CH-01・CH-03 同じ団体は1行
create unique index leads_match_key_key on public.leads (match_key) where match_key is not null;
-- 毎朝のフォローのタスク(EV-02)と一覧の並び(EV-03)
create index leads_status_follow_idx on public.leads (status, next_follow_on);

create trigger leads_set_updated_at
before update on public.leads
for each row execute function public.set_updated_at();

alter table public.leads enable row level security;

create table public.lead_follow_logs (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references public.leads (id),
  -- 連絡した日
  followed_on date not null,
  note text not null check (char_length(note) between 1 and 500),
  -- このとき決めた次のフォロー日
  next_follow_on date,
  created_at timestamptz not null default now(),
  created_by uuid references public.employees (id)
);

create index lead_follow_logs_lead_id_idx on public.lead_follow_logs (lead_id, followed_on desc, created_at desc);

alter table public.lead_follow_logs enable row level security;

-- custom_quotes.lead_id(0017 で列だけ作った)に参照の制約を付ける
alter table public.custom_quotes
  add constraint custom_quotes_lead_id_fkey foreign key (lead_id) references public.leads (id) on delete set null;

create index custom_quotes_lead_id_idx on public.custom_quotes (lead_id);
