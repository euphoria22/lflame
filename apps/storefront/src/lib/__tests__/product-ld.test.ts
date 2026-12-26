import assert from "node:assert/strict"
import { test } from "node:test"

import { futureDate, salePreorder } from "../preorder"
import { googleCategory } from "../google-category"
import { productJsonLd } from "../product-ld"
import { SITE_URL } from "../site"
import { rssXml, yandexXml } from "../feed-xml"
import { feedText } from "../product-specs"
import { variantFromLink } from "../size-link"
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
  // Плашка «Размеры … ещё едут» — только про размеры, которые можно заказать
  assert.deepEqual(p.preorder_sizes, ["XL"])
  const gone = product([v("M", 0), v("XL", 0, { preorder: true })], { preorder_sizes: ["XL"], preorder_date: "2026-12-31" })
  assert.deepEqual(gone.preorder_sizes, [])
  assert.deepEqual(ld(gone).hasVariant!.map((x) => short(x.offers)), [["OutOfStock", undefined], ["OutOfStock", undefined]])
})

test("прошедшая и неверная дата не выводятся", () => {
  assert.equal(futureDate("2026-12-24", NOW), null)
  assert.equal(futureDate("2026-12-25", NOW), "2026-12-25")
  assert.equal(futureDate("скоро", NOW), null)
  // В Омске уже 26-е, хотя по UTC ещё 25-е
  assert.equal(futureDate("2026-12-25", Date.parse("2026-12-25T19:00:00Z")), null)
  assert.deepEqual(short(ld(product([v("M", 1)], { preorder: true, preorder_date: "2026-11-01" })).offers), ["PreOrder", undefined])
})

