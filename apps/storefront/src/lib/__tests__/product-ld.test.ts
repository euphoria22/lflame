import assert from "node:assert/strict"
import { test } from "node:test"

import { futureDate, salePreorder } from "../preorder"
import { productJsonLd } from "../product-ld"
import { SITE_URL } from "../site"
import { feedText } from "../product-specs"
import type { CatalogProduct, CatalogVariant } from "../types"

/** Микроразметка товара (ТЗ, п. 7.7) и предзаказ на витрине (п. 2.3). Запуск: npm test */
const NOW = Date.parse("2026-12-25T12:00:00Z")
const v = (size: string, available: number, x: Partial<CatalogVariant> = {}): CatalogVariant => ({ id: `v_${size}`, size, sku: `sku-${size}`, price: 9990, compare_at: null, available, ...x })
const product = (variants: CatalogVariant[], x: Partial<CatalogProduct> = {}) =>
  salePreorder({
    id: "p", handle: "tovar", title: "Балаклава C.P. Company Gauze White", brand: { handle: "cp", name: "C.P. Company" }, category: null, gender: "men", color: null, color_name: "Белый",
    thumbnail: null, hover_image: null, images: ["https://img/1.jpg"], price: 9990, compare_at: null, sizes: variants.map((y) => ({ size: y.size, in_stock: y.available > 0 })), in_stock: variants.some((y) => y.available > 0),
    created_at: "", updated_at: "", description: "Текст.", brand_description: null, status: "published", discontinued: false, variants, ...x,
  } as CatalogProduct, NOW)
type Node = Record<string, unknown> & { offers: Record<string, unknown>; hasVariant?: (Record<string, unknown> & { offers: Record<string, unknown> })[] }
const ld = (p: CatalogProduct, count = 0) =>
  productJsonLd(p, { summary: { count, average: 5 }, reviews: [] } as unknown as Parameters<typeof productJsonLd>[1], { free_shipping_from: 0, free_shipping_methods: [] } as unknown as Parameters<typeof productJsonLd>[2]) as unknown as Node
const short = (o: Record<string, unknown>) => [String(o.availability).split("/").pop(), o.availabilityStarts]

test("предзаказ → ноль при сохранённой дате → снова доступен", () => {
  const flags = { preorder: true, preorder_date: "2027-01-20" }
  const open = product([v("One Size", 2)], flags)
  assert.deepEqual(short(ld(open).offers), ["PreOrder", "2027-01-20"])
  assert.equal(open.preorder, true)

  const sold = product([v("One Size", 0)], flags)
  assert.deepEqual(short(ld(sold).offers), ["OutOfStock", undefined])
  // На странице: ни «Предзаказ», ни «Оформите заказ сейчас»; сама дата в карточке цела
  assert.equal(sold.preorder, false)
  assert.equal(sold.preorder_date, "2027-01-20")

  assert.deepEqual(short(ld(product([v("One Size", 1)], flags)).offers), ["PreOrder", "2027-01-20"])
  assert.deepEqual(short(ld(product([v("One Size", 1)])).offers), ["InStock", undefined])
})

test("у каждого размера свой статус", () => {
  const p = product([v("S", 0), v("M", 3), v("XL", 1, { preorder: true }), v("XXL", 0, { preorder: true })], { preorder_sizes: ["XL", "XXL"], preorder_date: "2026-12-31" })
  const d = ld(p)
  assert.deepEqual(d.hasVariant!.map((x) => short(x.offers)), [["OutOfStock", undefined], ["InStock", undefined], ["PreOrder", "2026-12-31"], ["OutOfStock", undefined]])
  assert.deepEqual(short(d.offers), ["InStock", undefined])
  // Плашка «Размеры … ещё едут» — только про размеры, которые можно заказать
  assert.deepEqual(p.preorder_sizes, ["XL"])
  const gone = product([v("M", 0), v("XL", 0, { preorder: true })], { preorder_sizes: ["XL"], preorder_date: "2026-12-31" })
  assert.deepEqual(gone.preorder_sizes, [])
  assert.deepEqual(short(ld(gone).offers), ["OutOfStock", undefined])
})

test("прошедшая и неверная дата не выводятся", () => {
  assert.equal(futureDate("2026-12-24", NOW), null)
  assert.equal(futureDate("2026-12-25", NOW), "2026-12-25")
  assert.equal(futureDate("скоро", NOW), null)
  // В Омске уже 26-е, хотя по UTC ещё 25-е
  assert.equal(futureDate("2026-12-25", Date.parse("2026-12-25T19:00:00Z")), null)
  assert.deepEqual(short(ld(product([v("M", 1)], { preorder: true, preorder_date: "2026-11-01" })).offers), ["PreOrder", undefined])
})

test("группа размеров: общее предложение для Яндекса, свой адрес и артикул у каждого размера", () => {
  const d = ld(product([v("42 EU", 1), v("43 EU", 1, { price: 10990, gtin: "4006381333931" })]), 2)
  assert.deepEqual(d["@type"], ["Product", "ProductGroup"])
  assert.deepEqual([d.offers["@type"], d.offers.lowPrice, d.offers.highPrice, d.offers.offerCount], ["AggregateOffer", 9990, 10990, 2])
  assert.ok(d.aggregateRating)
  assert.equal(d.variesBy, "https://schema.org/size")
  assert.equal(d.hasVariant![0].offers.url, `${SITE_URL}/product/tovar?size=42%20EU`)
  assert.deepEqual(d.hasVariant!.map((x) => [x.sku, x.gtin]), [["sku-42 EU", undefined], ["sku-43 EU", "4006381333931"]])
})

test("один размер — обычный Product с Offer", () => {
  const d = ld(product([v("One Size", 1)]))
  assert.deepEqual([d["@type"], d.offers["@type"], d.sku, d.size, d.hasVariant], ["Product", "Offer", "sku-One Size", undefined, undefined])
  assert.equal(ld(product([v("M", 1)])).size, "M")
})

test("описание в выгрузках: своё, целыми предложениями; не описание — своя строка", () => {
  const good = "Чёрная куртка из плотного хлопка с вельветовым воротником. Подкладка из шерсти сохраняет тепло."
  assert.equal(feedText(good, "Куртка", 3000), good)
  assert.equal(feedText(good, "Куртка", 80), "Чёрная куртка из плотного хлопка с вельветовым воротником.")
  assert.equal(feedText("Кроссовки New Balance 1906D Reflection\nТаблица размеров", "Кроссовки New Balance 1906D Reflection", 3000), null)
  assert.equal(feedText("Оригинальный товар бренда Diesel. Доставка по России, обмен и возврат в магазине.", "Куртка", 3000), null)
})
