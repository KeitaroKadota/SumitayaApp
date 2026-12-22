import { canAccess, type FeatureKey, type Role } from "@/utils/permissions";

// 管理画面の左メニュー(CMN-01 G05、00_画面共通ルール 5.2)。権限のある項目だけを出す。
// 各機能のページを作ったら、ここに1行足す(ページが無いうちは足さない。リンク切れを出さないため)。
// 例: { group: "マスタ", href: "/admin/employees", label: "従業員", feature: "employees" }

// feature を並びで書いたときは、どれか1つでも使えれば出す(B-01 の在庫の一覧は orders か inventory)
// badge: 件数のバッジを出す項目(数は layout が src/utils/adminCounts.ts で求めて渡す。00_画面共通ルール 5.2)。
// 管理画面のトップの「確認が必要なこと」のカードと同じ6つ(CMN-01 G05。2026-11-25)
export const ADMIN_COUNT_KEYS = [
  "inquiries_open",
  "exceptions_open",
  "receiving_review",
  "payables_review",
  "deposits_unmatched",
  "attendance_alerts",
] as const;
export type AdminMenuBadge = (typeof ADMIN_COUNT_KEYS)[number];
export type AdminMenuItem = {
  group: AdminMenuGroup;
  href: string;
  label: string;
  feature: FeatureKey | FeatureKey[];
  badge?: AdminMenuBadge;
};

// 区切りの並び(G05 の左メニューの順)。
// 【仮】「タスク」の区切りは CMN-01 の G05 に無いので、先頭に置いた(00_仮決め一覧 CMN03-仮-15)
export const ADMIN_MENU_GROUPS = [
  "タスク",
  // A〜E の順(2026-11-16 角田さん): A 売上・発注／B 受注・在庫／C 仕入・検収／D 問い合わせ／E 請求・支払・勤怠・給与・経費
  "売上・発注",
  "受注・在庫",
  "仕入・検収",
  "問い合わせ",
  "請求・支払",
  "勤怠・給与",
  "経費",
  "マスタ",
] as const;
export type AdminMenuGroup = (typeof ADMIN_MENU_GROUPS)[number];

// 区切りの見出しの左に出す、事業計画書のエージェントの記号(CMN-01 G05。2026-11-25)。無い区切りは記号を出さない
export const ADMIN_MENU_GROUP_MARKS: Partial<Record<AdminMenuGroup, string>> = {
  "売上・発注": "A",
  "受注・在庫": "B",
  "仕入・検収": "C",
  "問い合わせ": "D",
  "請求・支払": "E",
  "勤怠・給与": "E",
  "経費": "E",
};

// 区切りの見出しを出さず、項目をそのまま並べる区切り(「ホーム」の下の「全員のタスク」)
export const FLAT_MENU_GROUPS: readonly AdminMenuGroup[] = ["タスク"];

