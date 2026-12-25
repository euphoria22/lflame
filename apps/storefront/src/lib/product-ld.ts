import type { ShopOptions } from "./catalog"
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
 * - Несколько размеров: ProductGroup → Product → Offer на каждый размер (Google) и одновременно Product + AggregateOffer
 *   на всю карточку: по нему сниппет строит Яндекс, а ProductGroup в его справке нет.
 * - Один размер: Product + Offer.
 * Наличие — по факту: сначала остаток, потом предзаказ. Распроданный предзаказ — OutOfStock без даты.
 */
export function productJsonLd(p: CatalogProduct, reviews: Reviews, shop: ShopOptions) {
  const url = `${SITE_URL}${routes.product(p.handle)}`
  const isPre = (v: CatalogVariant) => Boolean(p.preorder || v.preorder)
  const status = (vs: CatalogVariant[]) => {
    const open = vs.filter((v) => v.available > 0)
    const pre = open.length > 0 && open.every(isPre)
    return {
      availability: `${S}${!open.length ? "OutOfStock" : pre ? "PreOrder" : "InStock"}`,
      ...(pre && p.preorder_starts ? { availabilityStarts: p.preorder_starts } : {}),
    }
  }
  const terms = (price: number) => ({
    priceCurrency: "RUB",
    itemCondition: `${S}NewCondition`,
    seller: { "@type": "Organization", name: SITE_NAME },
    shippingDetails: offerShipping(price, shop),
    // Условия возврата со страницы «Обмен и возврат»: 7 дней, отправка за счёт покупателя
    hasMerchantReturnPolicy: {
      "@type": "MerchantReturnPolicy",
      applicableCountry: "RU",
      returnPolicyCategory: `${S}MerchantReturnFiniteReturnWindow`,
      merchantReturnDays: 7,
      returnMethod: `${S}ReturnByMail`,
      returnFees: `${S}ReturnShippingFees`,
    },
  })
  const offer = (v: CatalogVariant, link: string) => ({ "@type": "Offer", url: link, price: v.price, ...status([v]), ...terms(v.price) })
  const code = (v: CatalogVariant) => ({ sku: v.sku ?? v.id, ...(v.gtin ? { gtin: v.gtin } : {}) })

  const vs = p.variants.filter((v) => v.price > 0)
  const images = p.images.length ? p.images : p.thumbnail ? [p.thumbnail] : []
  const base = {
    name: p.title,
    description: clip(productText(p.description, p.specs).join(" ") || p.title, 500),
    image: images,
    ...(p.brand ? { brand: { "@type": "Brand", name: p.brand.name } } : {}),
    ...(p.color_name ? { color: p.color_name } : {}),
    ...(p.category ? { category: p.category.name } : {}),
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
    return { "@context": "https://schema.org", "@type": "Product", ...base, ...(v ? { ...code(v), ...(v.size !== "One Size" ? { size: v.size } : {}), offers: offer(v, url) } : {}) }
  }

  const prices = vs.map((v) => v.price)
  const low = Math.min(...prices)
  return {
    "@context": "https://schema.org",
    "@type": ["Product", "ProductGroup"],
    "@id": `${url}#product`,
    ...base,
    productGroupID: String(groupId(p.handle)),
    variesBy: `${S}size`,
    offers: { "@type": "AggregateOffer", url, lowPrice: low, highPrice: Math.max(...prices), offerCount: vs.length, ...status(vs), ...terms(low) },
    // Адрес размера — та же страница с выбранным размером; canonical у неё один, без ?size=
    hasVariant: vs.map((v) => ({
      "@type": "Product",
      name: `${p.title}, размер ${v.size}`,
      ...code(v),
      size: v.size,
      ...(images.length ? { image: images[0] } : {}),
      offers: offer(v, `${url}?size=${encodeURIComponent(v.size)}`),
    })),
  }
}
