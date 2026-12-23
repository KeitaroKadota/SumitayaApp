import Link from "next/link";
import { requireAccess } from "@/utils/auth";
import { formatDateTime, formatQuantity } from "@/utils/format";
import { PRODUCT_CATEGORIES, PRODUCT_PAGE_SIZE } from "@/utils/masterRules";
import { Alert } from "@/components/Alert";
import { Badge } from "@/components/Badge";
import { buttonClassName } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { LinkButton } from "@/components/LinkButton";
import { BandCard, ChipLinks, CountTabs, StatRow, StatTile } from "@/components/MasterParts";
import { PageHeading } from "@/components/PageHeading";
import { Pagination } from "@/components/Pagination";
import { TABLE_BODY_ROW, TABLE_HEAD_CELL, TABLE_SCROLL_BOX } from "@/components/tableStyle";
import { TextInput } from "@/components/TextInput";
import { getProductOverview, listProducts, type ProductStatusFilter } from "./productData";

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");

// G04 商品の一覧(CMN-02 EV-07)。検索とページ送りは URL の ?q=&category=&status=&page= で持つ
// 2026-12-23 マスタの見直し(商品を見本にした案。角田さん): タイル・状態のタブ・分類の札・共通の表
export default async function ProductsPage({ searchParams }: PageProps<"/admin/products">) {
  await requireAccess("products", "/admin/products");
  const params = await searchParams;
  const q = one(params.q).trim();
  const category = one(params.category) in PRODUCT_CATEGORIES ? one(params.category) : "";
  // 前の「使用中止も表示」(?all=1)は「すべて」にする
  const statusParam = one(params.status) || (one(params.all) === "1" ? "all" : "active");
  const status: ProductStatusFilter = statusParam === "inactive" || statusParam === "all" ? statusParam : "active";
  const pageParam = Number(one(params.page));
  const page = Number.isInteger(pageParam) && pageParam >= 1 ? pageParam : 1;

  const overview = await getProductOverview();
  const { total, items } = await listProducts({ q, category, status, page });

  const urlOf = (patch: { q?: string; category?: string; status?: string; page?: number }) => {
    const next = { q, category, status: status as string, page: 1, ...patch };
    const search = new URLSearchParams();
    if (next.q) search.set("q", next.q);
    if (next.category) search.set("category", next.category);
    if (next.status !== "active") search.set("status", next.status);
    if (next.page > 1) search.set("page", String(next.page));
    const s = search.toString();
    return s ? `/admin/products?${s}` : "/admin/products";
  };
  const hrefOf = (p: number) => urlOf({ page: p });
  // タブの件数は全体の数。検索・分類で絞っているときは出さない(数が合わなくなるため)
  const filtered = !!q || !!category;

  // EV-12 手順8: 取り込みの結果(?imported=追加件数,更新件数[,結び付けた件数|failed])
  const imported = one(params.imported).split(",");
  const importedMessage =
    imported.length >= 2 && imported[0] !== ""
      ? `追加 ${formatQuantity(Number(imported[0]))}件・更新 ${formatQuantity(Number(imported[1]))}件を登録しました。` +
        (imported[2] && imported[2] !== "failed"
          ? `売上の商品の結び付けを ${formatQuantity(Number(imported[2]))}件やり直しました。`
          : "")
      : null;

  return (
    <div className="flex flex-col gap-4">
      <PageHeading title="商品">
        <LinkButton href="/admin/products/new" variant="primary">
          ＋ 新規登録
        </LinkButton>
        <LinkButton href="/admin/products/import">CSVで取り込む</LinkButton>
        {/* ひな形CSV(EV-10)はファイルを返す Route Handler なので、画面の移動(Link)ではなく普通のリンクにする */}
        <a href="/admin/products/template" download className={buttonClassName("secondary")}>
          ひな形CSV
        </a>
        <span className="text-xs text-ink-muted">商品コードは CROSS MALL・店舗POS と同じものを使います。</span>
      </PageHeading>

      {importedMessage && <Alert tone="success">{importedMessage}</Alert>}
      {imported[2] === "failed" && (
        <Alert tone="warning">
          売上の商品の結び付けはできませんでした。売上の画面の『商品の結び付けをやり直す』を押してください。
        </Alert>
      )}

      <StatRow>
        <StatTile label="使用中の商品" value={`${formatQuantity(overview.active)}件`} sub={`使用中止 ${formatQuantity(overview.inactive)}件`} />
        <StatTile
          label="仕入先が未設定"
          value={`${formatQuantity(overview.noSupplier)}件`}
          sub="使用中で、自社縫製を除く"
          tone={overview.noSupplier > 0 ? "warn" : undefined}
        />
        <StatTile
          label="最後の更新"
          value={overview.lastUpdatedAt ? formatDateTime(overview.lastUpdatedAt) : "−"}
          sub="登録・編集・CSVの取り込みのどれか"
        />
      </StatRow>

      <BandCard
        title="商品の一覧"
        right="商品コードを押すと編集します"
        tabs={
          <CountTabs
            label="状態で切り替える"
            current={status}
            tabs={[
              { key: "active", label: "使用中", href: urlOf({ status: "active" }), count: filtered ? undefined : overview.active },
              { key: "inactive", label: "使用中止", href: urlOf({ status: "inactive" }), count: filtered ? undefined : overview.inactive },
              { key: "all", label: "すべて", href: urlOf({ status: "all" }), count: filtered ? undefined : overview.active + overview.inactive },
            ]}
          />
        }
      >
        <form method="get" className="flex flex-wrap items-center gap-2">
          {status !== "active" && <input type="hidden" name="status" value={status} />}
          {category && <input type="hidden" name="category" value={category} />}
          <TextInput name="q" defaultValue={q} placeholder="商品コード・品番・商品名・JAN" className="w-72" aria-label="検索" />
          <button type="submit" className={buttonClassName("secondary")}>
            検索する
          </button>
        </form>
        <ChipLinks
          label="分類で絞り込む"
          caption="分類"
          current={category}
          chips={[
            { key: "", label: "すべて", href: urlOf({ category: "" }) },
            ...Object.entries(PRODUCT_CATEGORIES).map(([code, label]) => ({ key: code, label, href: urlOf({ category: code }) })),
          ]}
        />

        {items.length === 0 ? (
          <EmptyState
            message={q || category ? "条件に合う商品はありません。" : status === "inactive" ? "使用中止の商品はありません。" : "商品はまだありません。"}
            action={
              <LinkButton href="/admin/products/new" variant="primary">
                ＋ 新規登録
              </LinkButton>
            }
          />
        ) : (
          <>
            <div className={TABLE_SCROLL_BOX}>
              <table className="w-full text-sm">
                <thead className="text-left">
                  <tr>
                    <th className={TABLE_HEAD_CELL}>商品コード</th>
                    <th className={TABLE_HEAD_CELL}>商品名</th>
                    <th className={TABLE_HEAD_CELL}>サイズ</th>
                    <th className={TABLE_HEAD_CELL}>色</th>
                    <th className={`${TABLE_HEAD_CELL} text-right`}>売価（円）</th>
                    <th className={TABLE_HEAD_CELL}>主な仕入先</th>
                    <th className={TABLE_HEAD_CELL}>ABC</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((p) => (
                    <tr key={p.id} className={`${TABLE_BODY_ROW} ${p.isActive ? "" : "text-ink-muted"}`}>
                      <td className="px-3 py-2 whitespace-nowrap tabular-nums">
                        <Link href={`/admin/products/${p.id}`} className="font-bold text-primary hover:underline">
                          {p.productCode}
                        </Link>
                      </td>
                      <td className="px-3 py-2 break-words">
                        {p.name}
                        {!p.isActive && (
                          <span className="ml-1.5">
                            <Badge tone="neutral">使用中止</Badge>
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2">{p.size}</td>
                      <td className="px-3 py-2">{p.color}</td>
                      <td className="px-3 py-2 text-right whitespace-nowrap tabular-nums">
                        {p.sellPrice !== null
                          ? `${formatQuantity(p.sellPrice)}${p.sellPriceTaxIncluded ? "（税込）" : "（税抜）"}`
                          : ""}
                      </td>
                      <td className="px-3 py-2">
                        {p.supplierName ? (
                          `${p.supplierName}${p.supplierActive === false ? "（取引終了）" : ""}`
                        ) : p.isInHouse ? (
                          "（自社縫製）"
                        ) : p.isActive ? (
                          <Badge tone="warning">未設定</Badge>
                        ) : (
                          ""
                        )}
                      </td>
                      <td className="px-3 py-2">{p.abcRank}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination total={total} page={page} pageSize={PRODUCT_PAGE_SIZE} hrefOf={hrefOf} />
          </>
        )}
      </BandCard>
    </div>
  );
}
