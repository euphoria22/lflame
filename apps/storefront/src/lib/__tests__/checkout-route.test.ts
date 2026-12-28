import assert from "node:assert/strict"
import path from "node:path"
import { beforeEach, test } from "node:test"
import { fileURLToPath } from "node:url"

import { createJiti } from "jiti"

/**
 * Оформление целиком: настоящий обработчик /api/checkout, вместо Medusa — подставные ответы.
 * Проверяет, что платёж не создаётся без проверки наличия и не создаётся второй раз (ТЗ, п. 4.3).
 */
const src = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..")
const stubs = path.join(src, "lib/__tests__/stubs")
const jiti = createJiti(import.meta.url, { alias: { "@": src, "server-only": path.join(stubs, "empty.ts"), "next/headers": path.join(stubs, "headers.ts") } })

type Reply = { status?: number; body?: unknown }
type World = Record<string, (body: Record<string, unknown>) => Reply>
type Session = { provider_id: string; data: Record<string, unknown> }

let calls: string[] = []
let sessions: Session[] = []
let world: World = {}
let state = "none"

const VARIANT = "variant_1"
const cart = { id: "cart_1", total: 5000, item_total: 5000, shipping_total: 0, metadata: {}, items: [{ id: "i1", variant_id: VARIANT, product_title: "Худи", title: "Худи", variant_title: "M", quantity: 1, unit_price: 5000, total: 5000 }] }

const base = (): World => ({
  "GET /store/carts/cart_1": () => ({ body: { cart } }),
  "POST /store/carts/cart_1": () => ({ body: { cart } }),
  "GET /store/checkout/options": () => ({ body: { online_payment: true, split_payment: true, manual_payment: false, cod_methods: [] } }),
  "GET /store/carts/cart_1/payment-state": () => ({ body: { state } }),
  "POST /store/carts/cart_1/payment-state": () => { state = "none"; return { body: { state } } },
  "POST /store/loyalty/cart": () => ({ body: {} }),
  "GET /store/shipping-options": () => ({ body: { shipping_options: [{ id: "so", type: { code: "pickup" } }] } }),
  "POST /store/carts/cart_1/shipping-methods": () => ({ body: { cart } }),
  "POST /store/carts/cart_1/gift-card/apply": () => ({ body: { applied: 0 } }),
  "POST /store/carts/cart_1/stock-check": () => ({ body: { ok: true, short: [], checked: [VARIANT] } }),
  "POST /store/payment-collections": () => ({ body: { payment_collection: { id: "pc", amount: cart.total, payment_sessions: sessions } } }),
  "POST /store/payment-collections/pc/payment-sessions": (b) => {
    const n = calls.filter((c) => c.endsWith("/payment-sessions")).length
    const url = `https://pay.test/${n}`
    sessions = [{ provider_id: String(b.provider_id), data: { ...(b.data as object), PaymentURL: url } }]
    state = "open"
    return { body: { payment_collection: { payment_sessions: sessions } } }
  },
  "POST /store/carts/cart_1/complete": () => ({ body: { type: "order", order: { id: "o1", display_id: 77 } } }),
})

globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
  const key = `${init.method ?? "GET"} ${new URL(url).pathname}`
  calls.push(key)
  const handler = world[key]
  assert.ok(handler, `неожиданный запрос ${key}`)
  const r = handler(init.body ? JSON.parse(String(init.body)) : {})
  return new Response(JSON.stringify(r.body ?? {}), { status: r.status ?? 200 })
}) as typeof fetch

const jar = ((globalThis as { testCookies?: Map<string, string> }).testCookies = new Map<string, string>())
beforeEach(() => { calls = []; sessions = []; state = "none"; world = base(); jar.clear() })

const person = { first_name: "Анна", last_name: "Тест", phone: "+7 (913) 000-00-00", email: "a@example.com", consent: true }
async function submit(extra: object = {}) {
  const { POST } = await jiti.import<{ POST: (r: unknown) => Promise<Response> }>(path.join(src, "app/api/checkout/route.ts"))
  const { NextRequest } = await jiti.import<{ NextRequest: new (u: string, i: RequestInit) => unknown }>("next/server")
  const res = await POST(new NextRequest("http://localhost/api/checkout", { method: "POST", body: JSON.stringify({ ...person, delivery: { kind: "pickup" }, payment: "tbank", ...extra }) }))
  return { status: res.status, ...((await res.json()) as { redirect?: string; retry?: boolean; paid?: boolean; kept?: boolean; error?: string; order?: { number: number } }) }
}
const payments = () => calls.filter((c) => c.endsWith("/payment-sessions")).length
const completed = () => calls.filter((c) => c.endsWith("/complete")).length

