import Link from "next/link"

import { getCatalog, getSort } from "@/lib/catalog"
import { ListingFilters, ListingScope, PAGE_SIZE, parseFilters, runListing, scopeItems, sortContext } from "@/lib/listing"
import { SITE_URL } from "@/lib/site"
import { routes } from "@/lib/routes"
import { Breadcrumbs, Crumb } from "./breadcrumbs"
import { FilterPanel } from "./filter-panel"
import { JsonLd } from "./json-ld"
import { Pagination } from "./pagination"
import { ProductCard } from "./product-card"
import { TrackedGrid } from "./tracked-grid"

const GRID = "grid-lines grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4"
const CELL = "[&:nth-child(2n)]:border-r-0 md:[&:nth-child(2n)]:border-r md:[&:nth-child(3n)]:border-r-0 xl:[&:nth-child(3n)]:border-r xl:[&:nth-child(4n)]:border-r-0"

export type SearchParams = Record<string, string | string[] | undefined>

export type CatalogListingProps = {
  scope: ListingScope
  basePath: string
  crumbs: Crumb[]
  h1: string
  intro?: string | null
  seoText?: string | null
  /** Логотип бренда картинкой — вместо крупного названия в шапке страницы */
  logo?: string | null
  /** Как бренд пишут по-русски — мелкой строкой под названием */
  alias?: string | null
  /** Быстрые ссылки над сеткой: посадочные «категория + бренд» и т.п. (ТЗ, п. 7.12) */
  chips?: { label: string; href: string; active?: boolean }[]
  genderLinks?: { label: string; href: string; active?: boolean }[]
  /** Ссылки на посадочные страницы по цвету (внизу страницы категории) */
  related?: { title: string; links: { label: string; href: string }[] }
  showBrandFilter?: boolean
  searchParams: Promise<SearchParams>
}

/**
 * Страница листинга (ТЗ, п. 6.2, 7.1–7.4).
 * Рендерится на сервере целиком за один проход: товары, ссылки и пагинация сразу есть
 * в исходном HTML, без заготовок и дублей. Данные каталога берутся из кэша.
 */
