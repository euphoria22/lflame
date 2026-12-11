import { isPreorderVariant, preorderVariantIds, wholePreorder } from "../preorder"
import { sizeLines } from "../../telegram/post"

describe("предзаказ по размерам", () => {
  const all = { preorder: true }
  const xl = { preorder: true, preorder_sizes: ["v_xl"] }
  it("без списка — все размеры, со списком — только отмеченные", () => {
    expect(isPreorderVariant(all, "v_m")).toBe(true)
    expect(isPreorderVariant(xl, "v_m")).toBe(false)
    expect(isPreorderVariant(xl, "v_xl")).toBe(true)
    expect(isPreorderVariant({ preorder: false, preorder_sizes: ["v_xl"] }, "v_xl")).toBe(false)
    expect(preorderVariantIds({ preorder_sizes: "x" })).toEqual([])
  })
  it("карточка целиком — предзаказ, когда все размеры в наличии отмечены", () => {
    expect(wholePreorder(all, [{ id: "v_m", in_stock: true }])).toBe(true)
    expect(wholePreorder(xl, [{ id: "v_m", in_stock: true }, { id: "v_xl", in_stock: true }])).toBe(false)
    // Обычные M раскупили — осталась только XL под предзаказ
    expect(wholePreorder(xl, [{ id: "v_m", in_stock: false }, { id: "v_xl", in_stock: true }])).toBe(true)
  })
  it("подпись поста: в наличии и под предзаказ — отдельными строками", () => {
    const lines = sizeLines({ preorder: false, preorder_date: null, sizes: [{ size: "M", in_stock: true }, { size: "XL", in_stock: true, preorder: true }] }, (s) => `<b>${s}</b>`)
    expect(lines).toEqual(["Размеры в наличии: M", "🕓 <b>Под предзаказ</b>: XL — товар уже едет к нам"])
    expect(sizeLines({ preorder: true, preorder_date: null, sizes: [{ size: "M", in_stock: true }] }, (s) => s)).toEqual(["Размеры для предзаказа: M"])
    expect(sizeLines({ preorder: false, preorder_date: null, sizes: [{ size: "M", in_stock: false }] }, (s) => s)).toEqual(["Нет в наличии"])
  })
})