const broken: [string, Reply][] = [["ошибка", { status: 500 }], ["пустой ответ", { body: null }], ["{}", { body: {} }], ["проверено не всё", { body: { ok: true, short: [], checked: [] } }]]
for (const payment of ["tbank", "split", "gift"]) {
  for (const [name, reply] of broken) {
    test(`наличие не проверено (${name}), оплата ${payment}: ни платежа, ни заказа`, async () => {
      world["POST /store/carts/cart_1/stock-check"] = () => reply
      if (payment === "gift") world["GET /store/carts/cart_1"] = () => ({ body: { cart: { ...cart, total: 0 } } })
      const r = await submit({ payment })
      assert.equal(r.status, 503)
      assert.equal(r.retry, true)
      assert.equal(payments() + completed(), 0)
    })
  }
}

for (const payment of ["tbank", "split"]) {
  test(`${payment}: повтор без изменений ведёт на ту же форму оплаты`, async () => {
    const [a, b] = [await submit({ payment }), await submit({ payment })]
    assert.ok(a.redirect)
    assert.equal(b.redirect, a.redirect)
    assert.equal(payments(), 1)
  })
}

test("два запроса одновременно — один платёж", async () => {
  const r = await Promise.all([submit(), submit(), submit()])
  assert.equal(new Set(r.map((x) => x.redirect)).size, 1)
  assert.equal(payments(), 1)
})

test("прошлая оплата прошла — оформляем заказ, второй платёж не создаём", async () => {
  state = "paid"
  const r = await submit()
  assert.equal(r.order?.number, 77)
  assert.equal(r.paid, true)
  assert.equal(payments(), 0)
})

test("прошлая оплата обрабатывается или о ней не узнать — просим подождать", async () => {
  state = "busy"
  assert.equal((await submit()).retry, true)
  world["GET /store/carts/cart_1/payment-state"] = () => ({ status: 503 })
  assert.equal((await submit()).retry, true)
  assert.equal(payments(), 0)
})

test("сумма платежа не совпала с корзиной — не списываем", async () => {
  world["POST /store/payment-collections"] = () => ({ body: { payment_collection: { id: "pc", amount: 6000 } } })
  assert.equal((await submit()).retry, true)
  assert.equal(payments(), 0)
})

test("заказ уже создан, ответ потерялся — показываем тот же заказ", async () => {
  world["GET /store/carts/cart_1"] = () => ({ body: { cart: { ...cart, completed_at: "2026-12-28", metadata: { payment_method: "gift" } } } })
  const r = await submit({ payment: "gift" })
  assert.equal(r.order?.number, 77)
  assert.equal(r.paid, true)
})

test("настройки оплаты недоступны — ручная оплата не включается сама", async () => {
  world["GET /store/checkout/options"] = () => ({ status: 500 })
  for (const payment of ["manual", "cod", "tbank"]) {
    const r = await submit({ payment })
    assert.equal(r.status, 503)
    assert.equal(r.retry, true)
  }
  assert.equal(payments() + completed(), 0)
})

test("отключённый способ и оплата при получении не для этой доставки — отказ", async () => {
  assert.equal((await submit({ payment: "manual" })).status, 400)
  assert.equal((await submit({ payment: "cod" })).status, 400)
  assert.equal(payments() + completed(), 0)
})

for (const payment of ["tbank", "split", "gift"]) {
  test(`${payment}: ответ о прошлом платеже неполный или незнакомый — ни платежа, ни заказа`, async () => {
    for (const body of [null, {}, { state: null }, { state: "unknown" }, { state: ["none"] }]) {
      world["GET /store/carts/cart_1/payment-state"] = () => ({ body })
      const r = await submit({ payment })
      assert.equal(r.status, 503)
      assert.equal(r.retry, true)
    }
    assert.equal(payments() + completed(), 0)
    assert.ok(!calls.includes("POST /store/payment-collections"))
  })
}

test("нет суммы платежа — платёж не создаём", async () => {
  for (const pc of [undefined, { id: "pc" }, { id: "pc", amount: null }, { id: "pc", amount: "abc" }, { amount: 5000 }]) {
    world["POST /store/payment-collections"] = () => ({ body: { payment_collection: pc } })
    assert.equal((await submit()).retry, true)
  }
  assert.equal(payments(), 0)
})

