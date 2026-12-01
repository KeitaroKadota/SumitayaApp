// 在庫の引当・出荷指示・送り状データの決まり(B-02 01 10章 版0.6、04 CH-21〜CH-27)。DBを読まない計算だけのファイル。
// 値はすべて【仮】(00_仮決め一覧 B-02-仮-22〜B-02-仮-31)。ロジデンEX の取り込みの見本が届いたら、ここ(特に SLIP_CSV_COLUMNS)だけを直す。

// ---- 引当の決まり ----

export const SHIPPING_RULES = {
  // 【仮】B-02-仮-23 引当の対象にする注文: 注文日から何日以内の、まだ出荷していない注文か(例外の調べ直しと同じ7日)
  targetDays: 7,
  // 【仮】B-02-仮-24 在庫数がこの値以上の商品は「在庫を管理していない商品」(すみたや様の印。B-01-仮-24)として、いつでも足りるとみなす
  unmanagedStockMin: 999,
  // 一覧の件数
  listLimit: 200,
  // 送り状CSVの品名の文字数(B2クラウドの品名は全角25文字まで)
  itemNameMax: 25,
  // 記事の文字数
  noteMax: 30,
} as const;

export const SHIPMENT_STATUSES = {
  allocated: "出荷待ち",
  short: "在庫不足",
  shipped: "出荷済み",
  cancelled: "引当を解いた",
} as const;
export type ShipmentStatus = keyof typeof SHIPMENT_STATUSES;
export const isShipmentStatus = (v: string): v is ShipmentStatus => Object.hasOwn(SHIPMENT_STATUSES, v);

// ---- 送り状の種類(【仮】B-02-仮-27) ----
// code はヤマト運輸 B2クラウドの「送り状種類」の値(公開の取り込み形式による)。ロジデンEX で違えばここを直す

export const SLIP_TYPES = {
  takkyubin: { label: "宅急便（発払い）", code: "0" },
  collect: { label: "宅急便コレクト（代引）", code: "2" },
  nekopos: { label: "ネコポス", code: "7" },
  compact: { label: "宅急便コンパクト", code: "8" },
  compact_collect: { label: "宅急便コンパクト（代引）", code: "9" },
} as const;
export type SlipType = keyof typeof SLIP_TYPES;
export const isSlipType = (v: string): v is SlipType => Object.hasOwn(SLIP_TYPES, v);

// 受注CSVの元の行(orders.raw_row)から読む列(B-01 11.1 で「使わない」とした列)
export const RAW_SHIPPING_COLUMNS = {
  method: ["配送方法名", "配送方法"],
  carrier: ["配送便名"],
  timeSlot: ["配送時間帯名", "配送時間帯", "お届け時間帯"],
} as const;

// 【仮】B-02-仮-27 送り状の種類を決める言葉
const NEKOPOS_WORDS = ["ネコポス", "ゆうパケット", "メール便", "DM便", "ポスト投函"];
const COMPACT_WORDS = ["コンパクト"];
const COLLECT_WORDS = ["代金引換", "代引"];

const includesAny = (text: string, words: readonly string[]) => words.some((w) => text.includes(w));

// 元の行(1注文が複数行なら最初に値がある行)から列の値を読む
export const rawValue = (rawRows: unknown, names: readonly string[]): string => {
  const rows = Array.isArray(rawRows) ? rawRows : rawRows && typeof rawRows === "object" ? [rawRows] : [];
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    for (const name of names) {
      const v = (row as Record<string, unknown>)[name];
      if (typeof v === "string" && v.trim()) return v.trim();
    }
  }
  return "";
};

// CH-25 送り状の種類: 配送方法(ネコポス・コンパクト)と支払方法(代金引換)から決める。決められなければ宅急便(発払い)
export const decideSlipType = (rawRows: unknown, paymentMethod: string | null): SlipType => {
  const method = `${rawValue(rawRows, RAW_SHIPPING_COLUMNS.method)} ${rawValue(rawRows, RAW_SHIPPING_COLUMNS.carrier)}`;
  const collect = includesAny(paymentMethod ?? "", COLLECT_WORDS);
  if (includesAny(method, NEKOPOS_WORDS) && !collect) return "nekopos";
  if (includesAny(method, COMPACT_WORDS)) return collect ? "compact_collect" : "compact";
  return collect ? "collect" : "takkyubin";
};

