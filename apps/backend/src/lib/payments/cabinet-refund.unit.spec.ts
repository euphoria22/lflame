import { detectCabinetRefund } from "./cabinet-refund"

describe("Возврат в кабинете Т-Кассы", () => {
  it("нет возврата или всё уже отмечено", () => {
    expect(detectCabinetRefund("CONFIRMED", 443700, 0, 443700)).toBeNull()
    expect(detectCabinetRefund("REFUNDED", 443700, 443700, 0)).toBeNull()
  })
  it("полный — сумма точная, с учётом уже отмеченного", () => {
    expect(detectCabinetRefund("REFUNDED", 443700, 0, 0)).toEqual({ missing: 4437, sure: true })
    expect(detectCabinetRefund("REFUNDED", 443700, 383200)).toEqual({ missing: 605, sure: true })
  })
  it("частичный — сумму предлагаем", () => {
    expect(detectCabinetRefund("PARTIAL_REFUNDED", 443700, 0, 60500)).toEqual({ missing: 3832, sure: false })
    expect(detectCabinetRefund("PARTIAL_REFUNDED", 443700, 0, 443700)).toEqual({ missing: null, sure: false })
  })
  it("частичный возврат из админки — не ложная тревога", () => {
    expect(detectCabinetRefund("PARTIAL_REFUNDED", 443700, 383200, 60500)).toBeNull()
    expect(detectCabinetRefund("PARTIAL_REFUNDED", 443700, 383200, 383200)).toBeNull()
    expect(detectCabinetRefund("PARTIAL_REFUNDED", 443700, 383200, 443700)).toBeNull()
  })
  it("после возврата из админки сделали ещё один в кабинете", () => {
    expect(detectCabinetRefund("PARTIAL_REFUNDED", 443700, 100000, 60500)).toEqual({ missing: 2832, sure: false })
  })
})
