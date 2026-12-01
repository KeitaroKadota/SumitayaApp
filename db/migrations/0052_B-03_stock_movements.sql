-- 0052 B-03 在庫の増減の記録(inventory_movements)
-- 設計書: B-03 01 4.1・6.1・7章(版0.5 最小限の版)、03 EV-01・EV-04・EV-07、04 CH-01〜CH-09、00_共通設計 3.5
-- 0051 の後に1回だけ実行する(products・employees・delivery_slip_lines・return_request_items・production_orders を参照する)。
-- 記録したら、アプリの中の在庫(理論在庫。inventory_levels.quantity)に増減の数を足す(取消したら引く)。
-- 在庫の正は CROSS MALL のまま。次に在庫CSVを取り込むと、CROSS MALL の値で上書きされる(B-03 01 7章)。

create table public.inventory_movements (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products (id),
  -- 置き場所(初回は main だけ。inventory_levels と同じ)
  location_code text not null default 'main' check (location_code ~ '^[a-z0-9_]{1,20}$'),
  -- purchase_receipt 仕入れの入荷(C-02) / production_receipt 工場からの完成品の受け入れ / return_receipt 返品の入荷(売り物に戻せる)
  -- return_damaged 返品のうち売り物に戻せないもの(記録だけ) / stocktake_adjust 棚卸の差(B-04。まだ使わない) / manual_adjust 手での調整
  movement_type text not null check (
    movement_type in ('purchase_receipt', 'production_receipt', 'return_receipt', 'return_damaged', 'stocktake_adjust', 'manual_adjust')
  ),
  -- 増減の数(増えるときは正、減るときは負。return_damaged は 0)
  quantity integer not null check (quantity between -99999 and 99999),
  -- 記録だけの数(return_damaged の戻らなかった数)
  note_quantity integer check (note_quantity between 1 and 99999),
  -- 増減があった日(入荷日・受け入れ日)
  occurred_on date not null,
  -- 元になるもの(delivery_slip: 納品書の明細 / production_order: 製造指示 / return_request_item: 返品する商品の明細 /
  -- stocktake_count: 棚卸の結果 / manual: 手で登録)
  source_type text not null check (source_type in ('delivery_slip', 'production_order', 'return_request_item', 'stocktake_count', 'manual')),
  source_id uuid,
  reason text check (char_length(reason) <= 200),
  -- 理論在庫(inventory_levels)に足したか(在庫の行が無い商品は足さずに記録だけ。取消のときに引くかどうかに使う)
  level_applied boolean not null default false,
  -- 取消(行は消さない)
  cancelled_at timestamptz,
  cancelled_by uuid references public.employees (id),
  cancel_reason text check (char_length(cancel_reason) <= 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- 自動の検収(C-02)は空
  created_by uuid references public.employees (id),
  updated_by uuid references public.employees (id),

  -- CH-02 種類と元の組み合わせ
  constraint inventory_movements_source_check check (
    (movement_type = 'purchase_receipt' and source_type = 'delivery_slip' and source_id is not null)
    or (movement_type = 'production_receipt' and (source_type = 'manual' or (source_type = 'production_order' and source_id is not null)))
    or (movement_type in ('return_receipt', 'return_damaged')
        and (source_type = 'manual' or (source_type = 'return_request_item' and source_id is not null)))
    or (movement_type = 'stocktake_adjust' and source_type = 'stocktake_count' and source_id is not null)
    or (movement_type = 'manual_adjust' and source_type = 'manual' and source_id is null)
  ),
  -- CH-03 数の符号
  -- 名前は列の check の自動の名前(<表>_<列>_check)と重ならないようにする
  constraint inventory_movements_quantity_sign_check check (
    (movement_type in ('purchase_receipt', 'production_receipt', 'return_receipt') and quantity > 0)
    or (movement_type = 'return_damaged' and quantity = 0 and note_quantity is not null)
    or (movement_type in ('stocktake_adjust', 'manual_adjust') and quantity <> 0)
  ),
  -- CH-08 手での調整は理由が必須
  constraint inventory_movements_reason_required_check check (movement_type <> 'manual_adjust' or char_length(coalesce(reason, '')) >= 1),
  constraint inventory_movements_cancel_check check (cancelled_at is null or char_length(coalesce(cancel_reason, '')) >= 1)
);

-- CH-05 同じ元から二重に記録しない(取消していないものの中で。返品の明細は分けて届くことがあるので除く)
create unique index inventory_movements_source_key on public.inventory_movements (source_type, source_id, movement_type)
  where cancelled_at is null and source_id is not null and source_type <> 'return_request_item';

create index inventory_movements_occurred_on_idx on public.inventory_movements (occurred_on desc, created_at desc);
create index inventory_movements_product_id_idx on public.inventory_movements (product_id, occurred_on);
create index inventory_movements_source_idx on public.inventory_movements (source_type, source_id);

create trigger inventory_movements_set_updated_at
before update on public.inventory_movements
for each row execute function public.set_updated_at();

-- RLS を有効にする。ポリシーは作らない(アプリはサーバーからだけ接続する。00_共通設計 1章)
alter table public.inventory_movements enable row level security;

-- C-02 の検収で作った在庫の記録(0043・0046 で外部キーを付けずにおいた列)
alter table public.delivery_slip_lines
  add constraint delivery_slip_lines_movement_id_fkey
    foreign key (movement_id) references public.inventory_movements (id);

-- D-06 返品する商品: 入荷した日時(B-03 が書く。入荷済みの数 received_qty は 0019 で作ってある)
alter table public.return_request_items
  add column received_at timestamptz;
