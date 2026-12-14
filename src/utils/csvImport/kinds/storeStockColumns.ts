// 店舗(POS)の在庫CSVの「列の対応表」と定数(B-01 01 の 13.3、04 CH-18)。DBを読まない定数だけのファイル。
// 【仮】列名はすべて仮(00_仮決め一覧 B-01-仮-36、B-01-未-15)。POS(東芝テック＋Fubic SI CONPHAS)の在庫CSVの見本が届いたら、
// このファイルだけを直す(右側の候補の並びに実際の列名を入れる)。候補はどれか1つが見出しにあればよい(前にある候補を優先)。
import type { AliasSource } from "@/utils/masterRules";

// 店舗の在庫の置き場所(inventory_levels.location_code。ネット〔CROSS MALL〕は "main"。B-01-仮-35)
export const STORE_LOCATION_CODE = "store";

// 読み替えの表(product_code_aliases)の取り込み元。POS の売上の取り込み(A-01 の sales_pos)と同じ「レジ」(B-01-仮-37)
export const STORE_STOCK_ALIAS_SOURCE: AliasSource = "pos";

export type StoreStockField = "productCode" | "quantity" | "productName";

// 列の対応表(項目 → 列名の候補)
export const STORE_STOCK_COLUMNS: Record<StoreStockField, readonly string[]> = {
  productCode: ["商品コード", "JANコード", "JAN", "品番", "コード"],
  quantity: ["在庫数", "現在庫", "在庫", "数量"],
  // 任意。確認の画面に出すだけで保存しない
  productName: ["商品名"],
};

// 必須の項目(CH-18)
export const STORE_STOCK_REQUIRED: { field: StoreStockField; label: string }[] = [
  { field: "productCode", label: "商品コード" },
  { field: "quantity", label: "在庫数" },
];

// 在庫数の範囲(inventory_levels.quantity の CHECK と同じ)
export const STORE_STOCK_MAX_QUANTITY = 99_999;
