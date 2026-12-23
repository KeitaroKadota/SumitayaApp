// 番号付きの藍の帯のカード(① 仕入先・伝票 など。2026-12-23 C-01 G03・C-02 G02 の見直し 案2)。
// 中身は p-4 の縦並び。右の端に件数などの小さな文字を出せる
export function NumberedBand({ n, title, right, children }: { n: number; title: string; right?: string; children: React.ReactNode }) {
  return (
    <section className="overflow-hidden rounded-lg border border-line bg-surface">
      <h2 className="flex items-center justify-between gap-2 bg-primary px-4 py-2.5 font-bold text-white">
        <span className="flex items-center gap-2">
          <span className="inline-flex size-[22px] items-center justify-center rounded-full bg-white text-xs text-primary">{n}</span>
          {title}
        </span>
        {right && <span className="text-xs font-normal opacity-90">{right}</span>}
      </h2>
      <div className="flex flex-col gap-3 p-4">{children}</div>
    </section>
  );
}
