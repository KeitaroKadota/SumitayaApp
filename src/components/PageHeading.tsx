// 管理画面の見出し(00_画面共通ルール 5.4): 左に朱の縦線、ボタンは見出しの下に置く(「←戻る」は置かない)
export function PageHeading({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-2.5">
      <div className="flex items-center gap-3">
        <span className="h-7 w-1.5 rounded-sm bg-accent" aria-hidden="true" />
        <h1 className="text-2xl font-bold">{title}</h1>
      </div>
      {children && <div className="flex w-full flex-wrap items-center gap-2">{children}</div>}
    </div>
  );
}
