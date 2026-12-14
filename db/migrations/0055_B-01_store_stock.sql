-- 0055 B-01 店舗(POS)の在庫の取り込み(B-01 01 の 13章。2026-12-14)
-- 0054 の後に1回だけ実行する。
-- 店舗の在庫は inventory_levels に location_code = 'store' として入れる(列・制約は変えない。
-- location_code の CHECK '^[a-z0-9_]{1,20}$' は 'store' を受け付ける)。ネット(CROSS MALL)は今までどおり 'main'。
-- ここでは取り込みの記録(import_batches)の種類に 'store_stock'(店舗の在庫CSV)を足すだけ。

-- 0007 で列に付けた名前なしの CHECK(自動の名前)を外して置き換える
alter table public.import_batches drop constraint if exists import_batches_kind_check;
alter table public.import_batches
  add constraint import_batches_kind_check
    check (kind in (
      'sales_pos', 'sales_crossmall', 'crossmall_orders', 'crossmall_stock',
      'products', 'bank_transactions', 'inquiries', 'faq_entries',
      'store_stock'
    ));
