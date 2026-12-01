-- 0050 A-04 工場への製造指示(production_orders)
-- 設計書: A-04 01 4章・6.1・7章(版0.5 最小限の版)、03 EV-01〜EV-06、04 CH-01〜CH-03、00_共通設計 3.4・7.1
-- 0049 の後に1回だけ実行する。
-- 在庫に入れた数(received_qty)は B-03(完成品の受け入れ)が書く(B-03 はまだ作っていない)。

-- 指示番号(MO-000123 の数字の部分)
create sequence public.production_order_no_seq;

create table public.production_orders (
  id uuid primary key default gen_random_uuid(),
  -- 指示番号(MO-000123 の形)
  order_no text not null unique check (order_no ~ '^MO-[0-9]{6,}$'),
  -- suggestion: A-03 の工場で作る候補 / custom_quote: D-04 の受注した特注 / manual: 手で作る(最小限の版では使わない)
  source text not null check (source in ('suggestion', 'custom_quote', 'manual')),
  -- 元の提案(予測の古い回を消したら空に戻す)・元の特注
  suggestion_id uuid references public.replenishment_suggestions (id) on delete set null,
  custom_quote_id uuid references public.custom_quotes (id),
  -- 定番品の商品(特注で商品マスタに無いときは空)
  product_id uuid references public.products (id),
  -- 品名・仕様(特注は品目・デザイン・生地・サイズの内訳・名入れを写す)
  item_description text not null check (char_length(item_description) between 1 and 2000),
  quantity integer not null check (quantity between 1 and 9999),
  -- 希望の納期
  due_on date not null,
  -- draft: 下書き / issued: 指示済み / completed: 完成 / cancelled: 取消(01 4章)
  status text not null default 'draft' check (status in ('draft', 'issued', 'completed', 'cancelled')),
  -- 在庫に入れた数(B-03 が書く)
  received_qty integer not null default 0 check (received_qty >= 0),
  -- 工場への指示
  instructions text check (char_length(instructions) <= 1000),
  issued_by uuid references public.employees (id),
  issued_at timestamptz,
  completed_by uuid references public.employees (id),
  completed_at timestamptz,
  cancelled_by uuid references public.employees (id),
  cancelled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- 自動で作った下書きは空
  created_by uuid references public.employees (id),
  updated_by uuid references public.employees (id),

  -- 元の種類と元の列を合わせる(提案は予測の回を消すと空になるので、空も許す)
  -- 名前は列 source の check の自動の名前(production_orders_source_check)と重ならないようにする
  constraint production_orders_source_columns_check check (
    (source = 'custom_quote' and custom_quote_id is not null and suggestion_id is null)
    or (source = 'suggestion' and custom_quote_id is null)
    or (source = 'manual' and custom_quote_id is null and suggestion_id is null)
  ),
  constraint production_orders_issued_check check (status = 'draft' or status = 'cancelled' or issued_at is not null),
  constraint production_orders_completed_check check (status <> 'completed' or completed_at is not null),
  constraint production_orders_cancelled_check check (status <> 'cancelled' or cancelled_at is not null)
);

-- CH-01 同じ提案・同じ特注からは1つだけ(取消したものも作り直さない)
create unique index production_orders_suggestion_id_key on public.production_orders (suggestion_id) where suggestion_id is not null;
create unique index production_orders_custom_quote_id_key on public.production_orders (custom_quote_id) where custom_quote_id is not null;

create index production_orders_status_idx on public.production_orders (status, due_on);
create index production_orders_product_id_idx on public.production_orders (product_id, status);
create index production_orders_created_at_idx on public.production_orders (created_at);

create trigger production_orders_set_updated_at
before update on public.production_orders
for each row execute function public.set_updated_at();

-- RLS を有効にする。ポリシーは作らない(アプリはサーバーからだけ接続する。00_共通設計 1章)
alter table public.production_orders enable row level security;