test("нет суммы корзины — это сбой, а не «карта покрыла весь заказ»", async () => {
  for (const total of [null, undefined, "", "abc"]) {
    world["GET /store/carts/cart_1"] = () => ({ body: { cart: { ...cart, total } } })
    for (const payment of ["gift", "tbank"]) assert.equal((await submit({ payment })).retry, true)
  }
  assert.equal(payments() + completed(), 0)
})

test("Medusa не подтвердила отмену прошлой оплаты — покупатель видит причину и повтор", async () => {
  const message = "Прошлая оплата: банк не подтвердил, что она отменена."
  world["POST /store/payment-collections/pc/payment-sessions"] = () => ({ status: 400, body: { message } })
  const r = await submit()
  assert.equal(r.status, 503)
  assert.equal(r.retry, true)
  assert.equal(r.error, message)
})

/** Запросы, которые меняют данные заказа */
const writes = () => calls.filter((c) => /^POST \/store\/(carts\/cart_1(\/shipping-methods|\/customer|\/gift-card\/apply)?|loyalty\/cart|account\/me)$/.test(c)).length
const DOOR = { kind: "cdek-door", city: "Томск", city_code: 269, address: "пр. Второй, 2" }
const changes: [string, object][] = [
  ["способ оплаты: Сплит", { payment: "split" }], ["способ оплаты: по ссылке", { payment: "manual" }], ["способ оплаты: при получении", { payment: "cod" }],
  ["почта", { email: "b@example.com" }], ["имя", { first_name: "Борис" }], ["телефон", { phone: "+7 (923) 222-22-22" }],
  ["доставка", { delivery: DOOR }], ["комментарий", { comment: "Позвоните" }], ["согласие на новости", { marketing: true }],
]
const allOptions = () => ({ body: { online_payment: true, split_payment: true, manual_payment: true, cod_methods: ["pickup"] } })
for (const [name, change] of changes) {
  test(`открытая оплата, меняют ${name}: отмена не подтверждена — корзина не тронута`, async () => {
    world["GET /store/checkout/options"] = allOptions
    await submit()
    for (const reply of [{ status: 400, body: { message: "Прошлая оплата: банк пока не подтвердил её отмену." } }, { status: 500 }]) {
      calls = []
      world["POST /store/carts/cart_1/payment-state"] = () => reply
      const r = await submit(change)
      assert.equal(r.status, 503)
      assert.equal(r.retry, true)
      assert.equal(writes() + payments() + completed(), 0)
    }
  })

  test(`открытая оплата, меняют ${name}: сначала отмена, потом запись`, async () => {
    world["GET /store/checkout/options"] = allOptions
    world["GET /store/shipping-options"] = () => ({ body: { shipping_options: [{ id: "so", type: { code: "pickup" } }, { id: "door", type: { code: "cdek-door" } }] } })
    const first = await submit()
    const from = calls.length
    const r = await submit(change)
    const later = calls.slice(from)
    assert.ok(r.order || (r.redirect && r.redirect !== first.redirect))
    const closed = later.indexOf("POST /store/carts/cart_1/payment-state")
    assert.ok(closed >= 0 && closed < later.indexOf("POST /store/carts/cart_1"))
    assert.equal(payments(), 2)
  })
}

test("в корзину пишем только свои поля: промокод и карта из другой вкладки не затираются", async () => {
  let sent: Record<string, unknown> = {}
  world["GET /store/carts/cart_1"] = () => ({ body: { cart: { ...cart, metadata: { promo_code: "OLD", gift_card_code: "OLD" } } } })
  world["POST /store/carts/cart_1"] = (b) => { sent = b.metadata as Record<string, unknown>; return { body: { cart } } }
  await submit()
  assert.ok(sent.payment_method === "tbank" && !("promo_code" in sent) && !("gift_card_code" in sent))
})

test("почта при вводе сохраняется, только если прошлая оплата закрыта", async () => {
  const { POST } = await jiti.import<{ POST: (r: unknown) => Promise<Response> }>(path.join(src, "app/api/cart/contact/route.ts"))
  const { NextRequest } = await jiti.import<{ NextRequest: new (u: string, i: RequestInit) => unknown }>("next/server")
  const save = () => POST(new NextRequest("http://localhost/api/cart/contact", { method: "POST", body: JSON.stringify({ email: "b@example.com", marketing: true }) }))
  for (state of ["open", "busy", "paid", "unknown"]) await save()
  world["GET /store/carts/cart_1/payment-state"] = () => ({ status: 503 })
  await save()
  assert.equal(writes(), 0)
  world["GET /store/carts/cart_1/payment-state"] = () => ({ body: { state: "none" } })
  await save()
  assert.equal(writes(), 1)
})

