// E-07 G03 全員の経費の一覧の表(02 G03)。行の支払先を押すと G04(詳細のモーダル)を開く。
// 0.4 で承認の段階をなくしたため、選んでまとめて承認する欄は外した(見るだけ)。
import Link from "next/link";
import { Badge } from "@/components/Badge";
import { formatQuantity } from "@/utils/format";
import { TABLE_BODY_ROW, TABLE_HEAD_CELL, TABLE_SCROLL_BOX } from "@/components/tableStyle";

export type ExpenseRow = {
  id: string;
  href: string;
  confirmedLabel: string;
  applicant: string;
  spentLabel: string;
  payee: string;
  total: number;
  title: string;
  flag: string | null;
};

export function ExpenseTable({ rows }: { rows: ExpenseRow[] }) {
  return (
    <div className={TABLE_SCROLL_BOX}>
      <table className="w-full text-sm">
        <thead className="text-left">
          <tr>
            <th className={TABLE_HEAD_CELL}>登録日</th>
            <th className={TABLE_HEAD_CELL}>登録した人</th>
            <th className={TABLE_HEAD_CELL}>支払日</th>
            <th className={TABLE_HEAD_CELL}>支払先</th>
            <th className={`${TABLE_HEAD_CELL} text-right`}>合計（税込・円）</th>
            <th className={TABLE_HEAD_CELL}>科目</th>
            <th className={TABLE_HEAD_CELL}>印</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className={`${TABLE_BODY_ROW} align-top`}>
              <td className="px-3 py-2 whitespace-nowrap tabular-nums">{r.confirmedLabel}</td>
              <td className="px-3 py-2 whitespace-nowrap">{r.applicant}</td>
              <td className="px-3 py-2 whitespace-nowrap tabular-nums">{r.spentLabel}</td>
              <td className="px-3 py-2 break-words">
                <Link href={r.href} scroll={false} className="font-bold text-primary hover:underline">
                  {r.payee}
                </Link>
              </td>
              <td className="px-3 py-2 text-right whitespace-nowrap tabular-nums">{formatQuantity(r.total)}</td>
              <td className="px-3 py-2 whitespace-nowrap">
                {r.title === "−" ? "−" : <span className="rounded-full bg-primary-soft px-2.5 py-0.5 text-xs font-bold text-primary">{r.title}</span>}
              </td>
              <td className="px-3 py-2">{r.flag && <Badge tone="warning">⚠{r.flag}</Badge>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
