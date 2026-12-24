import assert from "node:assert/strict"
import { test } from "node:test"

import { productDescription, productTitle, type MetaProduct } from "../product-meta"

/** Правила title и description товаров (ТЗ, п. 7.5). Примеры — настоящие карточки. Запуск: npm test */
const item = (title: string, brand: string, x: Partial<MetaProduct> = {}): MetaProduct => ({
  title, brand: { handle: "b", name: brand } as MetaProduct["brand"], gender: "men", color_name: null, price: 5890, compare_at: 16790, in_stock: true, preorder: false, outlet: false, description: null, specs: null, ...x,
})
const plain = (s: string) => s.replace(/\u00a0/g, " ")

test("«купить» — только когда товар можно купить", () => {
  const ring = item("Кольцо MISBHV Armor Ring Silver", "MISBHV")
  assert.equal(productTitle(ring), "Кольцо MISBHV Armor Ring Silver — купить | Laflamme")
  assert.equal(productTitle({ ...ring, in_stock: false }), "Кольцо MISBHV Armor Ring Silver | Laflamme")
  assert.equal(productTitle({ ...ring, preorder: true }), "Кольцо MISBHV Armor Ring Silver — предзаказ | Laflamme")
  // Карточка с признаком предзаказа, но без остатков — распродана
  assert.equal(productTitle({ ...ring, in_stock: false, preorder: true }), "Кольцо MISBHV Armor Ring Silver | Laflamme")
  assert.match(productDescription({ ...ring, in_stock: false }), /Нет в наличии/)
  assert.doesNotMatch(productDescription({ ...ring, in_stock: false }), /₽|Доставка/)
})

test("название целиком, цвет в роде вещи, без «Black, чёрный»", () => {
  const long = "Свитшот C.P. Company Brushed and Emerized Diagonal Fleece Mixed Boxy Lens Half Zip Sweatshirt Fallen Rock"
  assert.equal(productTitle(item(long, "C.P. Company", { color_name: "Бежевый" })), `${long}, бежевый`)
  assert.equal(productTitle(item("Сумка Ugg X Telfar Medium Crinkle Taxi", "UGG", { color_name: "Жёлтый", gender: "women" })), "Сумка Ugg X Telfar Medium Crinkle Taxi, жёлтая женская | Laflamme")
  assert.doesNotMatch(productTitle(item("Худи Diesel S-Boxt-Hood Black", "Diesel", { color_name: "Чёрный" })), /чёрн/)
})

test("спорный цвет не пишется", () => {
  for (const [title, color, specs] of [["Рубашка Carhartt WIP Hadley Check Shirt Jura Green", "Серый", null], ["Кеды Polo Ralph Lauren Court VLC Blue/White", "Белый", null], ["Пуховик Emporio Armani Milano Logo Nylon Jacket Verde Militare", "Серый", "Цвет: Verde Militare"]] as const) {
    const p = item(title, "Carhartt WIP", { color_name: color, specs })
    assert.doesNotMatch(productTitle(p) + productDescription(p), /сер(ый|ая|ое)|бел(ый|ые)/i)
  }
})

test("состав — с ролью материала", () => {
  const d = (specs: string) => plain(productDescription(item("Пуховик Calvin Klein Down", "Calvin Klein", { specs })))
  assert.match(d("Состав: внешняя ткань — 100% полиэстер; наполнитель — 80% утиный пух, 20% перо."), /верх — 100% полиэстер, наполнитель — 80% утиный пух, 20% перо/)
  assert.match(d("Состав: 100% полиэстер; утеплитель: 75% утиный пух, 25% перо"), /100% полиэстер, утеплитель — 75% утиный пух, 25% перо/)
  assert.match(d("Состав: основная ткань — 100% хлопок; подкладка капюшона — 65% полиэстер, 35% хлопок"), /основная ткань — 100% хлопок/)
  assert.doesNotMatch(d("Состав: Верхний слов - 100% полиамид, Подкладка - 100% полиэстер, Воротник - 99% полиэстер, 1% эластан"), /слов|полиамид|полиэстер/)
  assert.match(d("Состав: основной материал: PU; подкладка: 100% полиэстер"), /основной материал — PU/)
  assert.match(d("Состав: 99% хлопок 1% эластан"), /99% хлопок, 1% эластан/)
})

test("предложение не рвётся на инициалах", () => {
  const p = item("Пуховик C.P. Company D.D. Shell Hooded Lens Down Jacket Orion Blue", "C.P. Company", { description: "Пуховик из сверхлёгкого нейлонового микрорипстопа D.D. Shell плотностью 7 ден. Пух заправлен прямо в оболочку." })
  assert.match(productDescription(p), /микрорипстопа D\.D\. Shell плотностью 7 ден\. /)
})

test("противоречия карточки не попадают в описание", () => {
  const briefs = item("Мужские трусы боксеры-брифы Calvin Klein Cotton Classics Breezy Blue Multi", "Calvin Klein", { description: "Набор из пяти боксеров-транков из 100% хлопка: мягкие и пропускают воздух.", specs: "Состав: 100% хлопок\nКрой: Mid Rise\nДетали: комплект из 5 боксеров, мягкий хлопок" })
  assert.match(productDescription(briefs), /^Набор из 5 боксеров Calvin Klein Cotton Classics Breezy Blue Multi: 100% хлопок, посадка Mid Rise\./)
  const crew = item("Свитшот Tommy Hilfiger Varsity Tommy Logo Fleece Sweatshirt Stone", "Tommy Hilfiger", { description: "Свитшот с молнией до груди из мягкого флиса с начесом и гладкой лицевой стороной.", specs: "Детали: круглый вырез; рукава реглан" })
  assert.doesNotMatch(productDescription(crew), /молни/)
  const low = item("Мужские трусы боксеры-транки Calvin Klein Microfiber Stretch Low Rise Mint", "Calvin Klein", { specs: "Крой: Mid Rise\nДетали: комплект из 3 боксеров" })
  assert.doesNotMatch(productDescription(low), /Mid Rise/)
})

test("одинаковые модели различаются настоящим кроем", () => {
  const polo = (name: string, fit: string) => productDescription(item(name, "C.P. Company", { color_name: "Хаки", description: "Поло с коротким рукавом из эластичного хлопкового пике с аккуратным логотипом на груди.", specs: `Состав: 95% хлопок, 5% эластан\nКрой: ${fit}` }))
  assert.match(polo("Поло C.P. Company Stretch Piquet Ivy Green", "Regular Fit"), /Ivy Green, хаки: 95% хлопок, 5% эластан, посадка Regular Fit/)
  assert.match(polo("Поло C.P. Company Stretch Piquet Slim Ivy Green", "Slim Fit"), /Slim Ivy Green, хаки: 95% хлопок, 5% эластан, посадка Slim Fit/)
})

test("деталь не рвётся посреди фразы", () => {
  const p = item("Очки AVAVAV Panda Black", "AVAVAV", { specs: "Детали: объемная оправа с дизайном, вдохновленным глазами панды" })
  assert.match(productDescription(p), /оправа с дизайном, вдохновленным глазами панды/)
})
