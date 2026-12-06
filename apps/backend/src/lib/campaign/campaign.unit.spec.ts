import { campaignPrice, cleanSettings } from "."

const s = (o = {}) => cleanSettings(o)

describe("цена размера в акции", () => {
  it("цена таблицы как есть, если цена размера та же", () => {
    expect(campaignPrice(6990, { old: 6990, price: 2790 }, s())).toBe(2790)
  })
  it("другая цена размера — та же скидка, до 10 ₽", () => {
    expect(campaignPrice(7990, { old: 6990, price: 2790 }, s())).toBe(3190)
  })
  it("наценка 10% на цену таблицы, но не выше цены до акции", () => {
    expect(campaignPrice(6990, { old: 6990, price: 2790 }, s({ markup_pct: 10 }))).toBe(3070)
    expect(campaignPrice(6990, { old: 6990, price: 6500 }, s({ markup_pct: 20 }))).toBeNull()
  })
  it("округление «на 90»", () => {
    expect(campaignPrice(9990, { old: 9990, price: 6993 }, s({ rounding: "90" }))).toBe(6990)
  })
  it("скидка меньше минимальной — товар не участвует", () => {
    expect(campaignPrice(10000, { old: 10000, price: 9500 }, s({ min_discount_pct: 10 }))).toBeNull()
    expect(campaignPrice(10000, { old: 10000, price: 9000 }, s({ min_discount_pct: 10 }))).toBe(9000)
  })
})

import { campaignPrices2 } from "."
import { buildCaption } from "../telegram/post"

describe("секретная акция по промокоду", () => {
  const sec = cleanSettings({ promo_code: "tg sale", brand_pct: { MISBHV: 30, "Calvin Klein": 20, Прочие: 10 } })
  it("промокод приводится к виду TGSALE", () => expect(sec.promo_code).toBe("TGSALE"))
  it("в каталоге — скидка бренда, по промокоду — цена таблицы", () => {
    expect(campaignPrices2(10000, { old: 10000, price: 5000, brand: "MISBHV" }, sec)).toEqual({ price: 7000, promo: 5000 })
  })
  it("бренда нет в списке — скидка «Прочие»", () => {
    expect(campaignPrices2(10000, { old: 10000, price: 5000, brand: "Stussy" }, sec)).toEqual({ price: 9000, promo: 5000 })
  })
  it("цена таблицы не ниже каталожной — в каталоге цена таблицы, промокод не нужен", () => {
    expect(campaignPrices2(10000, { old: 10000, price: 8000, brand: "MISBHV" }, sec)).toEqual({ price: 8000, promo: null })
  })
  it("без промокода — цена таблицы сразу в каталоге", () => {
    expect(campaignPrices2(10000, { old: 10000, price: 5000, brand: "MISBHV" }, cleanSettings({}))).toEqual({ price: 5000, promo: null })
  })
  it("подпись поста: новая цена, старая зачёркнутая — скидка по акции до даты по промокоду", () => {
    const c = buildCaption({ handle: "x", title: "Худи", price: 7000, compare_at: 10000, preorder: false, outlet: false, description: null, specs: null, sizes: [{ size: "M", in_stock: true }], images: [],
      secret: { price: 3000, old: 10000, label: "Финальная распродажа", until: "15 января", code: "TGSALE" } }, { site: "https://laflamme.ru", contact: "@laflamme" })
    expect(c).toContain("<b>3 000 ₽</b> <b><s>10 000 ₽</s></b> — скидка 70% по акции «Финальная распродажа» до 15 января по промокоду <b>TGSALE</b>")
  })
})

describe("скидка бренда не ниже цены таблицы", () => {
  const sec = cleanSettings({ promo_code: "TG", brand_pct: { "Calvin Klein": 20 } })
  it("в таблице скидки нет (своя 0% / защита от минуса) — в каталоге цена таблицы, а не −20%", () => {
    expect(campaignPrices2(12790, { old: 12790, price: 12790, brand: "Calvin Klein" }, sec)).toBeNull()
  })
  it("в таблице скидка меньше бренда — в каталоге цена таблицы", () => {
    expect(campaignPrices2(10000, { old: 10000, price: 9000, brand: "Calvin Klein" }, sec)).toEqual({ price: 9000, promo: null })
  })
  it("своей скидки нет — цена таблицы = скидка бренда", () => {
    expect(campaignPrices2(10000, { old: 10000, price: 8000, brand: "Calvin Klein" }, sec)).toEqual({ price: 8000, promo: null })
  })
})

describe("предзаказы в акции", () => {
  it("по умолчанию скидка на предзаказы выключена", () => {
    expect(cleanSettings({}).preorders).toBe(false)
    expect(cleanSettings({ preorders: true }).preorders).toBe(true)
  })
})

describe("в таблице скидки нет — скидку бренда не ставим", () => {
  it("кардиган C.P. Company 27 990 без скидки в таблице", () => {
    const s = cleanSettings({ promo_code: "FINAL26", brand_pct: { "C.P. Company": 15 } })
    expect(campaignPrices2(27990, { old: 27990, price: 27990, brand: "C.P. Company" }, s)).toBeNull()
  })
})
