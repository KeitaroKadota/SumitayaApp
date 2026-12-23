"use client";

// D-03 G03 よくある質問の編集(新規も同じ)の入力フォーム(03 EV-06)。
import { useActionState } from "react";
import { Alert } from "@/components/Alert";
import { Checkbox } from "@/components/Checkbox";
import { Field, fieldDescribedBy } from "@/components/Field";
import { RadioGroup } from "@/components/RadioGroup";
import { Select } from "@/components/Select";
import { SubmitButton } from "@/components/SubmitButton";
import { TextArea } from "@/components/TextArea";
import { TextInput } from "@/components/TextInput";
import { NumberedBand } from "@/components/NumberedBand";
import { FAQ_LIMITS, FAQ_SOURCES, FAQ_TOPICS } from "@/utils/faqRules";
import type { FaqFormState } from "./actions";

const SOURCE_OPTIONS = Object.entries(FAQ_SOURCES).map(([value, label]) => ({ value, label }));
const ANSWER_DESCRIPTION = `お客様にそのまま見せてよい書き方で（${FAQ_LIMITS.answer.toLocaleString("ja-JP")}文字まで）。`;
const KEYWORDS_DESCRIPTION = "問い合わせの文に含まれていたら、このFAQを候補に出します。空白で区切ります（例: 法被 はっぴ 半纏 サイズ 身長）。";

export function FaqForm({
  action,
  initialValues,
}: {
  action: (prev: FaqFormState, formData: FormData) => Promise<FaqFormState>;
  initialValues: Record<string, string>;
}) {
  const [state, formAction] = useActionState(action, { errors: {}, formError: null, values: initialValues, duplicate: null });
  const v = state.values;
  const e = state.errors;

  const text = (name: string, label: string, opts: { required?: boolean; description?: string; className?: string; type?: string } = {}) => (
    <Field id={name} label={label} required={opts.required} description={opts.description} error={e[name]}>
      <TextInput
        id={name}
        name={name}
        type={opts.type}
        required={opts.required}
        defaultValue={v[name] ?? ""}
        invalid={!!e[name]}
        className={opts.className}
        aria-describedby={fieldDescribedBy(name, { description: opts.description, error: e[name] })}
      />
    </Field>
  );

  // 2026-12-23 G03 の見直し(案1): 2列。左に ① 質問と回答 ② 候補に出すことば・根拠、右に使われ方。［保存する］は下に固定
  return (
    <form action={formAction} className="flex flex-col gap-4">
      {state.formError && <Alert tone={state.duplicate ? "warning" : "error"}>{state.formError}</Alert>}
      <div className="flex flex-wrap items-start gap-4">
        <div className="flex min-w-0 flex-[999_1_560px] flex-col gap-4">
          <NumberedBand n={1} title="質問と回答">
            <div className="grid gap-4 md:grid-cols-[14rem_10rem]">
              <Field id="topic" label="話題" required error={e.topic}>
                <Select id="topic" name="topic" required defaultValue={v.topic ?? ""} invalid={!!e.topic}>
                  <option value="" disabled>
                    選んでください
                  </option>
                  {Object.entries(FAQ_TOPICS).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </Select>
              </Field>
              {text("sort_order", "並び順", { description: `0〜${FAQ_LIMITS.sortOrderMax}` })}
            </div>
            {text("question", "質問", { required: true, description: `${FAQ_LIMITS.question}文字まで` })}
            <Field id="answer" label="回答" required description={ANSWER_DESCRIPTION} error={e.answer}>
              <TextArea
                id="answer"
                name="answer"
                required
                rows={10}
                defaultValue={v.answer ?? ""}
                invalid={!!e.answer}
                aria-describedby={fieldDescribedBy("answer", { description: ANSWER_DESCRIPTION, error: e.answer })}
              />
            </Field>
          </NumberedBand>
          <NumberedBand n={2} title="候補に出すことば・根拠">
            {text("keywords", "ことば", { description: KEYWORDS_DESCRIPTION })}
            <RadioGroup name="source_name" label="根拠" required options={SOURCE_OPTIONS} defaultValue={v.source_name ?? ""} error={e.source_name} />
            <div className="grid gap-4 md:grid-cols-[1fr_12rem]">
              {text("source_url", "元のURL", { description: "https:// で始まるページのアドレス（任意）" })}
              {text("checked_on", "確かめた日", { type: "date", description: "元のページと同じか確かめた日" })}
            </div>
            <Checkbox name="is_active" value="1" label="使う" defaultChecked={(v.is_active ?? "") === "1"} />
          </NumberedBand>
        </div>
        <aside className="flex min-w-0 flex-[1_1_320px] flex-col gap-4 lg:max-w-[360px]">
          <section className="overflow-hidden rounded-lg border border-line bg-surface">
            <h2 className="bg-primary px-4 py-2.5 font-bold text-white">よくある質問の使われ方</h2>
            <div className="flex flex-col gap-2 p-4 text-sm">
              <p>問い合わせの詳細の「よくある質問への回答」で、ことばが合うものが候補に出ます。</p>
              <p>［AIで返信文の案を作る］では、選んだよくある質問の回答だけを根拠にして書きます。</p>
              <p className="text-ink-muted">元のページが変わったら回答を直し、「確かめた日」を新しくしてください。「使う」を外したものは候補に出ません。</p>
            </div>
          </section>
        </aside>
      </div>

      <div className="sticky bottom-0 z-10 flex flex-wrap items-center justify-end gap-3 rounded-lg border border-line-strong bg-surface p-3 shadow-[0_-2px_8px_rgba(0,0,0,0.06)]">
        {state.duplicate && <Checkbox name="force_duplicate" value="1" label="同じ質問がありますが、それでも保存する" />}
        <SubmitButton pendingText="保存中…">保存する</SubmitButton>
      </div>
    </form>
  );
}
