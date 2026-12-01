-- 0053 B 在庫の引当・出荷指示・送り状データ(shipments・shipment_items)
-- 設計書: B-02 01 10章(版0.6 最小限の版)、02 G03・G04、03 EV-11〜EV-15、04 CH-21〜CH-27、00_共通設計 3.5・7.1
-- 0052 の後に1回だけ実行する(orders・order_items・products・employees を参照する)。
-- このシステムの引当は「出荷待ちの注文で確保した数」を持つだけで、CROSS MALL の在庫(inventory_levels.quantity)は書き換えない。
-- 売れる在庫 = 在庫数 − 確保済み(出荷待ち＋出荷済みで、まだ次の在庫CSVを取り込んでいない分)。

create table public.shipments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete cascade,
  -- allocated: 引当済み(出荷待ち) / short: 在庫が足りず引当できない / shipped: 出荷済み / cancelled: 引当を解いた(履歴として残す)
  status text not null check (status in ('allocated', 'short', 'shipped', 'cancelled')),
  -- 在庫不足などの理由(short のとき)
  short_reason text check (char_length(short_reason) <= 1000),
  -- 送り状の種類(プログラムの定数 SLIP_TYPES のキー。例: takkyubin・collect・nekopos・compact)
  slip_type text not null default 'takkyubin' check (slip_type ~ '^[a-z_]{1,30}$'),
  -- 配達時間帯のコード(例: 0812。空は指定なし)
  delivery_time_code text check (delivery_time_code ~ '^[0-9]{4}$'),
  -- 引当したときの受注の取り込み(受注を取り込み直したら引当をやり直すため)
  order_import_batch_id uuid,
  allocated_at timestamptz,
  -- 送り状CSVを出力した時刻・回数
  csv_exported_at timestamptz,
  csv_export_count integer not null default 0 check (csv_export_count >= 0),
  -- 出荷済みにした時刻・人(CROSS MALL で出荷済みになったのを取り込んで自動で出荷済みにしたときは人が空)
  shipped_at timestamptz,
  shipped_by uuid references public.employees (id),
  -- 引当を解いた時刻・理由
  cancelled_at timestamptz,
  cancel_reason text check (char_length(cancel_reason) <= 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  -- 名前は列 status の check の自動の名前(shipments_status_check)と重ならないようにする
  constraint shipments_status_times_check check (
    (status <> 'shipped' or shipped_at is not null)
    and (status <> 'cancelled' or cancelled_at is not null)
    and (status <> 'allocated' or allocated_at is not null)
  )
);

-- CH-21 1つの注文に、取消していない出荷指示は1件だけ
create unique index shipments_order_key on public.shipments (order_id) where status <> 'cancelled';
create index shipments_status_idx on public.shipments (status, shipped_at);

create trigger shipments_set_updated_at
before update on public.shipments
for each row execute function public.set_updated_at();

create table public.shipment_items (
  id uuid primary key default gen_random_uuid(),
  shipment_id uuid not null references public.shipments (id) on delete cascade,
  -- 受注の明細の順番(order_items.line_no)
  line_no integer not null,
  product_id uuid references public.products (id),
  product_code text not null,
  product_name text not null,
  option_text text,
  -- 出荷する数(＝確保した数。引当は注文の単位で「全部確保できたら確保」)
  quantity integer not null check (quantity between 1 and 99999),
  created_at timestamptz not null default now(),
  unique (shipment_id, line_no)
);

create index shipment_items_product_id_idx on public.shipment_items (product_id);

-- RLS を有効にする。ポリシーは作らない(アプリはサーバーからだけ接続する。00_共通設計 1章)
alter table public.shipments enable row level security;
alter table public.shipment_items enable row level security;
