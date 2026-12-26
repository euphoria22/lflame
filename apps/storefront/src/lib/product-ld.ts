import type { ShopOptions } from "./catalog"
import { googleCategory } from "./google-category"
import { productText } from "./product-specs"
import type { Reviews } from "./reviews"
import { routes } from "./routes"
import { clip } from "./seo"
import { offerShipping } from "./shipping-ld"
import { SITE_NAME, SITE_URL } from "./site"
import type { CatalogProduct, CatalogVariant } from "./types"

const S = "https://schema.org/"

/** Числовой номер модели для group_id в выгрузках и productGroupID (Яндекс требует цифры, не длиннее 9 знаков) — стабильный по адресу товара. */
export function groupId(handle: string): number {
  let h = 0
  for (const ch of handle) h = (h * 31 + ch.charCodeAt(0)) % 999_999_937
  return h + 1
}

/**
 * Микроразметка товара (ТЗ, п. 7.7). Цена — обычная, без персональных скидок.
 * - Несколько размеров: ProductGroup → Product → Offer на каждый размер. Общего AggregateOffer нет: Google просит
 *   не описывать им варианты одного товара. Бренд, цвет и описание повторены у размера — чтобы его поняли и те,
 *   кто читает вложенный Product сам по себе.
 * - Один размер: Product + Offer.
 * Наличие — по факту: сначала остаток, потом предзаказ. Распроданный предзаказ — OutOfStock без даты.
 */
export function productJsonLd(p: CatalogProduct, reviews: Reviews, shop: ShopOptions) {
  const url = `${SITE_URL}${routes.product(p.handle)}`
  const isPre = (v: CatalogVariant) => Boolean(p.preorder || v.preorder)
  const status = (v: CatalogVariant) => {
    const pre = v.available > 0 && isPre(v)
    return {
      availability: `${S}${v.available <= 0 ? "OutOfStock" : pre ? "PreOrder" : "InStock"}`,
      ...(pre && p.preorder_starts ? { availabilityStarts: p.preorder_starts } : {}),
    }
  }
  const terms = (v: CatalogVariant) => ({
    priceCurrency: "RUB",
    itemCondition: `${S}NewCondition`,
    seller: { "@type": "Organization", name: SITE_NAME },
    shippingDetails: offerShipping(v.price, shop, v.available > 0 && !isPre(v)),
    // Условия возврата со страницы «Обмен и возврат»: 7 дней; покупатель сам выбирает перевозчика и платит ему.
    // ReturnShippingFees здесь неверно: это плата, которую берёт магазин, и к ней нужна сумма
    hasMerchantReturnPolicy: {
      "@type": "MerchantReturnPolicy",
      applicableCountry: "RU",
      returnPolicyCategory: `${S}MerchantReturnFiniteReturnWindow`,
      merchantReturnDays: 7,
      returnMethod: `${S}ReturnByMail`,
      returnFees: `${S}ReturnFeesCustomerResponsibility`,
    },
  })
  const offer = (v: CatalogVariant, link: string) => ({ "@type": "Offer", url: link, price: v.price, ...status(v), ...terms(v) })
  const code = (v: CatalogVariant) => ({ sku: v.sku ?? v.id, ...(v.gtin ? { gtin: v.gtin } : {}) })

  const vs = p.variants.filter((v) => v.price > 0)
  const images = p.images.length ? p.images : p.thumbnail ? [p.thumbnail] : []
  const common = {
    description: clip(productText(p.description, p.specs).join(" ") || p.title, 500),
    ...(p.brand ? { brand: { "@type": "Brand", name: p.brand.name } } : {}),
    ...(p.color_name ? { color: p.color_name } : {}),
  }
  // Категория: код Google — у товара, который продаётся; название раздела — у группы. Кода нет — у размера категории нет,
  // а у одиночного товара остаётся название раздела
  const gpc = googleCategory(p.title)
  const section = p.category ? { category: p.category.name } : {}
  const base = {
    name: p.title,
    image: images,
    ...common,
    url,
    // Оценка покупателей (ТЗ, п. 9.9) — только по опубликованным отзывам
    ...(reviews.summary.count > 0 ? {
      aggregateRating: { "@type": "AggregateRating", ratingValue: reviews.summary.average, reviewCount: reviews.summary.count, bestRating: 5, worstRating: 1 },
      review: reviews.reviews.slice(0, 5).map((r) => ({
        "@type": "Review",
        author: { "@type": "Person", name: r.name },
        datePublished: r.created_at.slice(0, 10),
        reviewBody: clip(r.text, 500),
        reviewRating: { "@type": "Rating", ratingValue: r.rating, bestRating: 5, worstRating: 1 },
      })),
    } : {}),
  }

  if (vs.length < 2) {
    const v = vs[0]
    return { "@context": "https://schema.org", "@type": "Product", ...base, ...(gpc ? { category: gpc } : section), ...(v ? { ...code(v), ...(v.size !== "One Size" ? { size: v.size } : {}), offers: offer(v, url) } : {}) }
  }

  return {
    "@context": "https://schema.org",
    "@type": "ProductGroup",
    "@id": `${url}#product`,
    ...base,
    ...section,
    productGroupID: String(groupId(p.handle)),
    variesBy: `${S}size`,
    // Адрес размера — та же страница с выбранным размером; canonical у неё один, без ?size=
    hasVariant: vs.map((v) => ({
      "@type": "Product",
      name: `${p.title}, размер ${v.size}`,
      ...code(v),
      size: v.size,
      ...common,
      ...(gpc ? { category: gpc } : {}),
      ...(images.length ? { image: images[0] } : {}),
      offers: offer(v, `${url}?size=${encodeURIComponent(v.size)}`),
    })),
  }
}
