import { createHash } from "node:crypto"

import { NextRequest, NextResponse } from "next/server"

import { inCartQueue } from "@/lib/cart-queue"
import { amountOf, availablePayments, CheckoutInput, isPastPayment, isPastPaymentError, normalizePhone, PaymentMethod, PaymentSettings, StockAnswer, stockVerdict, validateCheckout } from "@/lib/checkout"
import { DeliveryChoice, PICKUP, validateDelivery } from "@/lib/delivery"
import { SITE_URL } from "@/lib/site"
import { cartRequest, closePastPayment, getAuthToken, getCartId, linkCustomer, noteAttempt, rememberPayment, retrieveCart, setCartId, storeFetch, syncLoyalty } from "@/lib/store-api"

/**
 * Оформление заказа (ТЗ, п. 6.4): контакты → способ получения → оплата → заказ.
 * Получение: самовывоз в Омске, СДЭК (пункт выдачи, курьер), Почта России.
 * Оплата: при получении (pp_system_default) — заказ создаётся сразу;
 * онлайн через Т-Кассу (pp_tbank_tbank) или частями — Яндекс Сплит (pp_yandex_split) — возвращаем ссылку на платёжную форму,
 * заказ создаётся после оплаты (/checkout/paid или уведомление Т-Кассы в Medusa).
 */
function affiliateRef(req: NextRequest): { affiliate_ref?: { code: string; sub: string; at: number } } {
  try {
    const v = JSON.parse(req.cookies.get("lf_ref")?.value ?? "null") as { code?: unknown; sub?: unknown; at?: unknown } | null
    if (!v || typeof v.code !== "string" || !/^[a-z0-9-]{1,40}$/.test(v.code)) return {}
    return { affiliate_ref: { code: v.code, sub: typeof v.sub === "string" ? v.sub.slice(0, 40) : "", at: Number(v.at) || Date.now() } }
  } catch {
    return {}
  }
}

/** Сбой проверки, а не ошибка покупателя: данные остаются в форме, повторить можно сразу (кнопка «Проверить ещё раз») */
const tryAgain = (error: string) => NextResponse.json({ error, retry: true }, { status: 503 })

const NO_SUM = "Сумма заказа ещё пересчитывается. Оплата не списана — попробуйте ещё раз."

const hash = (v: unknown) => createHash("sha256").update(JSON.stringify(v)).digest("hex").slice(0, 32)

type Session = { provider_id: string; status?: string; data?: { PaymentURL?: string; paymentUrl?: string; checkout_key?: string; request_key?: string } }
type Collection = { payment_collection?: { id?: string; amount?: unknown; payment_sessions?: Session[] } }

type Order = { id: string; display_id: number }
type Completed = { type: "order" | "cart"; order?: Order; error?: { message: string } }

/** Завершить корзину. Для уже оформленной Medusa вернёт тот же заказ — второй не создастся. */
const complete = (cartId: string) => storeFetch<Completed>(`/store/carts/${cartId}/complete`, { method: "POST" })

export async function POST(req: NextRequest) {
  const cartId = await getCartId()
  return cartId ? inCartQueue(cartId, () => placeOrder(req)) : placeOrder(req)
}

