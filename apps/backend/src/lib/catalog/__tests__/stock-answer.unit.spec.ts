import { stockAnswer } from "../stock-answer"

const line = (variant_id: string | null, quantity = 1) => ({ variant_id, quantity, product_title: "Худи", variant_title: "M" })

describe("проверка остатка перед оплатой", () => {
  it("всё есть — перечислены проверенные размеры", () => {
    expect(stockAnswer([line("a"), line("b", 2)], new Map([["a", 1], ["b", 2]]))).toEqual({ ok: true, checked: ["a", "b"], short: [] })
  })
  it("не хватает, размер неизвестен складу или удалён с сайта — не «ок»", () => {
    expect(stockAnswer([line("a", 2)], new Map([["a", 1]]))).toMatchObject({ ok: false, short: [{ available: 1 }] })
    expect(stockAnswer([line("a")], new Map())).toMatchObject({ ok: false, short: [{ available: 0 }] })
    expect(stockAnswer([line(null)], new Map())).toMatchObject({ ok: false, short: [{ available: 0 }] })
  })
  it("один размер двумя строками складывается", () => {
    expect(stockAnswer([line("a"), line("a")], new Map([["a", 1]])).ok).toBe(false)
  })
  it("пустая корзина — не «ок»", () => {
    expect(stockAnswer([], new Map()).ok).toBe(false)
  })
})
