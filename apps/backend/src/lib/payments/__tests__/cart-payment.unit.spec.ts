import TbankProvider from "../../../modules/tbank/service"
import YandexProvider from "../../../modules/yandex-split/service"
import { cartPaymentState, closeCartPayments, tbankPaymentState, yandexPaymentState } from "../cart-payment"
import { POST as closeRoute } from "../../../api/store/carts/[id]/payment-state/route"
import { replacePayment } from "../replace-payment"

const logger = { warn: jest.fn(), error: jest.fn(), info: jest.fn() } as never

/** Подставная платёжная система: статус, что случится при запросе статуса и при отмене */
let status = ""
let operations: { operationType: string; status: string }[] = []
let read: "ok" | "down" = "ok"
let cancel: "ok" | "reject" | "down" | "lost" | "paid" | "refunding" = "ok"
let cancels = 0

const systems = {
  "Т-Касса": {
    provider: () => new TbankProvider({ logger }, { terminalKey: "t", password: "p", apiUrl: "https://bank.test/v2" }),
    data: { PaymentId: "1" }, id: "pp_tbank_tbank", open: "NEW", paid: "CONFIRMED", canceled: "CANCELED", refunded: "REFUNDED", partial: "PARTIAL_REFUNDED",
  },
  "Сплит": {
    provider: () => new YandexProvider({ logger }, { apiKey: "k" }),
    data: { yandex_order_id: "payses_1" }, id: "pp_yandex_split", open: "PENDING", paid: "CAPTURED", canceled: "FAILED", refunded: "REFUNDED", partial: "PARTIALLY_REFUNDED",
  },
}

beforeEach(() => {
  operations = []; read = "ok"; cancel = "ok"; cancels = 0
  global.fetch = jest.fn(async (url: string) => {
    const yandex = url.includes("yandex")
    const s = yandex ? systems["Сплит"] : systems["Т-Касса"]
    if (/\/(Cancel|rollback)$/.test(url)) {
      cancels++
      if (cancel === "down") throw new Error("нет связи")
      if (cancel === "reject") return new Response(JSON.stringify(yandex ? { status: "fail", reasonCode: "X" } : { Success: false, ErrorCode: "8" }), { status: yandex ? 409 : 200 })
      if (cancel === "refunding") { status = yandex ? s.paid : "REFUNDING"; operations = [{ operationType: "REFUND", status: "PENDING" }] }
      else status = cancel === "paid" ? s.refunded : s.canceled
      if (cancel === "lost") throw new Error("ответ потерян")
    } else if (read === "down") throw new Error("нет связи")
    return new Response(JSON.stringify(yandex
      ? { status: "success", data: { order: { orderId: "payses_1", paymentStatus: status }, operations } }
      : { Success: true, ErrorCode: "0", Status: status, PaymentId: "1" }))
  }) as never
})

it("состояние платежа", () => {
  const by = (f: (s?: string) => string, list: string) => [...new Set(list.split(" ").map(f))].join()
  expect(by(tbankPaymentState, "NEW FORM_SHOWED 3DS_CHECKING AUTH_FAIL")).toBe("open")
  expect(by(tbankPaymentState, "AUTHORIZED CONFIRMED PARTIAL_REVERSED PARTIAL_REFUNDED")).toBe("paid")
  expect(by(tbankPaymentState, "REJECTED DEADLINE_EXPIRED ATTEMPTS_EXPIRED CANCELED REVERSED REFUNDED")).toBe("none")
  expect(by(tbankPaymentState, "AUTHORIZING 3DS_CHECKED CONFIRMING REVERSING REFUNDING НОВЫЙ")).toBe("busy")
  expect(tbankPaymentState(undefined)).toBe("busy")
  expect(yandexPaymentState("PENDING")).toBe("open")
  expect(by(yandexPaymentState, "AUTHORIZED CAPTURED CONFIRMED PARTIALLY_REFUNDED")).toBe("paid")
  expect(by(yandexPaymentState, "FAILED VOIDED REFUNDED")).toBe("none")
  expect(by(yandexPaymentState, "REFUNDING НОВЫЙ")).toBe("busy")
})

describe.each(Object.entries(systems))("%s: прошлый платёж", (_name, s) => {
  const close = () => s.provider().deletePayment({ data: s.data })
  const cart = (created_at = new Date()) => ({ resolve: (k: string) => k === "logger" ? logger : { graph: async () => ({ data: [{ payment_collection: { payment_sessions: [{ provider_id: s.id, created_at, data: s.data }] } }] }) } }) as never

  it.each([["отмена прошла", "ok"], ["отмена прошла, ответ потерян", "lost"], ["оплатили за миг до отмены, деньги вернулись", "paid"]] as const)("%s — закрыт", async (_n, how) => {
    status = s.open; cancel = how
    await expect(close()).resolves.toBeDefined()
    expect(cancels).toBe(1)
  })

  it.each([["отмена отклонена", "reject"], ["нет связи при отмене", "down"], ["возврат ещё идёт", "refunding"]] as const)("%s — не закрыт", async (_n, how) => {
    status = s.open; cancel = how
    await expect(close()).rejects.toThrow("Прошлая оплата: ")
  })

  it("статус не прочитать — не закрыт", async () => {
    status = s.open; read = "down"
    await expect(close()).rejects.toThrow("Прошлая оплата: ")
    await expect(closeCartPayments(cart(), "cart_1")).rejects.toThrow("Прошлая оплата: ")
  })

  it("запрос витрины «закрыть прошлую оплату» отвечает, только когда она закрыта", async () => {
    const json = jest.fn()
    const run = () => closeRoute({ scope: cart(), params: { id: "cart_1" } } as never, { json } as never)
    status = s.open; cancel = "reject"
    await expect(run()).rejects.toThrow("Прошлая оплата: ")
    expect(json).not.toHaveBeenCalled()
    cancel = "ok"
    await run()
    expect(json).toHaveBeenCalledWith({ state: "none" })
  })

  it("деньги у магазина, хотя бы частью, — не закрыт и не отменяется", async () => {
    for (status of [s.paid, s.partial]) await expect(close()).rejects.toThrow("второй раз платить не нужно")
    expect(cancels).toBe(0)
  })

  it("платёжная система не отвечает — ошибка при любой давности платежа", async () => {
    read = "down"
    await expect(cartPaymentState(cart(), "cart_1")).rejects.toThrow("нет связи")
    await expect(cartPaymentState(cart(new Date(Date.now() - 5 * 86_400_000)), "cart_1")).rejects.toThrow("нет связи")
  })
})

it("новый платёж не создаётся, пока прежний не закрыт", async () => {
  const deletePaymentSession = jest.fn(async (id: string) => { if (id === "open") throw new Error("Прошлая оплата: …") })
  const run = async (sessions: { id: string; status: string }[]) => {
    const next = jest.fn()
    await replacePayment({ params: { id: "pc" }, scope: { resolve: () => ({ listPaymentSessions: async () => sessions, deletePaymentSession }) } } as never, {} as never, next)
    return next.mock.calls[0][0] as Error | undefined
  }
  expect(await run([{ id: "dead", status: "pending" }])).toBeUndefined()
  expect((await run([{ id: "open", status: "pending" }]))?.message).toContain("Прошлая оплата")
  // Оплаченную по данным Medusa сессию не удаляем: её проверяет сама Medusa
  deletePaymentSession.mockClear()
  await run([{ id: "x", status: "captured" }])
  expect(deletePaymentSession).not.toHaveBeenCalled()
})
