import { checkBrandTerms, cleanTerms } from "../terms"

const cp = (mode: "or" | "and" = "or", with_brands: string[] = []) => cleanTerms([{ brand: "C.P. Company", min: 100000, with_brands, with_pct: 30, mode }])

describe("условия заказа по брендам", () => {
  it("бренда нет в корзине — условия не действуют", () => {
    expect(checkBrandTerms(cp(), [{ brand: "Stone Island", sum: 5000 }])).toEqual([])
  })
  it("минимум набран — можно", () => {
    expect(checkBrandTerms(cp(), [{ brand: "C.P. Company", sum: 100000 }])).toEqual([])
  })
  it("минимум не набран, но другие бренды на 30% — можно (режим «или»)", () => {
    expect(checkBrandTerms(cp(), [{ brand: "c.p. company", sum: 60000 }, { brand: "Stone Island", sum: 18000 }])).toEqual([])
  })
  it("ни минимума, ни 30% — нельзя, в сообщении оба пути", () => {
    const p = checkBrandTerms(cp(), [{ brand: "C.P. Company", sum: 60000 }, { brand: "Diesel", sum: 10000 }])
    expect(p).toHaveLength(1)
    expect(p[0].text).toMatch(/100\s000/)
    expect(p[0].text).toMatch(/18\s000/)
    expect(p[0].text).toContain(" или ")
  })
  it("только указанные бренды засчитываются в 30%", () => {
    const rules = cp("or", ["Stone Island"])
    expect(checkBrandTerms(rules, [{ brand: "C.P. Company", sum: 60000 }, { brand: "Diesel", sum: 50000 }])).toHaveLength(1)
    expect(checkBrandTerms(rules, [{ brand: "C.P. Company", sum: 60000 }, { brand: "Stone Island", sum: 20000 }])).toEqual([])
  })
  it("режим «и»: нужен и минимум, и другие бренды", () => {
    const rules = cp("and")
    expect(checkBrandTerms(rules, [{ brand: "C.P. Company", sum: 120000 }])).toHaveLength(1)
    expect(checkBrandTerms(rules, [{ brand: "C.P. Company", sum: 120000 }, { brand: "Diesel", sum: 36000 }])).toEqual([])
  })
  it("пустые правила и сам бренд в списке «других» отбрасываются", () => {
    expect(cleanTerms([{ brand: "X", min: 0, with_pct: 0 }, { brand: "Y", min: 10, with_brands: ["y", "Z"] }])).toEqual([{ brand: "Y", min: 10, with_brands: ["Z"], with_pct: null, mode: "or" }])
  })
})