// CH-26 配達時間帯のコード(B2クラウドの値: 0812 午前中・1416・1618・1820・1921)。分からなければ null(指定なし)
export const decideTimeCode = (rawRows: unknown): string | null => {
  const text = rawValue(rawRows, RAW_SHIPPING_COLUMNS.timeSlot)
    .normalize("NFKC")
    .replace(/\s/g, "");
  if (!text || /指定なし|指定無し|希望なし/.test(text)) return null;
  if (text.includes("午前")) return "0812";
  const m = /^(\d{1,2})(?:時|:|～|~|-|〜)/.exec(text);
  const start = m ? Number(m[1]) : NaN;
  if (start >= 8 && start <= 12) return "0812";
  const map: Record<number, string> = { 14: "1416", 16: "1618", 18: "1820", 19: "1921" };
  return map[start] ?? null;
};

// ---- 引当の計算(EV-11 手順5。CH-22〜CH-24) ----

export type AllocationItem = { lineNo: number; productId: string | null; productCode: string; quantity: number };

export type StockForAllocation = {
  // 在庫数(CROSS MALL の在庫CSVの値＋B-03 の増減)。在庫の行が無ければ undefined
  quantity: number;
};

export type AllocationDecision = { ok: true } | { ok: false; reason: string };

// 注文の単位で、全部の明細を確保できるかを決める(一部だけの確保はしない)。
// reserved は商品ごとの今の確保済みの数(この関数は変えない。確保できたら呼ぶ側が足す)
export const decideAllocation = (
  items: AllocationItem[],
  stocks: Map<string, StockForAllocation>,
  reserved: Map<string, number>
): AllocationDecision => {
  // CH-22 商品マスタに無い商品
  const unknown = items.filter((i) => !i.productId).map((i) => i.productCode);
  if (unknown.length > 0) return { ok: false, reason: `商品マスタに無い商品があります（${[...new Set(unknown)].join("、")}）` };
  // 同じ商品が2行に分かれていてもまとめて数える
  const need = new Map<string, { code: string; qty: number }>();
  for (const i of items) {
    const cur = need.get(i.productId!);
    need.set(i.productId!, { code: i.productCode, qty: (cur?.qty ?? 0) + i.quantity });
  }
  const shortages: string[] = [];
  for (const [productId, { code, qty }] of need) {
    const stock = stocks.get(productId);
    // CH-23 在庫の記録が無い
    if (!stock) {
      shortages.push(`${code}（在庫の記録がありません）`);
      continue;
    }
    // CH-24 在庫を管理していない商品(999以上)はいつでも足りるとみなす
    if (stock.quantity >= SHIPPING_RULES.unmanagedStockMin) continue;
    const sellable = stock.quantity - (reserved.get(productId) ?? 0);
    if (sellable < qty) shortages.push(`${code}（必要 ${qty}・売れる在庫 ${Math.max(sellable, 0)}）`);
  }
  if (shortages.length > 0) return { ok: false, reason: `在庫が足りません: ${shortages.join("、")}` };
  return { ok: true };
};

// ---- 送り状CSV(【仮】B-02-仮-28〜仮-30) ----

export type SlipOrder = {
  crossmallOrderNo: string;
  shopLabel: string;
  shopOrderNo: string | null;
  slipType: SlipType;
  deliveryTimeCode: string | null;
  requestedDeliveryDate: string | null;
  shipName: string;
  shipPostalCode: string | null;
  shipPrefecture: string | null;
  shipAddress1: string | null;
  shipAddress2: string | null;
  shipPhone: string | null;
  total: number;
  tax: number;
  items: { productCode: string; productName: string; quantity: number }[];
};

export type SlipSender = { name: string; postalCode: string | null; address: string | null; tel: string | null };

const slash = (date: string) => date.replaceAll("-", "/");
const cut = (s: string, n: number) => (s.length > n ? s.slice(0, n) : s);
const isCollect = (t: SlipType) => t === "collect" || t === "compact_collect";

