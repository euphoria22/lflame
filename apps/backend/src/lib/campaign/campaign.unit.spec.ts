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