const ADMIN_MENU_ITEMS: AdminMenuItem[] = [
  // CMN-03 タスク・通知(02 の G03)
  { group: "タスク", href: "/admin/tasks", label: "全員のタスク", feature: "tasks_admin" },
  // D-01 問い合わせの取り込み・分類(02 の G01)
  { group: "問い合わせ", href: "/admin/inquiries", label: "問い合わせ", feature: "inquiries", badge: "inquiries_open" },
  // D-02 在庫照会への回答(02 の G02。返信のひな形は D-03・D-04・D-06 の分もここで管理する)
  { group: "問い合わせ", href: "/admin/inquiries/templates", label: "返信のひな形", feature: "inquiry_settings" },
  // D-03 よくある質問への回答(02 の G02)
  { group: "問い合わせ", href: "/admin/inquiries/faq", label: "よくある質問", feature: "inquiry_settings" },
  // D-04 特注の仕様確認・概算見積(02 の G02・G04)
  { group: "問い合わせ", href: "/admin/inquiries/custom", label: "特注", feature: "inquiries" },
  { group: "問い合わせ", href: "/admin/inquiries/price-items", label: "単価表", feature: "inquiry_settings" },
  // D-05 見込み顧客の管理(02 の G01。最小限の版)
  { group: "問い合わせ", href: "/admin/inquiries/leads", label: "見込み顧客", feature: "inquiries" },
  // D-06 返品依頼への回答(02 の G02。「問い合わせ ＞ 返品」)
  { group: "問い合わせ", href: "/admin/inquiries/returns", label: "返品", feature: "inquiries" },
  // B-01 CROSS MALL からの受注・在庫の取り込み(02 の G01・G05)
  { group: "受注・在庫", href: "/admin/orders", label: "受注", feature: "orders" },
  // B-02 例外注文の抽出(02 の G01)
  { group: "受注・在庫", href: "/admin/orders/exceptions", label: "例外注文", feature: "orders", badge: "exceptions_open" },
  // B-02 在庫の引当・出荷指示・送り状データ(02 の G03。版0.6 最小限の版)
  { group: "受注・在庫", href: "/admin/orders/shipping", label: "出荷指示", feature: "orders" },
  { group: "受注・在庫", href: "/admin/inventory", label: "在庫", feature: ["orders", "inventory"] },
  // B-01 店舗(POS)の在庫CSVの取り込み(02 の G06。01 13章。2026-12-14)
  { group: "受注・在庫", href: "/admin/inventory/store-import", label: "店舗の在庫の取り込み", feature: "inventory" },
  // B-03 在庫の増減(02 の G02。最小限の版)
  { group: "受注・在庫", href: "/admin/inventory/movements", label: "在庫の増減", feature: "inventory" },
  // B-04 循環棚卸(02 の G01。最小限の版。01 10章)
  { group: "受注・在庫", href: "/admin/stocktake", label: "循環棚卸", feature: "inventory" },
  // A-01 売上データの取り込み・A-02 ABC分析・A-03 需要予測・発注の提案・A-05 在庫指標(各 02 の画面一覧)
  { group: "売上・発注", href: "/admin/sales", label: "売上", feature: "sales" },
  { group: "売上・発注", href: "/admin/sales/import", label: "売上の取り込み", feature: "sales" },
  { group: "売上・発注", href: "/admin/sales/abc", label: "ABC分析", feature: "sales" },
  { group: "売上・発注", href: "/admin/forecast", label: "予測と発注の提案", feature: "sales" },
  { group: "売上・発注", href: "/admin/purchase-orders", label: "発注", feature: "sales" },
  { group: "売上・発注", href: "/admin/forecast/festivals", label: "祭礼カレンダー", feature: "sales" },
  { group: "売上・発注", href: "/admin/sales/dashboard", label: "在庫の指標", feature: "sales" },
  // A-04 工場への製造指示(02 の G01。最小限の版)
  { group: "売上・発注", href: "/admin/production", label: "製造指示", feature: "production" },
  // C-01 納品書の読み取り(02 の G01・G04)
  { group: "仕入・検収", href: "/admin/purchasing/slips", label: "納品書", feature: "purchasing" },
  { group: "仕入・検収", href: "/admin/purchasing/item-codes", label: "品番の対応表", feature: "purchasing" },
  // C-02 発注との照合・検収(02 の G01)
  { group: "仕入・検収", href: "/admin/purchasing/receiving", label: "検収", feature: "purchasing", badge: "receiving_review" },
  // E-04 受け取った請求書の読み取り・支払予定(02 の画面一覧。「受け取った請求書」には確認待ちの件数を出す)
  { group: "請求・支払", href: "/admin/payables", label: "受け取った請求書", feature: "payables", badge: "payables_review" },
  { group: "請求・支払", href: "/admin/payables/schedule", label: "支払予定", feature: "payables" },
  // E-05 請求書の作成・発行(02 の画面一覧。「請求・支払 ＞ 請求書の発行」)
  { group: "請求・支払", href: "/admin/invoices", label: "請求書の発行", feature: "receivables" },
  // E-06 入金消込(02 の画面一覧。「請求・支払 ＞ 入金消込」。未消込の入金の件数を出す)
  { group: "請求・支払", href: "/admin/deposits", label: "入金消込", feature: "receivables", badge: "deposits_unmatched" },
  // E-02 勤怠チェック・シフトとの突合(02 の画面一覧)
  { group: "勤怠・給与", href: "/admin/attendance", label: "勤怠の一覧", feature: "attendance_admin" },
  { group: "勤怠・給与", href: "/admin/attendance/shifts", label: "シフト", feature: "attendance_admin" },
  { group: "勤怠・給与", href: "/admin/attendance/alerts", label: "勤怠の異常", feature: "attendance_admin", badge: "attendance_alerts" },
  // E-03 給与CSVの出力(02 の G01)
  { group: "勤怠・給与", href: "/admin/payroll", label: "給与CSV", feature: "payroll" },
  // E-07 経費精算(02 の画面一覧。「経費 ＞ 一覧」。0.4 で承認待ちの件数は外した)
  { group: "経費", href: "/admin/expenses", label: "一覧", feature: "expenses_admin" },
  // CMN-02 マスタ管理(02 の画面一覧)
  { group: "マスタ", href: "/admin/employees", label: "従業員", feature: "employees" },
  { group: "マスタ", href: "/admin/products", label: "商品", feature: "products" },
  { group: "マスタ", href: "/admin/suppliers", label: "仕入先", feature: "suppliers" },
  { group: "マスタ", href: "/admin/customers", label: "取引先", feature: "customers" },
  { group: "マスタ", href: "/admin/holidays", label: "祝日・休業日", feature: "holidays" },
  // CMN-01 ログインの記録(02 の G08。2026-12-22 追加。社長だけ)
  { group: "マスタ", href: "/admin/login-history", label: "ログインの記録", feature: "accounts" },
];

// 本人が使える項目だけを、区切りの順に並べて返す(CH-12)
export const visibleAdminMenu = (roles: readonly Role[]): { group: AdminMenuGroup; items: AdminMenuItem[] }[] =>
  ADMIN_MENU_GROUPS.map((group) => ({
    group,
    items: ADMIN_MENU_ITEMS.filter(
      (item) =>
        item.group === group &&
        (Array.isArray(item.feature) ? item.feature : [item.feature]).some((f) => canAccess(roles, f))
    ),
  })).filter((g) => g.items.length > 0);