async function placeOrder(req: NextRequest): Promise<NextResponse> {
  const input = (await req.json().catch(() => ({}))) as Partial<CheckoutInput> & { delivery?: Partial<DeliveryChoice>; payment?: PaymentMethod }
  const errors = validateCheckout(input)
  const deliveryError = validateDelivery(input.delivery)
  if (deliveryError) errors.delivery = deliveryError
  if (Object.keys(errors).length) {
    return NextResponse.json({ errors }, { status: 400 })
  }
  const payment = input.payment as PaymentMethod
  const phone = normalizePhone(input.phone!)!
  const d = input.delivery as DeliveryChoice
  const clean = (s: string | undefined, n = 200) => (s ?? "").trim().slice(0, n)
  const place =
    d.kind === "pickup" ? { address_1: `Самовывоз: ${PICKUP.address}`, city: "Омск", province: "Омская обл." }
      : d.kind === "omsk-courier" ? { address_1: clean(d.address), city: "Омск", province: "Омская обл." }
      : d.kind === "cdek-pvz" ? { address_1: `ПВЗ СДЭК ${clean(d.pvz_code, 20)}: ${clean(d.pvz_address)}`, city: clean(d.city, 100), postal_code: clean(d.postal_code, 6) || undefined }
        : d.kind === "cdek-door" ? { address_1: clean(d.address), city: clean(d.city, 100) }
          : { address_1: clean(d.address), city: clean(d.city, 100), postal_code: clean(d.postal_code, 6) }
  const address = {
    first_name: input.first_name!.trim().slice(0, 100),
    last_name: input.last_name!.trim().slice(0, 100),
    phone,
    country_code: "ru",
    ...place,
    // Регион — для статистики и службы доставки (из справочника СДЭК при выборе города)
    ...(d.region && !("province" in place) ? { province: clean(d.region, 100) } : {}),
  }
  const methodData =
    d.kind === "pickup" || d.kind === "omsk-courier" ? {}
      : d.kind === "pochta" ? { postal_code: d.postal_code }
        : { city_code: d.city_code, city: clean(d.city, 100), pvz_code: d.pvz_code ?? null, pvz_address: d.pvz_address ? clean(d.pvz_address) : null }
  const email = input.email!.trim().toLowerCase()
  const comment = input.comment?.trim().slice(0, 1000) || null
  // Отпечаток данных покупателя. Открытая оплата относится к данным, с которыми её создали
  const data = hash([payment, d.kind, email, address, methodData, comment, Boolean(input.marketing)])
  const cartId = await getCartId()
  const kept = cartId ? await noteAttempt(cartId, data) : false

  let cart: Awaited<ReturnType<typeof retrieveCart>>
  try {
    cart = await retrieveCart()
    // Заказ уже создан, а ответ до покупателя не дошёл: показываем этот заказ, а не «корзина пуста»
    if (!cart && cartId) {
      const done = await complete(cartId).catch(() => null)
      const saved = done?.order && await storeFetch<{ cart: { metadata?: { payment_method?: string } | null } }>(`/store/carts/${cartId}?fields=id,metadata`).catch(() => null)
      // Онлайн и подарочной картой заказ создаётся только после оплаты
      const by = saved?.cart.metadata?.payment_method ?? ""
      if (done?.order) return orderReady(done.order, ["tbank", "split", "gift"].includes(by), kept && ["tbank", "split"].includes(by))
    }
  } catch {
    return tryAgain("Не получилось загрузить корзину. Она сохранена — попробуйте ещё раз.")
  }
  if (!cart?.items?.length) {
    return NextResponse.json({ error: "Корзина пуста" }, { status: 400 })
  }

  // Способ оплаты проверяется по настройкам магазина (админка «Доставка и оплата»)
  if (payment !== "gift") {
    const opts = await storeFetch<PaymentSettings>("/store/checkout/options", { timeoutMs: 10_000 }).catch(() => null)
    if (!opts) return tryAgain("Не получилось проверить способ оплаты. Заказ не создан, корзина и ваши данные сохранены.")
    // Способ отключили, пока страница была открыта, — форма покажет те, что действуют сейчас
    if (!availablePayments(opts, String(input.delivery?.kind)).includes(payment)) {
      return NextResponse.json({ error: "Этот способ оплаты сейчас недоступен. Выберите другой.", options: opts }, { status: 400 })
    }
  }
  // Прошлый платёж этой корзины: оплаченный — оформляем, второй раз деньги не берём (ТЗ, п. 4.3)
  const previous = await storeFetch<{ state?: unknown }>(`/store/carts/${cart.id}/payment-state`, { timeoutMs: 20_000 }).catch(() => null)
  // Ответ неполный или незнакомый — то же, что нет ответа: считать, что платежа не было, нельзя
  if (!isPastPayment(previous?.state)) return tryAgain("Не получилось проверить прошлую попытку оплаты. Новая оплата не создана — попробуйте ещё раз через минуту.")
  const past = previous.state
  if (past === "busy") return tryAgain("Банк ещё обрабатывает прошлую оплату. Подождите минуту и проверьте ещё раз — второй раз платить не нужно.")
  if (past === "paid") {
    const done = await complete(cart.id).catch(() => null)
    if (done?.order) return orderReady(done.order, true, kept)
    return NextResponse.json({ error: "Оплата прошла, но заказ ещё не оформился. Не платите повторно — мы проверим и свяжемся с вами." }, { status: 409 })
  }

  // Данные другие — сначала закрываем оплату и только потом меняем корзину: отмена не подтвердилась, а покупатель заплатил
  // по старой ссылке — заказ уйдёт с прежними данными (ТЗ, п. 4.3). Вошёл в кабинет — новая оплата привяжет к нему заказ
  const token = await getAuthToken()
  const asked = hash([data, Boolean(token)])
  if (past === "open") {
    try {
      const { payment_collection: pc } = await storeFetch<Collection>("/store/payment-collections", { method: "POST", body: { cart_id: cart.id } })
      if (!pc?.payment_sessions?.some((s) => s.data?.request_key === asked)) {
        await closePastPayment(cart.id)
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : ""
      return tryAgain(isPastPaymentError(msg) ? msg : "Не получилось закрыть прошлую оплату. Новая не создана — попробуйте ещё раз через минуту.")
    }
  }

  try {
    // Вошедший покупатель — заказ попадёт в его кабинет
    if (token) {
      await linkCustomer(cart.id, token)
      // Пустые имя и телефон в профиле заполняем из заказа
      const me = await storeFetch<{ customer: { first_name: string | null; phone: string | null } }>("/store/account/me", { token }).catch(() => null)
      if (me && (!me.customer.first_name || !me.customer.phone)) {
        await storeFetch("/store/account/me", {
          method: "POST",
          token,
          body: { first_name: me.customer.first_name || address.first_name, last_name: address.last_name, phone: me.customer.phone || phone },
        }).catch(() => null)
      }
    }

    await cartRequest(`/store/carts/${cart.id}`, "POST", {
      email,
      shipping_address: address,
      billing_address: address,
      // Medusa дополняет metadata: код подарочной карты и промокод остаются
      metadata: {
        // Партнёрская программа: по чьей ссылке пришёл покупатель (cookie из /r/<код>)
        ...affiliateRef(req),
        comment,
        // ТЗ, п. 6.4, 8.7: отдельное согласие на обработку ПД и на рассылки — с датой
        pd_consent_at: new Date().toISOString(),
        marketing_consent: Boolean(input.marketing),
        payment_method: payment,
      },
    })

    // Скидка уровня пересчитывается на сервере прямо перед заказом (ТЗ, п. 6.7)
    await syncLoyalty(cart.id, false)

    const { shipping_options } = await storeFetch<{ shipping_options: { id: string; type?: { code?: string } }[] }>(
      `/store/shipping-options?cart_id=${cart.id}`
    )
    const option = shipping_options.find((o) => o.type?.code === d.kind)
    if (!option) throw new Error("Способ получения недоступен")
    await cartRequest(`/store/carts/${cart.id}/shipping-methods`, "POST", { option_id: option.id, data: methodData })

    // Подарочная карта: ставим её в корзину на актуальную сумму (уменьшает сумму к оплате)
    const card = await storeFetch<{ applied?: unknown }>(`/store/carts/${cart.id}/gift-card/apply`, { method: "POST" })
    const ready = await retrieveCart()
    if (!ready?.items?.length) throw new Error("Корзина не найдена")
    const due = amountOf(ready.total)
    const gift = amountOf(card.applied)
    if (due === null || gift === null || ready.items.some((i) => amountOf(i.total) === null)) return tryAgain(NO_SUM)
    if (payment === "gift" && due > 0) {
      return NextResponse.json({ error: `Подарочной карты не хватает на весь заказ — доплатите ${Math.ceil(due)} ₽ другим способом` }, { status: 400 })
    }
    if (gift > 0 && payment === "split") {
      return NextResponse.json({ error: "Яндекс Сплит нельзя совместить с подарочной картой — выберите оплату картой" }, { status: 400 })
    }
    // Остаток — прямо перед оплатой: вещь могли продать в магазине, пока покупатель оформлял заказ.
    // Иначе деньги спишутся, а заказ не создастся (Medusa проверяет остаток только после оплаты)
    const stock = await storeFetch<StockAnswer>(`/store/carts/${cart.id}/stock-check`, { method: "POST", timeoutMs: 15_000 }).catch(() => null)
    const verdict = stockVerdict(stock, ready.items.map((i) => i.variant_id))
    if (verdict === "unknown") return tryAgain("Не получилось проверить наличие товаров. Оплата не списана, корзина и ваши данные сохранены.")
    if (verdict === "short") {
      const list = stock!.short!.map((x) => `${x.title}${x.size ? `, ${x.size}` : ""}${x.available ? ` (осталось ${x.available} шт.)` : ""}`).join("; ")
      return NextResponse.json({ error: `Пока вы оформляли заказ, закончилось: ${list}. Уберите товар из корзины или выберите другой размер — оплата не списана.` }, { status: 409 })
    }

    // Карта покрыла весь заказ — оплата не нужна
    if (due <= 0) {
      const done = await complete(cart.id)
      if (done.type !== "order" || !done.order) throw new Error(done.error?.message ?? "Заказ не создан")
      return orderReady(done.order, true)
    }

    const { payment_collection } = await storeFetch<Collection>("/store/payment-collections", {
      method: "POST",
      body: { cart_id: cart.id },
    })
    // Сумма платежа отстала от корзины (например, не вычлась подарочная карта) — не списываем лишнего
    const amount = amountOf(payment_collection?.amount)
    if (!payment_collection?.id || amount === null || Math.abs(amount - due) > 0.005) return tryAgain(NO_SUM)

    if (payment === "tbank" || payment === "split") {
      // Т-Касса и Яндекс Сплит: одинаковые данные сессии, разные провайдеры и поле ссылки на оплату
      const provider = payment === "split" ? "pp_yandex_split" : "pp_tbank_tbank"
      // Чек 54-ФЗ: позиции заказа и доставка (используется, если касса подключена в Т-Кассе)
      // Цена позиции — с учётом промокода (сумма строки / количество), копейки сводим к итогу корзины
      const receipt = [
        ...ready.items!.map((i) => ({ id: i.variant_id, name: [i.product_title, i.variant_title].filter(Boolean).join(", "), price: Math.round((Number(i.total) / i.quantity) * 100) / 100, quantity: i.quantity })),
        ...(Number(ready.shipping_total) > 0 ? [{ name: "Доставка", price: Number(ready.shipping_total), quantity: 1, kind: "service" }] : []),
      ]
      // Итог чека — вся сумма заказа; часть, оплаченная подарочной картой, в чеке — зачёт аванса
      const diff = Math.round((due + gift - receipt.reduce((s, l) => s + l.price * l.quantity, 0)) * 100) / 100
      const fix = receipt.find((l) => l.quantity === 1)
      if (diff && fix) fix.price = Math.round((fix.price + diff) * 100) / 100
      const link = (list?: Session[]) => {
        const s = list?.find((x) => x.provider_id === provider && x.data?.checkout_key === key)?.data
        return s?.PaymentURL ?? s?.paymentUrl
      }
      // Ничего не изменилось с прошлой попытки — ведём на ту же форму оплаты, второй платёж не создаём
      const key = hash([asked, due, gift, receipt])
      const opened = past === "open" ? link(payment_collection.payment_sessions) : undefined
      if (opened) {
        await rememberPayment(cart.id, data)
        return NextResponse.json({ redirect: opened })
      }
      const { payment_collection: pc } = await storeFetch<{ payment_collection: { payment_sessions?: Session[] } }>(
        `/store/payment-collections/${payment_collection.id}/payment-sessions`,
        {
          method: "POST",
          body: {
            provider_id: provider,
            data: {
              success_url: `${SITE_URL}/checkout/paid`,
              fail_url: `${SITE_URL}/checkout?payment=failed`,
              // Т-Касса показывает это покупателю как «Описание» — пишем, что именно он оплачивает
              description: describe(ready.items!),
              email,
              phone,
              receipt,
              checkout_key: key,
              request_key: asked,
              advance: gift || undefined,
            },
          },
        }
      )
      const url = link(pc.payment_sessions)
      if (!url) throw new Error("Онлайн-оплата: нет ссылки на оплату")
      await rememberPayment(cart.id, data)
      return NextResponse.json({ redirect: url })
    }

    await storeFetch(`/store/payment-collections/${payment_collection.id}/payment-sessions`, {
      method: "POST",
      body: { provider_id: "pp_system_default" },
    })

    const result = await complete(cart.id)
    if (result.type !== "order" || !result.order) {
      throw new Error(result.error?.message ?? "Заказ не создан")
    }
    return orderReady(result.order)
  } catch (e) {
    const msg = e instanceof Error ? e.message : ""
    // Medusa не подтвердила отмену прошлого платежа и новый не создала
    if (isPastPaymentError(msg)) return tryAgain(msg)
    const human = /inventory|stock|insufficient/i.test(msg)
      ? "Пока вы оформляли заказ, часть товаров закончилась. Проверьте корзину."
      // Карта закончилась или истекла, пока покупатель оформлял заказ, — причина уже понятным текстом
      : /^Подарочная карта: /.test(msg) ? msg
      : /Т-Касса|оплат|Сплит|Яндекс/i.test(msg)
        ? "Онлайн-оплата сейчас недоступна. Выберите другой способ оплаты или попробуйте позже."
      : /СДЭК|Почта|город|пункт|индекс/i.test(msg)
        ? "Не получилось рассчитать доставку. Проверьте адрес или выберите другой способ."
        : "Не получилось оформить заказ. Попробуйте ещё раз или позвоните нам."
    return NextResponse.json({ error: human }, { status: 409 })
  }
}

/** paid — деньги уже получены (онлайн или подарочной картой): покупателю пишем «Заказ оплачен»; kept — заказ с прежними данными */
async function orderReady(order: Order, paid = false, kept = false) {
  await setCartId(null)
  return NextResponse.json({ order: { id: order.id, number: order.display_id }, paid, kept })
}

/** Описание платежа для страницы оплаты: «Laflamme: Футболка Logo, S; Кепка ×2». Т-Касса режет до 140 символов */
function describe(items: { product_title?: string | null; variant_title?: string | null; quantity: number }[]): string {
  const parts = items.map((i) => [i.product_title, i.variant_title].filter(Boolean).join(", ") + (i.quantity > 1 ? ` ×${i.quantity}` : ""))
  const text = parts.length ? `Laflamme: ${parts.join("; ")}` : "Заказ в магазине Laflamme"
  return text.length > 140 ? `${text.slice(0, 139).trimEnd()}…` : text
}
