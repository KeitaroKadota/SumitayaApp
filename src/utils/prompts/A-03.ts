// A-03 発注の提案の見直しの指示文と答えの形(A-03 01 13章。2026-12-14 補助金対応)。
// AIは「計算で出した提案を、渡した事実だけで見て、今週発注・見送り・減らすのどれか」を判断するだけ。数量は決めない。
// 渡すのは商品のデータだけ(お客様の情報は無い)。商品コードは渡さない(番号は通し番号)。
// 【仮】実際の提案を見て言い回しを調整する(00_仮決め一覧 A-03-仮-19〜22)。
import type { AiSchema } from "@/utils/aiSchema";
import { quoteCustomerText } from "@/utils/prompts/common";

// AIの判断(replenishment_suggestions.ai_decision の値)
export const AI_REVIEW_DECISIONS = {
  order: "今週発注",
  defer: "見送り",
  reduce: "減らす",
} as const;
export type AiReviewDecision = keyof typeof AI_REVIEW_DECISIONS;

export const isAiReviewDecision = (v: unknown): v is AiReviewDecision =>
  typeof v === "string" && Object.prototype.hasOwnProperty.call(AI_REVIEW_DECISIONS, v);

// 【仮】理由の文字数(A-03-仮-22)。超えた分はこちらで切る
export const AI_REVIEW_REASON_MAX_CHARS = 80;

export const REPLENISHMENT_REVIEW_INSTRUCTION = [
  "今回は問い合わせではなく、店の商品の「発注の提案」を見直します。計算で出した発注の提案が、番号付きで複数あります。",
  "商品ごとに、渡した事実（販売数・在庫数・発注残・リードタイム・安全在庫・発注点・予測・計算の提案数・近い祭り）だけを見て、次のどれか1つを decision に入れてください。",
  "order: 計算の提案のとおり、今週発注してよい。",
  "defer: 今週は発注を見送ってよい（例: 在庫と発注残で次の発注の機会まで足りそう、祭りの時期が過ぎて売れ行きが落ちる、最近まったく売れていない）。",
  "reduce: 発注はするが、計算の提案数より少なくてよさそう（例: 予測や提案数が、最近の売れ方や去年の同じ時期の売れ方より明らかに大きい）。",
  "控えめに判断してください。defer・reduce は、渡した事実にはっきりした根拠があるときだけにしてください。迷うとき・事実が足りないときは order にしてください（品切れのほうが店にとって困るため）。",
  "数量は決めないでください。発注する数・減らす数・新しい提案数は書かないでください。",
  "渡していない数字を作らないでください。理由の中で数を書くときは、渡した値だけを使ってください。",
  `reason は、その判断の根拠を、店の人が読んで分かるやさしい日本語で${AI_REVIEW_REASON_MAX_CHARS}文字以内で書いてください（例: "直近8週は売れておらず、在庫と発注残で次の祭りまで足りる見込み"）。`,
  "すべての番号について、1つずつ答えてください。JSON だけで答えてください。",
].join("\n");

// AIに渡す1商品の事実(キーは日本語。AIが読みやすいように)
export type ReviewFacts = {
  no: number;
  商品名: string;
  分類: string | null;
  ABCランク: string | null;
  行き先: string;
  直近12週の販売数_古い順: number[];
  去年の同じ12週の販売数_古い順: number[];
  去年のこれからの12週の販売数: number[];
  これからの12週の予測: number[];
  在庫数: number;
  発注残: number;
  リードタイム_日: number;
  発注の間隔_週: number;
  リードタイムの間の予測: number;
  安全在庫: number;
  発注点: number;
  計算の提案数: number;
  計算の理由: string;
  近い祭り: { 名前: string; 初日: string; 最終日: string }[];
};

// 入力の文(今日・予測の期間と、商品ごとの事実を1行ずつ)
export const reviewInputText = (today: string, forecastFrom: string, facts: readonly ReviewFacts[]): string =>
  [
    `今日: ${today}`,
    `これからの12週は ${forecastFrom} の週（月曜はじまり）から。販売数・予測は1週ごとの数。`,
    "",
    quoteCustomerText("商品のデータ", facts.map((f) => JSON.stringify(f)).join("\n")),
  ].join("\n");

export const replenishmentReviewSchema: AiSchema = {
  type: "object",
  properties: {
    results: {
      type: "array",
      maxItems: 50,
      items: {
        type: "object",
        properties: {
          no: { type: "integer", description: "商品の番号" },
          decision: {
            type: "string",
            description: "判断（order・defer・reduce）",
            enum: Object.keys(AI_REVIEW_DECISIONS),
            enumCheck: "drop",
          },
          reason: {
            type: "string",
            nullable: true,
            description: `判断の根拠（${AI_REVIEW_REASON_MAX_CHARS}文字以内）`,
            maxLength: AI_REVIEW_REASON_MAX_CHARS,
          },
        },
        required: ["no", "decision"],
      },
    },
  },
  required: ["results"],
};

export type ReplenishmentReviewAnswer = {
  results: { no: number; decision: AiReviewDecision; reason?: string | null }[];
};