test("группа размеров: предложение у каждого размера, общего AggregateOffer нет", () => {
  const d = ld(product([v("42 EU", 1), v("43 EU", 1, { price: 10990, gtin: "4006381333931" })]), 2)
  assert.deepEqual([d["@type"], d.offers], ["ProductGroup", undefined])
  assert.ok(!JSON.stringify(d).includes("AggregateOffer"))
  assert.deepEqual(d.hasVariant!.map((x) => [x["@type"], x.offers["@type"], x.offers.price, x.description, (x.brand as { name: string }).name]), [["Product", "Offer", 9990, "Текст.", "C.P. Company"], ["Product", "Offer", 10990, "Текст.", "C.P. Company"]])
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

test("размер из ссылки: закончившийся тоже выбирается", () => {
  const vs = [v("S", 0), v("M", 1), v("42 EU", 0)]
  assert.equal(variantFromLink(vs, "?size=S")?.available, 0)
  assert.equal(variantFromLink(vs, "?utm_source=x&size=42%20EU")?.size, "42 EU")
  assert.equal(variantFromLink(vs, "?size=XXL"), undefined)
  assert.equal(variantFromLink(vs, ""), undefined)
})

/** Предложения выгрузки: размер → [наличие, дата, ссылка, есть ли gtin] */
const rows = (xml: string) => xml.split("<item>").slice(1).map((x) => ["size", "availability", "availability_date"].map((t) => x.match(new RegExp(`<g:${t}>(.*?)</g:${t}>`))?.[1]))

test("выгрузки: дата предзаказа прошла в полночь по Омску — в Google не передаём, статус не подменяем", () => {
  const make = (now: string) => {
    const p = product([v("S", 0), v("M", 3), v("XL", 1, { preorder: true })], { preorder_sizes: ["XL"], preorder_date: "2026-12-31", thumbnail: "https://img/1.jpg" })
    return [salePreorder({ ...p, sizes: p.variants.map((x) => ({ size: x.size, in_stock: x.available > 0, variant_id: x.id, preorder: x.preorder })) }, Date.parse(now))]
  }
  const before = make("2026-12-31T17:59:00Z"), after = make("2026-12-31T18:01:00Z")
  assert.deepEqual(rows(rssXml(before, {}, "google")), [["M", "in_stock", undefined], ["XL", "preorder", "2026-12-31T00:00+06:00"]])
  assert.deepEqual(rows(rssXml(after, {}, "google")), [["M", "in_stock", undefined]])
  assert.deepEqual(rows(rssXml(after, {}, "meta")), [["M", "in_stock", undefined], ["XL", "preorder", undefined]])
  assert.equal(yandexXml(after, {}).match(/available="false"/g)?.length, 1)
  assert.ok(rssXml(before, {}, "google").includes(`<link>${SITE_URL}/product/tovar?size=XL</link>`))
})

test("выгрузки: нет штрихкодов или запрос не удался — ни gtin, ни identifier_exists", () => {
  const p = [product([v("M", 1)], { thumbnail: "https://img/1.jpg" })].map((x) => ({ ...x, sizes: [{ size: "M", in_stock: true, variant_id: "v_M" }] }))
  for (const t of ["google", "meta"] as const) {
    assert.doesNotMatch(rssXml(p, {}, t), /identifier_exists|g:gtin/)
    assert.match(rssXml(p, { p: { description: null, specs: null, gtin: { v_M: "4006381333931" } } }, t), /<g:gtin>4006381333931<\/g:gtin>/)
  }
})

type Shop = Parameters<typeof productJsonLd>[2]
const FREE = { free_shipping_from: 20000, free_shipping_methods: ["cdek-pvz"] } as unknown as Shop
type Terms = { shippingDetails: { shippingRate?: { value: number }; deliveryTime: Record<string, unknown> }; hasMerchantReturnPolicy: Record<string, unknown> }
const none = { summary: { count: 0, average: 0 }, reviews: [] } as unknown as Parameters<typeof productJsonLd>[1]
const offers = (p: CatalogProduct, shop: Shop = FREE) => {
  const d = productJsonLd(p, none, shop) as unknown as Node
  return (d.hasVariant ?? [d]).map((x) => x.offers as unknown as Terms)
}

test("возврат: покупатель сам платит перевозчику — без суммы", () => {
  for (const o of offers(product([v("S", 1), v("M", 0)]))) {
    assert.equal(o.hasMerchantReturnPolicy.returnFees, "https://schema.org/ReturnFeesCustomerResponsibility")
    assert.equal("returnShippingFeesAmount" in o.hasMerchantReturnPolicy, false)
    assert.deepEqual([o.hasMerchantReturnPolicy.merchantReturnDays, o.hasMerchantReturnPolicy.returnMethod], [7, "https://schema.org/ReturnByMail"])
  }
})

test("срок передачи перевозчику — только у размера в наличии", () => {
  const day = (minValue: number, maxValue: number) => ({ "@type": "QuantitativeValue", minValue, maxValue, unitCode: "DAY" })
  const times = (p: CatalogProduct) => offers(p).map((o) => o.shippingDetails.deliveryTime.handlingTime)
  const mixed = product([v("S", 0), v("M", 3), v("XL", 1, { preorder: true }), v("XXL", 0, { preorder: true })], { preorder_sizes: ["XL", "XXL"], preorder_date: "2026-12-31" })
  assert.deepEqual(times(mixed), [undefined, day(0, 1), undefined, undefined])
  assert.deepEqual(times(product([v("M", 1)], { preorder: true, preorder_date: "2027-01-20" })), [undefined])
  assert.deepEqual(times(product([v("M", 0)])), [undefined])
  for (const o of offers(mixed)) assert.deepEqual(o.shippingDetails.deliveryTime.transitTime, day(1, 6))
})

test("стоимость доставки — ноль от порога, ниже порога не выдумываем", () => {
  const rate = (price: number, shop?: Shop) => offers(product([v("M", 1, { price })]), shop)[0].shippingDetails.shippingRate?.value
  assert.deepEqual([rate(19999), rate(20000), rate(20001)], [undefined, 0, 0])
  assert.equal(rate(30000, { ...FREE, free_shipping_from: 0 } as Shop), undefined)
  assert.equal(rate(30000, { ...FREE, free_shipping_methods: ["pochta"] } as Shop), undefined)
})

test("категория: код Google по типу вещи, раздел — у группы; неоднозначное не угадываем", () => {
  const code = (t: string) => googleCategory(t)?.codeValue
  assert.deepEqual(["Куртка Calvin Klein", "Утепленный бомбер Calvin Klein", "Утепленный жилет Calvin Klein Puffer Vest", "Джинсовая куртка Carhartt WIP", "Джинсы Diesel", "Шорты C.P. Company Eco-Chrome R Short Swim Blue", "Шорты Market", "Топ AVAVAV", "Худи шерпа Calvin Klein", "Женские трусы-стринги Calvin Klein", "Балаклава C.P. Company", "Бейсболка Oakley", "Рюкзак Diesel", "Сумка C.P. Company Nylon B Lens Waist Bag Black", "Кеды Nike"].map(code),
    ["5598", "5598", "1831", "5598", "204", "211", "207", "212", "212", "2562", "1786", "173", "100", "104", "187"])
  // сумки: только проверенные модели, раздел целиком код не получает
  for (const t of ["Сумка MISBHV Hobo Suede Bag Brown", "Сумка Misbhv Nylon Monogram Shoulder Bag Mini Black", "Сумка MISBHV London Mini Bag Black", "Сумка Calvin Klein All Day Saddle Black", "Сумка Calvin Klein Knotted Shoulder Bag Crockery", "Сумка Carhartt WIP Essential Handbag Black"]) assert.equal(code(t), "3032", t)
  assert.deepEqual(["Картхолдер Diesel Black", "Очки AVAVAV Panda Black", "Сумка Stone Island 9200014 COATED NYLON METAL IN ECONYL Black"].map(code), ["2668", "178", "104"])
  // новая расцветка проверенной модели код получает
  for (const t of ["Сумка MISBHV London Bag", "Сумка MISBHV London Bag Dark Green", "Сумка MISBHV London Bag Red & White Trim", "Сумка Calvin Klein All Day Saddle Off-White", "Сумка Carhartt WIP Essential Handbag Black/Tan"]) assert.equal(code(t), "3032", t)
  // общее начало названия — не та же модель
  for (const t of ["Сумка MISBHV London Backpack Black", "Сумка MISBHV London Bag Backpack Black", "Сумка MISBHV London Bagpack Black", "Сумка MISBHV London Tote Bag Black", "Сумка MISBHV London Mini Backpack Black", "Сумка MISBHV Hobo Backpack Black", "Сумка MISBHV Jacquard Monogram Shoulder Bag Large Black", "Сумка Calvin Klein Knotted Shoulder Tote Black",
    "Сумка Calvin Klein All Day Saddle Belt Bag Black", "Сумка Calvin Klein Drawstring Crossbody Backpack Black", "Сумка Carhartt WIP Essential Handbag Organizer Black", "Сумка Другой Бренд London Bag Black", "Картхолдер Другой Бренд", "Картхолдер Diesel Travel Case Black", "Очки AVAVAV Panda Case Black", "Очки AVAVAV Pandora Black", "Сумка Stone Island 9200014 Backpack Black", "Сумка Stone Island 92000140 COATED NYLON METAL IN ECONYL Black"]) assert.equal(code(t), undefined, t)
  for (const t of ["Сумка Nike", "Сумка Calvin Klein Slim Reporter Bag Black", "Сумка Calvin Klein Drawstring Tote Bag Black", "Сумка Carhartt WIP Essentials Bag Small Peanut", "Сумка Carhartt WIP Kickflip Shoulder Bag Black", "Сумка Diesel RAVE CROSSBODY Black", "Сумка Stone Island 9200015 COATED NYLON METAL", "Сумка Ugg X Telfar Small Fleece", "Сумка-рюкзак C.P. Company", "Клатч Calvin Klein", "Очки Nike", "Набор футболок Calvin Klein 3-Pack", "Олимпийка Calvin Klein Tech Knit Track Black", "Топпер Nike"]) assert.equal(code(t), undefined, t)

  const category = { handle: "golovnye-ubory", name: "Головные уборы" } as CatalogProduct["category"]
  const cats = (title: string, sizes: string[]) => {
    const d = productJsonLd(product(sizes.map((s) => v(s, 1)), { title, category }), none, FREE) as unknown as Node
    return [d.category, d.hasVariant?.[0].category].map((c) => (c as { codeValue?: string })?.codeValue ?? c)
  }
  assert.deepEqual(cats("Балаклава Nike", ["S", "M"]), ["Головные уборы", "1786"])
  assert.deepEqual(cats("Балаклава Nike", ["One Size"]), ["1786", undefined])
  assert.deepEqual(cats("Сумка Nike", ["S", "M"]), ["Головные уборы", undefined])
  assert.deepEqual(cats("Сумка Nike", ["One Size"]), ["Головные уборы", undefined])
})
