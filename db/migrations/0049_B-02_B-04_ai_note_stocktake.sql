-- 0049 B-02 AIによる備考の確認(ルール ai_note・orders.note_ai_checked_at)と、B-04 循環棚卸(stocktake_counts)
-- 設計書: B-02 01 9章(0.5)、B-04 01 7.1・10章(0.5)、00_共通設計 7.1
-- 0048 の後に1回だけ実行する。

-- ---- B-02: 例外の理由に ai_note を足す ----
-- (0042 で付けた CHECK は自動の名前なので、名前を調べて外す)
do $$
declare
  c text;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.order_exceptions'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%rule_code%scroll360_only%'
  loop
    execute format('alter table public.order_exceptions drop constraint %I', c);
  end loop;
end $$;

alter table public.order_exceptions
  add constraint order_exceptions_rule_code_check check (
    rule_code in ('scroll360_only', 'custom_order', 'made_to_order', 'maker_order', 'name_print', 'address', 'unpaid', 'bundle', 'ai_note')
  );

-- ---- B-02: 備考を AI で調べた時刻(取り込み直して備考が変わったら空に戻す) ----
alter table public.orders add column note_ai_checked_at timestamptz;

-- ---- B-04: 循環棚卸の対象と数えた結果 ----
create table public.stocktake_counts (
  id uuid primary key default gen_random_uuid(),
  -- その回の週の始まり(月曜日)
  round_start_on date not null,
  product_id uuid not null references public.products (id),
  -- 置き場所(最小限の版は main だけ。B-04 01 10章)
  location_code text not null default 'main' check (location_code ~ '^[a-z0-9_]{1,20}$'),
  -- 選び方の合計点と内訳(B-04 01 5.1)
  score integer not null check (score between 0 and 100),
  score_detail jsonb not null default '{}'::jsonb,
  -- planned: 予定 / matched: 一致 / adjusted: 差あり
  status text not null default 'planned' check (status in ('planned', 'matched', 'adjusted')),
  -- 数えた時点の帳簿の数(inventory_levels.quantity の写し)と、その数を取り込んだ時刻
  book_quantity integer check (book_quantity between -99999 and 99999),
  book_synced_at timestamptz,
  counted_quantity integer check (counted_quantity between 0 and 99999),
  -- 数えた数 − 帳簿の数
  difference integer,
  counted_by uuid references public.employees (id),
  counted_at timestamptz,
  -- 差の記録(B-03 の inventory_movements.id)。B-03 ができるまでは空(参照の制約も付けない。B-04 01 10章)
  movement_id uuid,
  note text check (char_length(note) <= 500),
  -- 発行した CMN-03 のタスク
  task_id uuid references public.tasks (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.employees (id),
  updated_by uuid references public.employees (id),
  constraint stocktake_counts_round_product_key unique (round_start_on, product_id, location_code),
  constraint stocktake_counts_counted_check check (status = 'planned' or (counted_quantity is not null and counted_at is not null))
);

create index stocktake_counts_product_counted_idx on public.stocktake_counts (product_id, counted_at);

create trigger stocktake_counts_set_updated_at
before update on public.stocktake_counts
for each row execute function public.set_updated_at();

-- RLS を有効にする。ポリシーは作らない(アプリはサーバーからだけ接続する。00_共通設計 1章)
alter table public.stocktake_counts enable row level security;