test("закрытие прошлой оплаты без явного «платежа нет» — корзину не трогаем", async () => {
  world["GET /store/checkout/options"] = allOptions
  await submit()
  const { applyPromo } = await jiti.import<{ applyPromo: (id: string, code: string) => Promise<string | null> }>(path.join(src, "lib/store-api.ts"))
  for (const body of [null, {}, "none", { state: null }, { state: "open" }, { state: "busy" }, { state: "paid" }, { state: "unknown" }, { state: ["none"] }]) {
    calls = []
    world["POST /store/carts/cart_1/payment-state"] = () => ({ body })
    const r = await submit({ payment: "manual" })
    assert.equal(r.status, 503)
    assert.equal(r.retry, true)
    await assert.rejects(applyPromo("cart_1", "CODE"), /^Error: Прошлая оплата: /)
    assert.equal(writes() + payments() + completed(), 0)
  }
})

test("корзина с неподтверждённо закрытой оплатой не привязывается к кабинету", async () => {
  jar.set("lf_auth", "token")
  const { syncLoyalty } = await jiti.import<{ syncLoyalty: (id: string) => Promise<void> }>(path.join(src, "lib/store-api.ts"))
  world["POST /store/carts/cart_1/customer"] = () => ({ body: {} })
  const linked = () => calls.filter((c) => c.endsWith("/customer")).length
  for (const reply of [{ status: 503 }, { body: null }, { body: {} }, ...["open", "busy", "paid", "unknown"].map((x) => ({ body: { state: x } }))]) {
    world["GET /store/carts/cart_1/payment-state"] = () => reply
    await syncLoyalty("cart_1")
  }
  assert.equal(linked(), 0)
  world["GET /store/carts/cart_1/payment-state"] = () => ({ body: { state: "none" } })
  await syncLoyalty("cart_1")
  assert.equal(linked(), 1)
})

const refuse = () => { world["POST /store/carts/cart_1/payment-state"] = () => ({ status: 400, body: { message: "Прошлая оплата: банк пока не подтвердил её отмену." } }) }
/** Возврат с формы оплаты: куда ведёт сайт */
async function comeBack() {
  const { GET } = await jiti.import<{ GET: () => Promise<Response> }>(path.join(src, "app/(site)/checkout/paid/route.ts"))
  return new URL((await GET()).headers.get("location")!).search
}

test("предупреждение: меняли данные, отмена не прошла, заплатили по старой ссылке", async () => {
  await submit()
  refuse()
  await submit({ email: "b@example.com" })
  assert.equal(await comeBack(), "?n=77&paid=1&kept=1")
  await submit()
  await submit({ comment: "Позвоните" })
  state = "paid"
  const r = await submit({ comment: "Позвоните" })
  assert.equal(r.paid, true)
  assert.equal(r.kept, true)
})

test("предупреждение: банк молчит, а данные уже другие", async () => {
  await submit()
  world["GET /store/carts/cart_1/payment-state"] = () => ({ status: 503 })
  await submit({ payment: "split" })
  assert.equal(await comeBack(), "?n=77&paid=1&kept=1")
})

test("предупреждения нет: ничего не меняли, вернули прежние данные или оплатили новую ссылку", async () => {
  await submit()
  assert.equal(await comeBack(), "?n=77&paid=1")
  // Отмена не прошла, покупатель вернул прежние данные и заплатил
  await submit()
  refuse()
  await submit({ email: "b@example.com" })
  await submit()
  assert.equal(await comeBack(), "?n=77&paid=1")
  // Отмена прошла: оплачена новая ссылка с новыми данными
  world = base()
  state = "none"
  await submit()
  await submit({ email: "b@example.com" })
  assert.equal(await comeBack(), "?n=77&paid=1")
  // Другая корзина
  jar.set("lf_pay", "cart_2.old.1")
  assert.equal(await comeBack(), "?n=77&paid=1")
  // Заказ без онлайн-оплаты после подтверждённой отмены
  world["GET /store/checkout/options"] = allOptions
  state = "none"
  await submit()
  assert.ok(!(await submit({ payment: "manual", email: "c@example.com" })).kept)
})
