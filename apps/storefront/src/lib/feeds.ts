import "server-only"

import { getCatalog, getFeedDetails, type FeedDetails } from "./catalog"
import { groupId } from "./product-ld"
import { feedText, productText } from "./product-specs"
import { routes } from "./routes"
import { SITE_NAME, SITE_URL } from "./site"
import type { CatalogItem } from "./types"

/**
 * Товарные фиды: Яндекс (YML — «Товары» в поиске Яндекса, Яндекс Бизнес) и Google (Merchant Center).
 * Одно предложение на размер в наличии, размеры одной модели связаны group_id / item_group_id.
 * Предзаказ: в Яндексе available="false" («под заказ»), в Google — preorder с датой или backorder.
 * Описание — то же, что на странице товара; штрихкод — только производителя.
 * Строятся из закэшированного каталога; цены и наличие — те же, что на сайте.
 * Meta (Facebook / Instagram, реклама по каталогу) — тот же каталог, что для Google (все товары в наличии),
 * ссылки с метками utm и выбранным размером — продажи с рекламы видны в статистике сайта.
 * Что именно рекламировать, выбирают в Meta наборами товаров (бренд, категория, цена).
 */
const esc = (s: unknown) =>
  String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;")

const GENDER_RU: Record<string, string> = { men: "Мужской", women: "Женский", unisex: "Унисекс" }
const GENDER_G: Record<string, string> = { men: "male", women: "female", unisex: "unisex" }

const url = (i: CatalogItem) => `${SITE_URL}${routes.product(i.handle)}`
const pictures = (i: CatalogItem) => [i.thumbnail, i.hover_image].filter((x): x is string => Boolean(x))
/** Не отдались описания и штрихкоды — выгрузка выходит без них, а не ошибкой */
const feedData = () => Promise.all([getCatalog(), getFeedDetails().catch((): FeedDetails => ({}))])

const describe = (i: CatalogItem, d: FeedDetails[string] | undefined, max: number) =>
  feedText(productText(d?.description, d?.specs).join("\n"), i.title, max) ??
  `${i.title}. Оригинальный товар${i.brand ? ` бренда ${i.brand.name}` : ""}${i.color_name ? `, цвет: ${i.color_name.toLowerCase()}` : ""}. Доставка по России, обмен и возврат.`

/** Размеры в наличии; у товара без размеров — одно предложение. */
function offers(i: CatalogItem) {
  const sizes = i.sizes.filter((s) => s.in_stock)
  // Предзаказ — у размера (если отмечен не на всю карточку) или у всей карточки
  return sizes.length ? sizes.map((s) => ({ id: s.variant_id ?? `${i.handle}-${s.size}`, size: s.size, preorder: Boolean(i.preorder || s.preorder) })) : [{ id: i.handle, size: null as string | null, preorder: Boolean(i.preorder) }]
}

function forSale(items: CatalogItem[]) {
  return items.filter((i) => i.in_stock && i.price > 0 && i.thumbnail)
}

