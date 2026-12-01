// CROSS MALL の WebAPI の応答(XML) → 整えた注文・在庫(B-01 01 9章・12章、04 CH-16・CH-17)。
// CSV の列の対応表(csvMapping.ts)と同じ役目を API で持つファイル。DBを読まない計算だけ(Node で単体で試せる)。
// 使う API: get_order(注文伝票)・get_order_detail(注文の明細)・get_diff_stock(在庫の差分)。項目名は仕様書 Ver.2.2.47 のもの。
import { hasNamePrintKeyword } from "@/utils/orderExceptionRules";
import { normalizeProductCode } from "@/utils/productRules";
import { toHalfWidth } from "@/utils/textNormalize";
import { CANCEL_STATUS_KEYWORDS, DEFAULT_LOCATION_CODE } from "./csvMapping";
import {
  MAX_AMOUNT,
  MAX_LENGTHS,
  MAX_QUANTITY,
  normalizeEmail,
  parseJstDateTime,
  phoneDigits,
  toPostalCode,
  toShop,
  type ParsedOrderEntry,
} from "./csvSource";
import type { NormalizedOrder, NormalizedOrderItem, NormalizedStock } from "./types";

// ---- XML ----

export type CrossmallXmlResult = {
  // GetStatus・UpdStatus の値(success / error)
  status: string;
  message: string;
  // ResultSet の TotalResult(無ければ null)
  total: number | null;
  // Result ごとの「項目名 → 値」(値は前後の空白を取る)
  results: Record<string, string>[];
};

