import { pickRule, PriceRule, wholesalePrice } from "../pricing"

const cfg = { transfer_pct: 10, no_cost_discount_pct: 30, rounding: 10 }
const r = (o: Partial<PriceRule>): PriceRule => ({ partner_id: null, brand: null, category: null, mode: "markup_cost", value: 30, ...o })

describe("оптовая цена", () => {
  it("наценка на закупку, перевод +10%, округление вверх до 10 ₽", () => {
    const p = wholesalePrice({ retail: 30000, cost: 10000, brand: "misbhv", category: "kurtki" }, "p1", [r({ value: 35 })], cfg)
    expect(p.cash).toBe(13500)
    expect(p.transfer).toBe(14850)
  })
  it("скидка от розницы", () => {
    const p = wholesalePrice({ retail: 9990, cost: null, brand: null, category: null }, "p1", [r({ mode: "discount_retail", value: 40 })], cfg)
    expect(p.cash).toBe(6000)
  })
  it("самое точное правило: партнёр важнее общего, бренд важнее категории, бренд+категория важнее всего", () => {
    const rules = [
      r({ value: 50 }), r({ brand: "misbhv", value: 40 }), r({ category: "kurtki", value: 45 }),
      r({ partner_id: "p1", value: 25 }), r({ partner_id: "p1", category: "kurtki", value: 22 }),
      r({ partner_id: "p1", brand: "misbhv", value: 20 }), r({ partner_id: "p1", brand: "misbhv", category: "kurtki", value: 15 }),
    ]
    expect(pickRule(rules, "p1", "misbhv", "kurtki")?.value).toBe(15)
    expect(pickRule(rules, "p1", "misbhv", "bryuki")?.value).toBe(20)
    expect(pickRule(rules, "p1", "diesel", "kurtki")?.value).toBe(22)
    expect(pickRule(rules, "p1", "diesel", "bryuki")?.value).toBe(25)
    expect(pickRule(rules, "p2", "misbhv", "kurtki")?.value).toBe(40)
    expect(pickRule(rules, "p2", "diesel", "kurtki")?.value).toBe(45)
    expect(pickRule(rules, "p2", "diesel", "bryuki")?.value).toBe(50)
  })
  it("не ниже закупки и не выше розницы", () => {
    const low = wholesalePrice({ retail: 10000, cost: 8000, brand: null, category: null }, "p1", [r({ mode: "discount_retail", value: 50 })], cfg)
    expect(low.cash).toBe(8000)
    expect(low.below_cost).toBe(true)
    const high = wholesalePrice({ retail: 10000, cost: 9000, brand: null, category: null }, "p1", [r({ value: 50 })], cfg)
    expect(high.cash).toBe(10000)
  })
  it("нет закупки при правиле наценки — скидка от розницы из настроек", () => {
    const p = wholesalePrice({ retail: 10000, cost: null, brand: null, category: null }, "p1", [r({ value: 30 })], cfg)
    expect(p.cash).toBe(7000)
    expect(p.transfer).toBe(7700)
  })
  it("дропшиппинг: правило «только дроп» важнее общего, на опт не влияет", () => {
    const rules = [r({ mode: "discount_retail", value: 30 }), r({ partner_id: "p1", mode: "discount_retail", value: 35 }), r({ partner_id: "p1", scope: "dropship", mode: "discount_retail", value: 22 }), r({ scope: "dropship", brand: "misbhv", value: 99 })]
    expect(wholesalePrice({ retail: 10000, cost: null, brand: "diesel", category: null }, "p1", rules, cfg, "dropship").cash).toBe(7800)
    expect(wholesalePrice({ retail: 10000, cost: null, brand: "diesel", category: null }, "p1", rules, cfg).cash).toBe(6500)
    expect(wholesalePrice({ retail: 10000, cost: null, brand: "diesel", category: null }, "p2", rules, cfg, "dropship").cash).toBe(7000)
  })
  it("нет себестоимости при правиле «себестоимость + %» — цена требует уточнения", () => {
    expect(wholesalePrice({ retail: 9990, cost: null, brand: null, category: null }, "p1", [r({ value: 20 })], cfg).ask).toBe(true)
    expect(wholesalePrice({ retail: 9990, cost: 4566, brand: null, category: null }, "p1", [r({ value: 20 })], cfg).cash).toBe(5480)
    // Опт без себестоимости — уточнение при любом правиле; дроп от розницы — можно
    expect(wholesalePrice({ retail: 9990, cost: null, brand: null, category: null }, "p1", [r({ mode: "discount_retail", value: 22 })], cfg).ask).toBe(true)
    expect(wholesalePrice({ retail: 9990, cost: null, brand: null, category: null }, "p1", [r({ mode: "discount_retail", value: 22 })], cfg, "dropship").ask).toBe(false)
    expect(wholesalePrice({ retail: 9990, cost: null, brand: null, category: null }, "p1", [r({ value: 20 })], cfg, "dropship").ask).toBe(true)
  })
})

describe("правило для предзаказа", () => {
  const rules: PriceRule[] = [
    { partner_id: "p1", brand: null, category: null, mode: "discount_retail", value: 22, scope: "dropship" },
    { partner_id: "p1", brand: null, category: null, mode: "discount_retail", value: 10, scope: "dropship", preorder: true },
    { partner_id: null, brand: null, category: null, mode: "discount_retail", value: 5, preorder: true },
  ]
  it("дроп-предзаказ — своя скидка партнёра, обычный товар — обычная", () => {
    expect(pickRule(rules, "p1", "misbhv", "kurtki", "dropship", true)?.value).toBe(10)
    expect(pickRule(rules, "p1", "misbhv", "kurtki", "dropship", false)?.value).toBe(22)
  })
  it("правило предзаказа не действует на товар в наличии", () => {
    expect(pickRule(rules, "p2", null, null, "wholesale", false)).toBeNull()
    expect(pickRule(rules, "p2", null, null, "wholesale", true)?.value).toBe(5)
  })
  it("дроп: правило «только предзаказ» (−15%) важнее общего дропа (−22%) у того же партнёра", () => {
    const rules: PriceRule[] = [
      { partner_id: "p1", brand: null, category: null, mode: "discount_retail", value: 22, scope: "dropship" },
      { partner_id: "p1", brand: null, category: null, mode: "markup_cost", value: 25, scope: "wholesale" },
      { partner_id: "p1", brand: null, category: null, mode: "discount_retail", value: 15, scope: "dropship", preorder: true },
    ]
    const cfg = { transfer_pct: 10, no_cost_discount_pct: 30, rounding: 10 }
    const item = { retail: 12000, cost: 5000, brand: "cp-company", category: "hats" }
    expect(wholesalePrice({ ...item, preorder: true }, "p1", rules, cfg, "dropship").cash).toBe(10200)
    expect(wholesalePrice({ ...item, preorder: false }, "p1", rules, cfg, "dropship").cash).toBe(9360)
  })
})
