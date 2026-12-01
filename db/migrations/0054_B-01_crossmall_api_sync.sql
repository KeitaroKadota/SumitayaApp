-- 0054 B-01 CROSS MALL の API の取り込みの状態(crossmall_api_sync)
-- 設計書: B-01 01 9章・12章、03 EV-09・EV-10、04 CH-15〜CH-17、00_共通設計 7.1
-- 0053 の後に1回だけ実行する。API のキーが無い間(未接続)は、この表は読むだけで書かれない。
-- 取り込みの結果(件数・失敗)は今までどおり import_batches(source = 'api')にも残す。ここは「次にどこから取るか」と、
-- 同時に2つ動かさないための印だけを持つ。

create table public.crossmall_api_sync (
  -- orders: 注文(get_order・get_order_detail) / stock: 在庫(get_diff_stock)
  kind text primary key check (kind in ('orders', 'stock')),
  -- 次に取る範囲の始まり(CROSS MALL の更新日時。日本時間 'YYYY-MM-DD HH:MM:SS')。空なら初めての取り込み
  cursor_from text check (cursor_from ~ '^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$'),
  -- 時間の上限で途中で止まったときの、範囲の終わりと続きの位置(取り終えたら空に戻す)
  pending_to text check (pending_to ~ '^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$'),
  resume jsonb,
  -- 取り込み中の印(この時刻まではほかの取り込みを始めない。毎朝の処理と「今すぐ取り込む」が重ならないように)
  locked_until timestamptz,
  last_started_at timestamptz,
  last_succeeded_at timestamptz,
  last_failed_at timestamptz,
  -- 最後の失敗の内容(成功したら空に戻す)
  last_error text check (char_length(last_error) <= 1000),
  -- 最後の結果(件数など)
  last_summary jsonb,
  updated_at timestamptz not null default now()
);

insert into public.crossmall_api_sync (kind) values ('orders'), ('stock');

create trigger crossmall_api_sync_set_updated_at
before update on public.crossmall_api_sync
for each row execute function public.set_updated_at();

alter table public.crossmall_api_sync enable row level security;