// 列の定義(見出し → 値の作り方)。ヤマト運輸 B2クラウドの「基本レイアウト」の並びを仮に使う。
// ロジデンEX の取り込みの見本が届いたら、見出し・並び・値をここだけで直す
export const SLIP_CSV_COLUMNS: { header: string; value: (o: SlipOrder, s: SlipSender, shipOn: string) => string }[] = [
  { header: "お客様管理番号", value: (o) => o.crossmallOrderNo },
  { header: "送り状種類", value: (o) => SLIP_TYPES[o.slipType].code },
  { header: "クール区分", value: () => "0" },
  { header: "伝票番号", value: () => "" },
  { header: "出荷予定日", value: (_o, _s, shipOn) => slash(shipOn) },
  { header: "お届け予定日", value: (o) => (o.requestedDeliveryDate ? slash(o.requestedDeliveryDate) : "") },
  { header: "配達時間帯", value: (o) => o.deliveryTimeCode ?? "" },
  { header: "お届け先コード", value: () => "" },
  { header: "お届け先電話番号", value: (o) => o.shipPhone ?? "" },
  { header: "お届け先電話番号枝番", value: () => "" },
  { header: "お届け先郵便番号", value: (o) => o.shipPostalCode ?? "" },
  { header: "お届け先住所", value: (o) => `${o.shipPrefecture ?? ""}${o.shipAddress1 ?? ""}` },
  { header: "お届け先アパートマンション名", value: (o) => o.shipAddress2 ?? "" },
  { header: "お届け先会社・部門１", value: () => "" },
  { header: "お届け先会社・部門２", value: () => "" },
  { header: "お届け先名", value: (o) => o.shipName },
  { header: "お届け先名(ｶﾅ)", value: () => "" },
  { header: "敬称", value: () => "様" },
  { header: "ご依頼主コード", value: () => "" },
  { header: "ご依頼主電話番号", value: (_o, s) => s.tel ?? "" },
  { header: "ご依頼主電話番号枝番", value: () => "" },
  { header: "ご依頼主郵便番号", value: (_o, s) => s.postalCode ?? "" },
  { header: "ご依頼主住所", value: (_o, s) => s.address ?? "" },
  { header: "ご依頼主アパートマンション", value: () => "" },
  { header: "ご依頼主名", value: (_o, s) => s.name },
  { header: "ご依頼主名(ｶﾅ)", value: () => "" },
  { header: "品名コード１", value: (o) => o.items[0]?.productCode ?? "" },
  { header: "品名１", value: (o) => cut(o.items[0] ? `${o.items[0].productName}×${o.items[0].quantity}` : "", SHIPPING_RULES.itemNameMax) },
  { header: "品名コード２", value: (o) => o.items[1]?.productCode ?? "" },
  {
    header: "品名２",
    value: (o) =>
      cut(
        o.items.length > 2
          ? `${o.items[1].productName}×${o.items[1].quantity} ほか${o.items.length - 2}点`
          : o.items[1]
            ? `${o.items[1].productName}×${o.items[1].quantity}`
            : "",
        SHIPPING_RULES.itemNameMax
      ),
  },
  { header: "荷扱い１", value: () => "" },
  { header: "荷扱い２", value: () => "" },
  { header: "記事", value: (o) => cut(`${o.shopLabel} ${o.shopOrderNo ?? o.crossmallOrderNo}`, SHIPPING_RULES.noteMax) },
  { header: "コレクト代金引換額（税込）", value: (o) => (isCollect(o.slipType) ? String(o.total) : "") },
  { header: "内消費税額等", value: (o) => (isCollect(o.slipType) ? String(o.tax) : "") },
  { header: "止置き", value: () => "0" },
  { header: "営業所コード", value: () => "" },
  { header: "発行枚数", value: () => "1" },
  { header: "個数口表示フラグ", value: () => "" },
  { header: "請求先顧客コード", value: () => "" },
  { header: "請求先分類コード", value: () => "" },
  { header: "運賃管理番号", value: () => "" },
];

// CH-27 送り状を作れるか(届け先の名前・郵便番号・住所・電話が入っているか)。だめなら理由
export const slipAddressProblem = (o: Pick<SlipOrder, "shipName" | "shipPostalCode" | "shipAddress1" | "shipPhone">): string | null => {
  const missing: string[] = [];
  if (!o.shipName.trim()) missing.push("名前");
  if (!(o.shipPostalCode ?? "").trim()) missing.push("郵便番号");
  if (!(o.shipAddress1 ?? "").trim()) missing.push("住所");
  if (!(o.shipPhone ?? "").trim()) missing.push("電話");
  return missing.length > 0 ? `届け先の${missing.join("・")}がありません` : null;
};

// CSVの文(見出しの行＋1注文1行。値はすべて「"」で囲む。改行は CRLF。BOM は付けない〔Shift_JIS にするため〕)
export const buildSlipCsvText = (orders: SlipOrder[], sender: SlipSender, shipOn: string): string => {
  const cell = (v: string) => `"${v.replace(/[\r\n]+/g, " ").replace(/"/g, '""')}"`;
  const lines = [
    SLIP_CSV_COLUMNS.map((c) => cell(c.header)).join(","),
    ...orders.map((o) => SLIP_CSV_COLUMNS.map((c) => cell(c.value(o, sender, shipOn))).join(",")),
  ];
  return `${lines.join("\r\n")}\r\n`;
};
