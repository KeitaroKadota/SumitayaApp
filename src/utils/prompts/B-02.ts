// B-02 お客様の備考の確認の指示文と答えの形(B-02 01 9.2。0.5 補助金対応)。
// AIは「備考を読んで、出荷の前に人が確かめるべきことがあるか」を見分けるだけ。注文番号・名前・住所は渡さない(番号は通し番号)。
// 【仮】実際の注文の備考を見て言い回しを調整する(00_仮決め一覧 B-02-仮-20)。
import type { AiSchema } from "@/utils/aiSchema";
import { quoteCustomerText } from "@/utils/prompts/common";

// 確認の種類(理由の文の頭に付ける)
export const NOTE_CHECK_CATEGORIES = {
  name_print: "名入れ・加工",
  bundle: "同梱",
  delivery: "配送・日時",
  change_cancel: "変更・キャンセル",
  other: "そのほか",
} as const;
export type NoteCheckCategory = keyof typeof NOTE_CHECK_CATEGORIES;

export const NOTE_CHECK_INSTRUCTION = [
  "今回は問い合わせではなく、ネットショップの注文に付いた「お客様の備考」を読みます。備考は番号付きで複数あります。",
  "備考ごとに、出荷の前に店の人が確かめるべきことがあるかを判断してください。",
  "確かめるべきことの例: 名入れ・刺繍・加工の指示や相談、別の注文との同梱やまとめての発送、配送日時・届け先・のしなどの特別な依頼、注文内容の変更・キャンセル・取り消しの希望、商品やサイズの質問、急ぎの依頼。",
  "確かめなくてよい例: お礼やあいさつだけ、「よろしくお願いします」だけ、特に依頼のない文。",
  "needs_check は確かめるべきことがあれば true、なければ false にしてください。",
  "category は、needs_check が true のとき、name_print（名入れ・加工）、bundle（同梱）、delivery（配送・日時）、change_cancel（変更・キャンセル）、other（そのほか）のどれか1つにしてください。",
  "reason は、needs_check が true のとき、店の人が何を確かめればよいかを60文字以内で書いてください（例: \"背中に「祭」の名入れを希望。文字と位置を確認\"）。お客様の名前・電話番号・住所は書かないでください。",
  "すべての番号について、1つずつ答えてください。",
].join("\n");

// 備考の一覧を入力の文にする(番号は 1 から)
export const notesInputText = (notes: readonly string[]): string =>
  notes.map((n, i) => quoteCustomerText(`備考 ${i + 1}`, n)).join("\n\n");

export const noteCheckSchema: AiSchema = {
  type: "object",
  properties: {
    results: {
      type: "array",
      maxItems: 50,
      items: {
        type: "object",
        properties: {
          no: { type: "integer", description: "備考の番号" },
          needs_check: { type: "boolean", description: "確かめるべきことがあるか" },
          category: {
            type: "string",
            nullable: true,
            description: "確認の種類",
            enum: Object.keys(NOTE_CHECK_CATEGORIES),
            enumCheck: "drop",
          },
          reason: { type: "string", nullable: true, description: "確かめること（60文字以内）", maxLength: 80 },
        },
        required: ["no", "needs_check"],
      },
    },
  },
  required: ["results"],
};

export type NoteCheckAnswer = {
  results: { no: number; needs_check: boolean; category?: NoteCheckCategory | null; reason?: string | null }[];
};
