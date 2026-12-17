import { attribute, isTechnical } from "../order-source"

const v = (source: string, channel: string, at: string, extra: Partial<{ referrer: string | null; landing: string }> = {}) => ({
  source, channel, utm_campaign: null, referrer: extra.referrer ?? null, landing: extra.landing ?? "/", device: "mobile", started_at: at,
})

describe("источник заказа", () => {
  it("последний значимый визит, а не возврат напрямую", () => {
    const a = attribute([v("ВКонтакте", "social", "2026-12-01T10:00:00Z"), v("Яндекс", "search", "2026-12-03T10:00:00Z"), v("Прямые заходы", "direct", "2026-12-05T10:00:00Z")])
    expect(a.source?.source).toBe("Яндекс")
    expect(a.first?.source).toBe("ВКонтакте")
    expect(a.order_visit?.source).toBe("Прямые заходы")
    expect(a.visits).toBe(3)
  })
  it("возврат с оплаты и страница заказа — не источник", () => {
    expect(isTechnical({ channel: "referral", referrer: "pay.yandex.ru", landing: "/order/confirmed" })).toBe(true)
    expect(isTechnical({ channel: "referral", referrer: "acs3.sberbank.ru", landing: "/" })).toBe(true)
    expect(isTechnical({ channel: "referral", referrer: "dsquared2.com", landing: "/" })).toBe(false)
    const a = attribute([v("Google", "search", "2026-12-01T10:00:00Z"), v("pay.yandex.ru", "referral", "2026-12-01T10:40:00Z", { referrer: "pay.yandex.ru", landing: "/order/confirmed" })])
    expect(a.source?.source).toBe("Google")
  })
  it("только прямые заходы — источник «Прямые заходы»", () => {
    expect(attribute([v("Прямые заходы", "direct", "2026-12-01T10:00:00Z")]).source?.source).toBe("Прямые заходы")
    expect(attribute([]).source).toBeNull()
  })
})
