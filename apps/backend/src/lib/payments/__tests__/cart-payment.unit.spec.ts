import TbankProvider from "../../../modules/tbank/service"
import YandexProvider from "../../../modules/yandex-split/service"
import { cartPaymentState, tbankPaymentState, yandexPaymentState } from "../cart-payment"

const logger = { warn: jest.fn(), error: jest.fn(), info: jest.fn() } as never
let calls: string[] = []
let status = "NEW"
let down = false

beforeEach(() => {
  calls = []; status = "NEW"; down = false
  global.fetch = jest.fn(async (url: string, init?: RequestInit) => {
    if (down) throw new Error("нет связи")
    calls.push(`${init?.method} ${new URL(url).pathname}`)
    return new Response(JSON.stringify(url.includes("yandex")
      ? { status: "success", data: { order: { orderId: "payses_1", paymentStatus: status } } }
      : { Success: true, ErrorCode: "0", Status: status, PaymentId: "1" }))
  }) as never
})

const tbank = () => new TbankProvider({ logger }, { terminalKey: "t", password: "p", apiUrl: "https://bank.test/v2" })
const split = () => new YandexProvider({ logger }, { apiKey: "k" })

describe("один заказ — один платёж", () => {
  it("состояние платежа", () => {
    expect(["NEW", "FORM_SHOWED"].map(tbankPaymentState)).toEqual(["open", "open"])
    expect(["CONFIRMED", "AUTHORIZED"].map(tbankPaymentState)).toEqual(["paid", "paid"])
    expect(["REJECTED", "DEADLINE_EXPIRED", "CANCELED"].map(tbankPaymentState)).toEqual(["none", "none", "none"])
    expect(["CONFIRMING", undefined].map(tbankPaymentState)).toEqual(["busy", "busy"])
    expect(["PENDING", "CAPTURED", "FAILED", "?"].map(yandexPaymentState)).toEqual(["open", "paid", "none", "busy"])
  })

  it("новый платёж вместо старого: неоплаченный отменяется", async () => {
    await tbank().deletePayment({ data: { PaymentId: "1" } })
    status = "PENDING"
    await split().deletePayment({ data: { yandex_order_id: "payses_1" } })
    expect(calls).toEqual(["POST /v2/GetState", "POST /v2/Cancel", "GET /api/merchant/v1/orders/payses_1", "POST /api/merchant/v1/orders/payses_1/rollback"])
  })

  it("оплаченный платёж не отменяется и не теряется", async () => {
    status = "CONFIRMED"
    await expect(tbank().deletePayment({ data: { PaymentId: "1" } })).rejects.toThrow("уже оплачен")
    status = "CAPTURED"
    await expect(split().deletePayment({ data: { yandex_order_id: "payses_1" } })).rejects.toThrow("уже оплачен")
    expect(calls.filter((c) => /Cancel|rollback/.test(c))).toEqual([])
  })

  it("платёжная система не отвечает: свежий платёж — ошибка, старый не закрывает оформление", async () => {
    down = true
    const at = (created_at: Date) => ({ resolve: () => ({ graph: async () => ({ data: [{ payment_collection: { payment_sessions: [{ provider_id: "pp_tbank_tbank", created_at, data: { PaymentId: "1" } }] } }] }) }) }) as never
    await expect(cartPaymentState(at(new Date()), "cart_1")).rejects.toThrow("нет связи")
    await expect(cartPaymentState(at(new Date(Date.now() - 5 * 86_400_000)), "cart_1")).resolves.toBe("none")
  })
})