export async function yandexFeed(): Promise<string> {
  const [all, details] = await feedData()
  const items = forSale(all)
  const cats = new Map<string, { id: number; name: string }>()
  for (const i of items) if (i.category && !cats.has(i.category.handle)) cats.set(i.category.handle, { id: cats.size + 1, name: i.category.name })
  const date = new Date().toISOString().slice(0, 16).replace("T", " ")
  const out: string[] = []
  for (const i of items) {
    const cat = i.category ? cats.get(i.category.handle) : undefined
    for (const o of offers(i)) {
      out.push(`<offer id="${esc(o.id)}" group_id="${groupId(i.handle)}" available="${o.preorder ? "false" : "true"}">
<url>${esc(url(i))}</url>
<price>${i.price}</price>${i.compare_at && i.compare_at > i.price ? `\n<oldprice>${i.compare_at}</oldprice>` : ""}
<currencyId>RUB</currencyId>${cat ? `\n<categoryId>${cat.id}</categoryId>` : ""}
${pictures(i).map((p) => `<picture>${esc(p)}</picture>`).join("\n")}
<delivery>true</delivery>
<pickup>true</pickup>
<name>${esc(i.title)}</name>${i.brand ? `\n<vendor>${esc(i.brand.name)}</vendor>` : ""}
<description>${esc(describe(i, details[i.id], 3000))}</description>${details[i.id]?.gtin[o.id] ? `\n<barcode>${details[i.id].gtin[o.id]}</barcode>` : ""}
${i.outlet ? `<condition type="reduction"><reason>${esc(i.outlet_note || "Небольшой дефект")}</reason></condition>` : ""}${o.size ? `\n<param name="Размер">${esc(o.size)}</param>` : ""}${i.color_name ? `\n<param name="Цвет">${esc(i.color_name)}</param>` : ""}
<param name="Пол">${esc(GENDER_RU[i.gender] ?? "Унисекс")}</param>
</offer>`)
    }
  }
  return `<?xml version="1.0" encoding="UTF-8"?>
<yml_catalog date="${date}">
<shop>
<name>${esc(SITE_NAME)}</name>
<company>ИП Парфенов Алексей Дмитриевич</company>
<url>${esc(SITE_URL)}</url>
<currencies><currency id="RUB" rate="1"/></currencies>
<categories>
${[...cats.values()].map((c) => `<category id="${c.id}">${esc(c.name)}</category>`).join("\n")}
</categories>
<offers>
${out.join("\n")}
</offers>
</shop>
</yml_catalog>
`
}

const withUtm = (link: string, size: string | null) =>
  `${link}?${new URLSearchParams({ utm_source: "facebook", utm_medium: "paid", utm_campaign: "catalog", ...(size ? { size } : {}) })}`

export async function googleFeed(): Promise<string> {
  const [items, details] = await feedData()
  return rssFeed(forSale(items), details, false)
}

/** Фид для Meta (Commerce Manager): формат Google, все товары в наличии, ссылки с utm и размером */
export async function metaFeed(): Promise<string> {
  const [items, details] = await feedData()
  return rssFeed(forSale(items), details, true)
}

function rssFeed(items: CatalogItem[], details: FeedDetails, ads: boolean): string {
  const out: string[] = []
  for (const i of items) {
    const [main, ...rest] = pictures(i)
    for (const o of offers(i)) {
      const sale = i.compare_at && i.compare_at > i.price
      out.push(`<item>
<g:id>${esc(o.id)}</g:id>
<g:item_group_id>${groupId(i.handle)}</g:item_group_id>
<title>${esc(i.title)}</title>
<description>${esc(describe(i, details[i.id], 5000))}</description>
<link>${esc(ads ? withUtm(url(i), o.size) : url(i))}</link>
<g:image_link>${esc(main)}</g:image_link>${rest.map((p) => `\n<g:additional_image_link>${esc(p)}</g:additional_image_link>`).join("")}
<g:availability>${o.preorder ? (i.preorder_starts ? "preorder" : "backorder") : "in_stock"}</g:availability>${o.preorder && i.preorder_starts ? `\n<g:availability_date>${i.preorder_starts}T00:00+06:00</g:availability_date>` : ""}
<g:price>${(sale ? i.compare_at! : i.price).toFixed(2)} RUB</g:price>${sale ? `\n<g:sale_price>${i.price.toFixed(2)} RUB</g:sale_price>` : ""}${i.brand ? `\n<g:brand>${esc(i.brand.name)}</g:brand>` : ""}
<g:condition>new</g:condition>
${details[i.id]?.gtin[o.id] ? `<g:gtin>${details[i.id].gtin[o.id]}</g:gtin>` : "<g:identifier_exists>no</g:identifier_exists>"}
<g:age_group>adult</g:age_group>
<g:gender>${GENDER_G[i.gender] ?? "unisex"}</g:gender>${i.color_name ? `\n<g:color>${esc(i.color_name)}</g:color>` : ""}${o.size ? `\n<g:size>${esc(o.size)}</g:size>` : ""}${i.category ? `\n<g:product_type>${esc(i.category.name)}</g:product_type>` : ""}
</item>`)
    }
  }
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">
<channel>
<title>${esc(SITE_NAME)}</title>
<link>${esc(SITE_URL)}</link>
<description>Оригинальная одежда, обувь и аксессуары</description>
${out.join("\n")}
</channel>
</rss>
`
}