const decodeEntities = (value: string): string =>
  value.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (_, ent: string) => {
    if (ent[0] === "#") {
      const code = ent[1] === "x" || ent[1] === "X" ? parseInt(ent.slice(2), 16) : parseInt(ent.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
    }
    return { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" }[ent] ?? "";
  });

// 要素の中身(CDATA はそのまま、それ以外は文字参照を戻す)
const textOf = (inner: string): string => {
  const cdata = inner.match(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/);
  return (cdata ? cdata[1] : decodeEntities(inner)).trim();
};

// CROSS MALL の応答は「ResultSet > ResultStatus ＋ Result の並び」で、Result の中は入れ子の無い項目だけの形。
// その形だけを読む小さな読み取り(XML の部品を入れないため)。読めなければ null
export const parseCrossmallXml = (xml: string): CrossmallXmlResult | null => {
  const status = xml.match(/<(Get|Upd)Status>([\s\S]*?)<\/\1Status>/);
  if (!status) return null;
  const message = xml.match(/<Message>([\s\S]*?)<\/Message>/);
  const total = xml.match(/<ResultSet\b[^>]*\bTotalResult\s*=\s*["'](\d+)["']/);
  const results: Record<string, string>[] = [];
  for (const m of xml.matchAll(/<Result(?:\s[^>]*)?>([\s\S]*?)<\/Result>/g)) {
    const record: Record<string, string> = {};
    for (const f of m[1].matchAll(/<([A-Za-z_][\w.-]*)(?:\s[^>]*?)?(?:\/>|>([\s\S]*?)<\/\1>)/g)) {
      record[f[1]] = f[2] === undefined ? "" : textOf(f[2]);
    }
    results.push(record);
  }
  return {
    status: textOf(status[2]).toLowerCase(),
    message: message ? textOf(message[1]) : "",
    total: total ? Number(total[1]) : null,
    results,
  };
};

// ---- 日時 ----

// CROSS MALL に渡す日時の形(日本時間 "YYYY-MM-DD HH:MM:SS")
export const toCrossmallDateTime = (d: Date): string =>
  d.toLocaleString("sv-SE", { timeZone: "Asia/Tokyo", hour12: false }).replace("T", " ").slice(0, 19);

// "YYYY-MM-DD HH:MM:SS"(日本時間)を Date に。読めなければ null
export const fromCrossmallDateTime = (value: string): Date | null => parseJstDateTime(value);

// ---- 注文(get_order ＋ get_order_detail) ----

const PREFECTURES = [
  "北海道", "青森県", "岩手県", "宮城県", "秋田県", "山形県", "福島県", "茨城県", "栃木県", "群馬県", "埼玉県", "千葉県",
  "東京都", "神奈川県", "新潟県", "富山県", "石川県", "福井県", "山梨県", "長野県", "岐阜県", "静岡県", "愛知県", "三重県",
  "滋賀県", "京都府", "大阪府", "兵庫県", "奈良県", "和歌山県", "鳥取県", "島根県", "岡山県", "広島県", "山口県", "徳島県",
  "香川県", "愛媛県", "高知県", "福岡県", "佐賀県", "長崎県", "熊本県", "大分県", "宮崎県", "鹿児島県", "沖縄県",
];

// 届け先住所１の先頭の都道府県を分ける(API は都道府県の項目が無いため。B-01-仮-31)
export const splitPrefecture = (address: string): { prefecture: string | null; rest: string } => {
  const s = address.trim();
  const p = PREFECTURES.find((name) => s.startsWith(name));
  return p ? { prefecture: p, rest: s.slice(p.length).trim() } : { prefecture: null, rest: s };
};

const orNull = (value: string | undefined): string | null => {
  const s = (value ?? "").trim();
  return s === "" ? null : s;
};

// 整数(空は 0)。読めない・範囲外は null
const toInt = (value: string | undefined, min: number, max: number): number | null => {
  const s = toHalfWidth(value ?? "").replace(/[,\s]/g, "");
  if (s === "") return 0;
  if (!/^-?\d+$/.test(s)) return null;
  const n = Number(s);
  return n >= min && n <= max ? n : null;
};

// 日付(YYYY-MM-DD・YYYY/MM/DD)。空・読めなければ null
const toDate = (value: string | undefined): string | null => {
  const m = toHalfWidth(value ?? "").trim().match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (!m) return null;
  const date = `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  return Number.isNaN(new Date(`${date}T00:00:00+09:00`).getTime()) || date.startsWith("0000") ? null : date;
};

const includesAny = (value: string, keywords: readonly string[]): boolean => {
  const v = toHalfWidth(value).toLowerCase();
  return keywords.some((k) => v.includes(toHalfWidth(k).toLowerCase()));
};

// 元の値として残す項目(空の項目は落とす。raw_row の大きさを抑えるため)
const compact = (record: Record<string, string>): Record<string, string> =>
  Object.fromEntries(Object.entries(record).filter(([, v]) => v !== ""));

// SKUコード = 商品コード＋属性１コード＋属性２コード(在庫CSVの SKUコードと同じ作り。B-01 01 11.1)。
// 諸口(商品マスタに無い明細)は諸口商品コード
export const skuCodeOf = (record: Record<string, string>, itemCodeKey: "item_code" | "item_cd" = "item_code"): string => {
  const sku = normalizeProductCode(record.item_sku_code ?? "");
  if (sku) return sku;
  const itemCode = (record[itemCodeKey] ?? "").trim();
  if (!itemCode) return normalizeProductCode(record.free_item_code ?? "");
  return normalizeProductCode(`${itemCode}${(record.attribute1_code ?? "").trim()}${(record.attribute2_code ?? "").trim()}`);
};

// 明細の選択項目: 属性１名・属性２名(CSV と同じ。B-01-仮-26)＋商品の選択肢(「ラベル:値」。名入れの文字が入るため)
const optionTextOf = (d: Record<string, string>): string | null => {
  const parts = [d.attribute1_name, d.attribute2_name].map((v) => (v ?? "").trim()).filter(Boolean);
  for (let i = 1; i <= 20; i += 1) {
    const value = (d[`item_option${i}`] ?? "").trim();
    if (!value) continue;
    const label = (d[`item_option${i}_label`] ?? "").trim();
    parts.push(label ? `${label}:${value}` : value);
  }
  return parts.length > 0 ? parts.join(" ") : null;
};

// 注文1件(注文伝票＋明細) → 整えた注文。CSV の parseOrderCsv の1注文分と同じ形(ParsedOrderEntry)で返す。
// seq は取得した順番(1から)。エラーがあれば order は null(その注文は登録しない)
export const toOrderEntry = (header: Record<string, string>, details: Record<string, string>[], seq: number): ParsedOrderEntry => {
  const errors: string[] = [];
  const warnings: string[] = [];
  const crossmallOrderNo = (header.order_number ?? "").trim();
  if (!crossmallOrderNo) errors.push("管理番号がありません");

  // 注文日時(yyyy/mm/dd hh:mm:ss)。読めなければエラー
  const orderedAt = parseJstDateTime(header.order_date ?? "");
  if (!orderedAt) errors.push(header.order_date ? "注文日時の形が正しくありません" : "注文日時がありません");

  // 販路(CSV と同じ店舗名の決まり。CH-05)
  const shopName = (header.shop_name ?? "").trim();
  const shop = toShop(shopName);
  if (!shop) warnings.push(shopName ? `販路「${shopName}」が分からないため「その他」にしました` : "販路が分からないため「その他」にしました");

  // 金額
  const amount = (key: string, label: string): number => {
    const n = toInt(header[key], -MAX_AMOUNT, MAX_AMOUNT);
    if (n === null) {
      errors.push(`${label}が整数ではありません`);
      return 0;
    }
    return n;
  };
  const subtotal = amount("subtotal_price", "小計");
  const shippingFee = amount("carriage_price", "送料");
  const point = amount("point", "ポイント");
  const coupon = amount("coupon", "クーポン");
  const tax = amount("tax_price", "消費税");
  const total = amount("total_price", "合計");

  // 状態・キャンセル(cancel_flag 2:キャンセル。処理フェーズに「キャンセル」が入っていてもキャンセル。B-01-仮-30)
  const phase = (header.phase_name ?? "").trim();
  const isCancelled = (header.cancel_flag ?? "").trim() === "2" || (phase !== "" && includesAny(phase, CANCEL_STATUS_KEYWORDS));

  // 届け先(住所１の先頭の都道府県を分ける)
  const ship = splitPrefecture(header.ship_address1 ?? "");
  // 備考: 備考(order_memo)と配送備考(delivery_memo)をつなぐ(B-01-仮-32)
  const note = [header.order_memo, header.delivery_memo].map((v) => (v ?? "").trim()).filter(Boolean).join("\n");
  const customerPhone = orNull(header.client_tel);

  // 明細(行Noの順)
  const items: NormalizedOrderItem[] = [];
  const sorted = [...details].sort((a, b) => Number(a.line_no) - Number(b.line_no));
  sorted.forEach((d, i) => {
    const label = sorted.length > 1 ? `明細${i + 1}: ` : "";
    const productCode = skuCodeOf(d);
    if (!productCode) errors.push(`${label}商品コードがありません`);
    const quantity = toInt(d.amount, 1, MAX_QUANTITY);
    if (quantity === null || quantity === 0) errors.push(`${label}数量は1〜${MAX_QUANTITY}の整数にしてください`);
    const unitPrice = toInt(d.unit_price, -MAX_AMOUNT, MAX_AMOUNT);
    if (unitPrice === null) errors.push(`${label}単価が整数ではありません`);
    const lineAmount = toInt(d.amount_price, -MAX_AMOUNT, MAX_AMOUNT);
    if (lineAmount === null) errors.push(`${label}金額が整数ではありません`);
    if (!productCode || !quantity || unitPrice === null || lineAmount === null) return;
    const optionText = optionTextOf(d);
    const hasCustomization = optionText !== null && hasNamePrintKeyword(optionText);
    items.push({
      lineNo: i + 1,
      productCode,
      productName: (d.item_name ?? "").trim(),
      optionText,
      hasCustomization,
      customizationText: hasCustomization ? optionText : null,
      quantity,
      unitPrice,
      amount: (d.amount_price ?? "").trim() === "" ? unitPrice * quantity : lineAmount,
    });
  });
  if (details.length === 0) warnings.push("明細がありません");

  const order: NormalizedOrder = {
    crossmallOrderNo,
    shop: shop ?? "other",
    shopOrderNo: orNull(header.order_code),
    orderedAt: orderedAt ?? new Date(0),
    crossmallStatus: phase === "" ? null : phase,
    isCancelled,
    shippedOn: toDate(header.delivery_date),
    customerName: (header.client_name ?? "").trim(),
    customerKana: (header.client_kana ?? "").trim(),
    customerEmail: normalizeEmail(header.client_mail ?? ""),
    customerPhone,
    customerPhoneDigits: customerPhone ? phoneDigits(customerPhone) : null,
    shipName: (header.ship_name ?? "").trim(),
    shipPostalCode: toPostalCode(header.ship_zip ?? ""),
    shipPrefecture: ship.prefecture,
    shipAddress1: ship.rest === "" ? null : ship.rest,
    shipAddress2: orNull(header.ship_address2),
    shipPhone: orNull(header.ship_tel),
    paymentMethod: orNull(header.payment_name),
    // API に支払状況の項目は無い(B-02 の「未決済」は当たらない。CSV の今の見本と同じ)
    paymentStatus: "unknown",
    requestedDeliveryDate: toDate(header.delivery_req_date),
    customerNote: note === "" ? null : note,
    subtotal,
    shippingFee,
    // 値引き = ポイント＋クーポン
    discount: Math.min(MAX_AMOUNT, Math.abs(point) + Math.abs(coupon)),
    tax,
    total,
    items,
    // 元の値: 1つ目が注文伝票、2つ目から明細(空の項目は落とす)
    rawRows: [compact(header), ...sorted.map(compact)],
  };

  // 文字の長さ(CSV と同じ上限・DB の CHECK と同じ値。B-01-仮-13)
  const lengths: [keyof typeof MAX_LENGTHS, string | null][] = [
    ["crossmallOrderNo", order.crossmallOrderNo],
    ["shopOrderNo", order.shopOrderNo],
    ["crossmallStatus", order.crossmallStatus],
    ["customerName", order.customerName],
    ["customerKana", order.customerKana],
    ["customerEmail", order.customerEmail],
    ["customerPhone", order.customerPhone],
    ["shipName", order.shipName],
    ["shipPrefecture", order.shipPrefecture],
    ["shipAddress1", order.shipAddress1],
    ["shipAddress2", order.shipAddress2],
    ["shipPhone", order.shipPhone],
    ["paymentMethod", order.paymentMethod],
    ["customerNote", order.customerNote],
    ...items.flatMap((it): [keyof typeof MAX_LENGTHS, string | null][] => [
      ["productCode", it.productCode],
      ["productName", it.productName],
      ["optionText", it.optionText],
      ["customization", it.customizationText],
    ]),
  ];
  for (const [field, value] of lengths) {
    const max = MAX_LENGTHS[field];
    if (max !== undefined && value !== null && value.length > max) errors.push(`${field} が長すぎます（${max}文字まで）`);
  }
  if (order.shipPostalCode && order.shipPostalCode.length > 20) errors.push("郵便番号が長すぎます（20文字まで）");

  const uniqueErrors = [...new Set(errors)];
  return {
    lines: [seq],
    crossmallOrderNo,
    order: uniqueErrors.length > 0 ? null : order,
    errors: uniqueErrors,
    warnings: [...new Set(warnings)],
  };
};

// ---- 在庫(get_diff_stock) ----

export type ApiStockRow = {
  productCode: string;
  // CROSS MALL の在庫の更新日時(日本時間 "YYYY-MM-DD HH:MM:SS")
  updatedAt: string;
  // 商品コード(次のページを取るときの位置に使う)
  itemCode: string;
  stock: NormalizedStock | null;
  errors: string[];
};

// 在庫の差分の1行 → 整えた在庫。在庫数の範囲は CSV と同じ(-99999〜99999。マイナスは「在庫なし」の印。B-01-仮-24)
export const toStockRow = (r: Record<string, string>): ApiStockRow => {
  const errors: string[] = [];
  const productCode = skuCodeOf(r, "item_cd");
  if (!productCode) errors.push("商品コードがありません");
  const quantityText = (r.stock ?? "").trim();
  const quantity = quantityText === "" ? null : toInt(quantityText, -MAX_QUANTITY, MAX_QUANTITY);
  if (quantity === null) errors.push(quantityText === "" ? "在庫数がありません" : `在庫数は${-MAX_QUANTITY}〜${MAX_QUANTITY}の整数にしてください`);
  return {
    productCode,
    updatedAt: (r.updated_at ?? "").trim(),
    itemCode: (r.item_cd ?? r.item_code ?? "").trim(),
    errors,
    stock:
      errors.length > 0 || quantity === null
        ? null
        : {
            productCode,
            locationCode: DEFAULT_LOCATION_CODE,
            quantity,
            // API の在庫は在庫数だけ(引当の数は無い。引き当て可能な数は B-02 の確保済みを引いて出す)
            allocatedQuantity: null,
            availableQuantity: null,
          },
  };
};
