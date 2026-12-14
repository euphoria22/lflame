import { promoBlock } from "./promo-scope"

const v = (o: { price: number; compare?: number; preorder?: boolean; sizes?: string[]; camp?: string }) => ({
  id: "v1",
  metadata: { compare_at_price: o.compare ?? null, campaign_id: o.camp ?? null },
  prices: [{ amount: o.price, currency_code: "rub" }],
  product: { id: "p1", metadata: { preorder: o.preorder ?? false, preorder_sizes: o.sizes ?? [] } },
})

describe("promoBlock — промокоды не на предзаказ и не на товары распродажи", () => {
  it("обычный товар — промокод действует", () => {
    expect(promoBlock(v({ price: 10000 }), "rub", null)).toBeNull()
  })
  it("предзаказ — нет", () => {
    expect(promoBlock(v({ price: 10000, preorder: true }), "rub", null)).toBe("preorder")
  })
  it("предзаказ только на другой размер — этот размер обычный", () => {
    expect(promoBlock(v({ price: 10000, preorder: true, sizes: ["v2"] }), "rub", null)).toBeNull()
  })
  it("уценка из МойСклад (цена до скидки без распродажи) — промокод действует", () => {
    expect(promoBlock(v({ price: 8000, compare: 10000 }), "rub", null)).toBeNull()
  })
  it("товар распродажи, где промокоды разрешены, — да; где запрещены — нет", () => {
    expect(promoBlock(v({ price: 8000, compare: 10000, camp: "c1" }), "rub", { id: "c1", settings: { promo_codes: true } })).toBeNull()
    expect(promoBlock(v({ price: 8000, compare: 10000, camp: "c1" }), "rub", { id: "c1", settings: { promo_codes: false } })).toBe("sale")
  })
})