export async function CatalogListing(props: CatalogListingProps) {
  const { crumbs, h1, intro, chips, logo, seoText, alias } = props
  const filters = parseFilters(await props.searchParams)
  // Текст о бренде/категории — вверху, только на первой странице (ТЗ, п. 7.4, 7.11): первый абзац сразу,
  // остальное — под «Читать полностью» (текст всё равно есть в HTML для поисковиков)
  const paras = filters.page === 1 && seoText ? seoText.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean) : []
  return (
    <>
      <div className="px-4 pb-6 pt-6 md:px-8">
        <Breadcrumbs items={crumbs} />
        {logo ? (
          <div className="mt-6 flex items-center gap-4">
            {/* eslint-disable-next-line @next/next/no-img-element -- SVG/PNG логотип без пережатия */}
            <img src={logo} alt="" className="h-10 w-auto max-w-[220px] object-contain md:h-14 md:max-w-[300px]" />
            <h1 className="sr-only">{h1}</h1>
          </div>
        ) : (
          <h1 className="mt-6 text-[28px] font-normal leading-tight tracking-tight md:text-[40px]">{h1}</h1>
        )}
        {alias && <p className="mt-2 text-[13px] text-muted">{alias}</p>}
        {intro && <p className="mt-3 max-w-2xl text-[14px] leading-relaxed text-muted">{intro}</p>}
        {paras.length > 0 && (
          <div className="prose-lf mt-3 max-w-3xl text-[14px] text-muted">
            <p>{paras[0]}</p>
            {paras.length > 1 && (
              <details className="group">
                <summary className="pill pill-sm mt-1 cursor-pointer list-none [&::-webkit-details-marker]:hidden">
                  <span className="group-open:hidden">Читать полностью</span><span className="hidden group-open:inline">Свернуть</span>
                </summary>
                {paras.slice(1).map((p, i) => <p key={i} className="mt-3">{p}</p>)}
              </details>
            )}
          </div>
        )}
        {!!chips?.length && (
          // На телефоне — «таблетки» в ленте с прокруткой вбок (край ленты плавно гаснет — видно, что можно листать);
          // на компьютере — строка ссылок с переносом
          <ul className="chips-rail -mx-4 mt-5 flex gap-2 overflow-x-auto px-4 md:mx-0 md:flex-wrap md:gap-x-5 md:gap-y-1 md:px-0">
            {chips.map((c) => (
              <li key={c.href} className="shrink-0">
                <Link href={c.href} aria-current={c.active ? "page" : undefined}
                  className={`block rounded-full border px-4 py-2 text-[13px] transition-colors md:rounded-none md:border-0 md:px-0 md:py-1 md:text-[14px] md:underline-offset-4 ${c.active ? "border-foreground bg-foreground text-background md:bg-transparent md:text-foreground md:underline" : "border-line text-foreground hover:border-foreground md:text-muted md:hover:text-foreground"}`}>
                  {c.label}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
      <ListingBody {...props} filters={filters} />
    </>
  )
}

async function ListingBody({ scope, basePath, showBrandFilter = true, filters, h1, genderLinks, related }: CatalogListingProps & { filters: ListingFilters }) {
  const [items, sort] = await Promise.all([getCatalog(), getSort()])
  const scoped = scopeItems(items, scope)
  const ctx = sortContext(scope, sort)
  const result = runListing(scoped, filters, ctx)
  // События показа и клика пишутся только для сортировки по умолчанию: по ним считается «Интерес»
  const track = filters.sort === "popular" && !scope.q ? ctx.key : null

  return (
    <>
      <div className="grid border-t border-line lg:grid-cols-[300px_1fr]">
        <div className="lg:border-r lg:border-line lg:pt-4">
          <FilterPanel mode="sidebar" basePath={basePath} filters={filters} facets={result.facets} names={result.names} total={result.total} showBrands={showBrandFilter} showCategories={!scope.category} genderLinks={genderLinks} />
        </div>
        <div>
          <FilterPanel mode="toolbar" basePath={basePath} filters={filters} facets={result.facets} names={result.names} total={result.total} showBrands={showBrandFilter} showCategories={!scope.category} genderLinks={genderLinks} />
          {result.items.length ? (
            <TrackedGrid className={GRID} listing={track} visit={result.page === 1}>
              {result.items.map((item, i) => (
                <li key={item.id} className={CELL} data-pid={item.id} data-pos={result.offset + i + 1}>
                  <ProductCard item={item} priority={i < 4} />
                </li>
              ))}
            </TrackedGrid>
          ) : (
            <div className="border-t border-line px-6 py-24 text-center">
              <p className="text-[17px]">Ничего не нашлось</p>
              <p className="mt-2 text-[14px] text-muted">Попробуйте изменить фильтры или посмотрите <Link href={routes.newIn()} className="underline underline-offset-4">новинки</Link>.</p>
            </div>
          )}
          <Pagination key={`${basePath}${result.page}`} basePath={basePath} filters={filters} page={result.page} pages={result.pages}
            scope={scope} gridClass={`${GRID} border-t-0`} cellClass={CELL} version={result.version} listing={track} />
        </div>
      </div>

      {/* Перелинковка: посадочные по цвету — для покупателя и поисковиков */}
      {!!related?.links.length && result.page === 1 && (
        <nav className="mx-auto mt-16 max-w-[1680px] px-4 md:px-8" aria-label={related.title}>
          <p className="eyebrow mb-3 text-muted">{related.title}</p>
          <ul className="flex flex-wrap gap-2">
            {related.links.map((l) => (
              <li key={l.href}><Link href={l.href} className="inline-block rounded-full border border-line px-4 py-2 text-[13px] transition-colors hover:border-foreground">{l.label}</Link></li>
            ))}
          </ul>
        </nav>
      )}

      <JsonLd data={{
        "@context": "https://schema.org",
        "@type": "ItemList",
        name: h1,
        numberOfItems: result.total,
        itemListElement: result.items.map((item, i) => ({
          "@type": "ListItem",
          position: (result.page - 1) * PAGE_SIZE + i + 1,
          url: `${SITE_URL}${routes.product(item.handle)}`,
          name: item.title,
        })),
      }} />
    </>
  )
}
