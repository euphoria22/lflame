import { Fragment } from "react"
import type { Metadata } from "next"
import { notFound, permanentRedirect } from "next/navigation"

import { Breadcrumbs } from "@/components/breadcrumbs"
import { JsonLd } from "@/components/json-ld"
import { ProductInfo } from "@/components/product-info"
import { ProductGallery } from "@/components/product-gallery"
import { ProductRail } from "@/components/product-rail"
import { fitHint, ProductReviews } from "@/components/product-reviews"
import { RecentlyViewed } from "@/components/recently-viewed"
import { ChevronIcon } from "@/components/icons"
import { sizeChartFor } from "@/lib/blog"
import { getCatalog, getProduct, getShopOptions, getTaxonomy } from "@/lib/catalog"
import { goneProductTarget } from "@/lib/old-site"
import { getReviews } from "@/lib/reviews"
import { scopeItems } from "@/lib/listing"
import { productDescription, productTitle } from "@/lib/product-meta"
import { productJsonLd } from "@/lib/product-ld"
import { productText, specRows } from "@/lib/product-specs"
import { listingHref } from "@/lib/listing-href"
import { GenderSlug, genderInfo, routes } from "@/lib/routes"
import { pageMeta } from "@/lib/seo"
import { TITLE_SUFFIX } from "@/lib/site"
import type { CatalogItem, CatalogProduct } from "@/lib/types"

type Props = { params: Promise<{ handle: string }> }

// Полный HTML сразу: карточка товара — главная SEO-страница (ТЗ, п. 7.1)
export const instant = false

/**
 * Заранее при сборке — только самые популярные товары: сборка всех ~1000 карточек сразу перегружает Medusa.
 * Остальные карточки создаются при первом заходе (доли секунды) и дальше отдаются готовыми из кэша.
 */
const PRERENDER_PRODUCTS = 200

export async function generateStaticParams() {
  const items = await getCatalog()
  // Пустой каталог (первый запуск сервера): Next.js требует хотя бы один адрес — заглушка отдаёт 404
  if (!items.length) return [{ handle: "_" }]
  return [...items].sort((a, b) => (b.score ?? 0) - (a.score ?? 0)).slice(0, PRERENDER_PRODUCTS).map((i) => ({ handle: i.handle }))
}

/** Раздел для крошек и ссылок: унисекс показываем в мужском (ассортимент в основном мужской). */
const genderOf = (p: CatalogItem): GenderSlug => (p.gender === "women" ? "women" : "men")

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const product = await getProduct((await params).handle)
  if (!product || product.discontinued) return {}
  // ТЗ, п. 7.5: свой заголовок и описание из админки (п. 9.7) главнее; пусто — правило из product-meta.ts
  const own = product.seo_title?.trim()
  return pageMeta({
    title: own ? (own.endsWith(TITLE_SUFFIX) || own.length > 70 - TITLE_SUFFIX.length ? own : `${own}${TITLE_SUFFIX}`) : productTitle(product),
    // Название модели не обрезается: 70 знаков для товара — рекомендация
    exact: true,
    description: product.seo_description?.trim() || productDescription(product),
    path: routes.product(product.handle),
    image: product.images[0] ?? product.thumbnail,
    index: product.status === "published",
  })
}

