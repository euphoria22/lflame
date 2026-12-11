import { cleanReview, shortName, summarize } from "../product-reviews"

describe("отзывы на товары", () => {
  it("проверяет оценку, текст, ссылки и размер", () => {
    expect(() => cleanReview({ rating: 0, text: "Отличная вещь, рекомендую" })).toThrow("от 1 до 5")
    expect(() => cleanReview({ rating: 4.5, text: "Отличная вещь, рекомендую" })).toThrow("от 1 до 5")
    expect(() => cleanReview({ rating: 5, text: "ок" })).toThrow("от 10")
    expect(() => cleanReview({ rating: 5, text: "Смотрите тут https://spam.example" })).toThrow("Без ссылок")
    expect(() => cleanReview({ rating: 5, text: "Дешевле на spam.ru, проверьте" })).toThrow("Без ссылок")
    expect(() => cleanReview({ rating: 5, text: "Отличная вещь, рекомендую", size_fit: "huge" })).toThrow("размер")
    expect(cleanReview({ rating: "4", text: "  Отличная   вещь,\n рекомендую ", size_fit: "small", name: " Аня " }))
      .toEqual({ rating: 4, text: "Отличная вещь,\nрекомендую", size_fit: "small", name: "Аня" })
    expect(cleanReview({ rating: 3, text: "Нормально, но долго ехало", size_fit: "" }).size_fit).toBeNull()
  })

  it("считает итог", () => {
    const s = summarize([{ rating: 5, size_fit: "ok" }, { rating: 4, size_fit: "small" }, { rating: 4, size_fit: null }])
    expect(s.count).toBe(3)
    expect(s.average).toBe(4.3)
    expect(s.stars).toEqual({ 1: 0, 2: 0, 3: 0, 4: 2, 5: 1 })
    expect(s.fit).toEqual({ small: 1, ok: 1, big: 0 })
    expect(summarize([]).average).toBe(0)
  })

  it("показывает имя без фамилии", () => {
    expect(shortName("Анна", "Котова")).toBe("Анна К.")
    expect(shortName(null, null)).toBe("Покупатель")
    expect(shortName("Анна", "Котова", "Аня")).toBe("Аня")
  })
})
