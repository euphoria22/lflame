import { currentPreorderDate } from "../preorder"
import { overduePreorders } from "../preorder-dates"

const item = (x: object = {}) => ({ id: "p", handle: "kurtka", title: "Куртка", in_stock: true, preorder: false, preorder_sizes: ["XL"], preorder_date: "2026-12-31", sizes: [{ size: "S", in_stock: false }, { size: "M", in_stock: true }, { size: "XL", in_stock: true }], ...x })
// 31 декабря 23:59 и 1 января 00:01 по Омску (UTC+6)
const before = Date.parse("2026-12-31T17:59:00Z"), after = Date.parse("2026-12-31T18:01:00Z")

describe("Предзаказ: дата поступления прошла", () => {
  it("граница — полночь по Омску", () => {
    expect(currentPreorderDate("2026-12-31", before)).toBe("2026-12-31")
    expect(currentPreorderDate("2026-12-31", after)).toBeNull()
    expect(currentPreorderDate("скоро", before)).toBeNull()
    expect(currentPreorderDate(null, before)).toBeNull()
  })
  it("после полуночи — в список, только размеры предзаказа в наличии", () => {
    expect(overduePreorders([item()], before)).toEqual([])
    expect(overduePreorders([item()], after)).toEqual([{ id: "p", handle: "kurtka", title: "Куртка", sizes: ["XL"], date: "2026-12-31" }])
    expect(overduePreorders([item({ preorder: true, preorder_sizes: [], preorder_date: null })], before)[0]).toMatchObject({ sizes: ["M", "XL"], date: null })
  })
  it("обычные и распроданные товары не беспокоят", () => {
    expect(overduePreorders([item({ preorder_sizes: [] }), item({ in_stock: false }), item({ sizes: [{ size: "M", in_stock: true }, { size: "XL", in_stock: false }] })], after)).toEqual([])
  })
})