export default async function ProductPage({ params }: Props) {
  const { handle } = await params
  const product = await getProduct(handle)
  if (!product) {
    // Товара с таким адресом нет: по типу и бренду из адреса — на похожие товары, иначе 404 (ТЗ, п. 7.6)
    const [items, taxonomy] = await Promise.all([getCatalog(), getTaxonomy()])
    const to = goneProductTarget(handle, items, taxonomy)
    if (to) permanentRedirect(to)
    notFound()
  }

  const g = genderOf(product)
  // Снят с продажи навсегда: 301 на «категория + бренд», иначе на категорию (ТЗ, п. 7.6)
  if (product.discontinued) {
    permanentRedirect(listingHref(await getCatalog(), g, { category: product.category?.handle, brand: product.brand?.handle }))
  }
  // Таблица размеров под этот товар: мужская / женская, одежда / джинсы / обувь…
  const sizeChart = await sizeChartFor({ gender: product.gender, category: product.category?.handle ?? null, brand: product.brand?.name ?? null })

  const [items, reviews, shop] = await Promise.all([getCatalog(), getReviews(product.id), getShopOptions()])
  const pool = scopeItems(items, {}).filter((i) => i.handle !== product.handle)
  const sameBrand = product.brand ? pool.filter((i) => i.brand?.handle === product.brand!.handle) : []
  const similar = pool
    .filter((i) => i.category?.handle === product.category?.handle && (i.gender === product.gender || i.gender === "unisex"))
    .sort((a, b) => Math.abs(a.price - product.price) - Math.abs(b.price - product.price))
  const gInfo = genderInfo(g)!
  // Ссылки — только туда, где есть товары: у распроданной вещи её бренд в разделе мог кончиться совсем
  const scope = { category: product.category?.handle, brand: product.brand?.handle }
  const categoryHref = product.category ? listingHref(items, g, { category: scope.category }) : null
  const brandHref = product.category && product.brand && sameBrand.some((i) => i.category?.handle === scope.category && (i.gender === g || i.gender === "unisex"))
    ? routes.categoryBrand(g, product.category.handle, product.brand.handle)
    : null

  const crumbs = [
    { name: gInfo.name, href: routes.gender(g) },
    ...(product.category && categoryHref !== routes.gender(g) ? [{ name: product.category.name, href: categoryHref! }] : []),
    ...(product.brand && brandHref ? [{ name: product.brand.name, href: brandHref }] : []),
    { name: product.title, href: routes.product(product.handle) },
  ]

  return (
    <>
      <div className="px-4 pb-4 pt-2 md:px-8 md:pt-4">
        <Breadcrumbs items={crumbs} />
      </div>

      <div className="grid grid-cols-1 border-t border-line md:grid-cols-[minmax(340px,420px)_1fr] lg:grid-cols-[440px_1fr]">
        {/* Галерея: на телефоне сверху, на десктопе справа */}
        <div className="md:order-2 md:border-l md:border-line">
          <ProductGallery images={product.images} title={product.title} />
        </div>

        {/* Информация: на десктопе закреплена при прокрутке */}
        <div className="md:order-1">
          <div className="px-4 py-6 md:sticky md:top-[84px] md:px-8 md:py-10 md:has-[#reviews[open]]:static">
            <ProductInfo product={product} brandEmpty={!sameBrand.length && !product.in_stock} twin={twinOf(product, items)} sizeChart={sizeChart} rating={reviews.summary} fitHint={fitHint(reviews.summary)} />

            <div className="mt-8 divide-y divide-line border-y border-line">
              <Accordion title="Описание" open>
                {productText(product.description, product.specs).length
                  ? productText(product.description, product.specs).map((p, i) => <p key={i}>{p}</p>)
                  : <p>{product.title}. Оригинальный товар{product.brand ? ` бренда ${product.brand.name}` : ""}.</p>}
              </Accordion>
              <Accordion title="Характеристики">
                <dl className="grid grid-cols-[120px_1fr] gap-y-1.5">
                  {product.brand && <><dt>Бренд</dt><dd className="text-foreground">{product.brand.name}</dd></>}
                  {product.category && <><dt>Категория</dt><dd className="text-foreground">{product.category.name}</dd></>}
                  {product.color_name && <><dt>Цвет</dt><dd className="text-foreground">{product.color_name}</dd></>}
                  <dt>Для кого</dt><dd className="text-foreground">{product.gender === "women" ? "Женское" : product.gender === "unisex" ? "Унисекс" : "Мужское"}</dd>
                  {product.variants[0]?.sku && <><dt>Артикул</dt><dd className="text-foreground">{product.variants[0].sku}</dd></>}
                  {specRows(product.specs).map((r, i) => (
                    <Fragment key={i}><dt>{r.key}</dt><dd className="text-foreground">{r.value}</dd></Fragment>
                  ))}
                </dl>
              </Accordion>
              <ProductReviews productId={product.id} data={reviews} />
            </div>
          </div>
        </div>
      </div>

      {product.brand && (
        <ProductRail title={`Ещё ${product.brand.name}`} items={sameBrand}
          href={brandHref ?? routes.brand(product.brand.handle)} />
      )}
      <ProductRail title="Похожие товары" items={similar}
        href={categoryHref ?? undefined} />
      <RecentlyViewed current={toItem(product)} />

      <JsonLd data={productJsonLd(product, reviews, shop)} />
    </>
  )
}

function Accordion({ title, open = false, children }: { title: string; open?: boolean; children: React.ReactNode }) {
  return (
    <details open={open} className="group py-4">
      <summary className="flex items-center justify-between text-[13px]">
        {title}
        <ChevronIcon className="size-4 transition-transform group-open:rotate-180" />
      </summary>
      <div className="prose-lf mt-3 text-[13px]">{children}</div>
    </details>
  )
}

/** Лёгкая версия товара для «Вы смотрели». */
function toItem(p: CatalogProduct): CatalogItem {
  return {
    id: p.id, handle: p.handle, title: p.title, brand: p.brand, category: p.category, gender: p.gender,
    color: p.color, color_name: p.color_name, thumbnail: p.thumbnail, hover_image: p.hover_image,
    price: p.price, compare_at: p.compare_at, sizes: p.sizes, in_stock: p.in_stock, created_at: p.created_at,
  }
}

/**
 * Пара обычная ↔ Outlet (Outlet-карточка скопирована с обычной): на Outlet — «Есть без дефекта»,
 * на обычной — «Есть с небольшим дефектом, дешевле» (если в наличии)
 */
function twinOf(product: { handle: string; outlet?: boolean; outlet_of?: string | null }, items: CatalogItem[]): { handle: string; price: number; outlet: boolean } | null {
  const t = product.outlet && product.outlet_of
    ? items.find((i) => i.handle === product.outlet_of && i.in_stock)
    : items.find((i) => i.outlet && i.outlet_of === product.handle && i.in_stock)
  return t ? { handle: t.handle, price: t.price, outlet: Boolean(t.outlet) } : null
}
