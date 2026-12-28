"use client"

import { formatPrice } from "@/lib/format"
import { BankCardIcon, HandIcon, PartsIcon } from "./method-icons"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useEffect, useRef, useState } from "react"
import { flushSync } from "react-dom"

import { rememberPurchase } from "@/lib/analytics"
import { emptyCartState } from "@/lib/cart-state"
import { statCheckout } from "@/lib/site-stats"
import { availablePayments, CheckoutInput, formatPhoneInput, PaymentMethod, PaymentSettings, validateCheckout } from "@/lib/checkout"
import { DeliveryChoice, Quote, validateDelivery } from "@/lib/delivery"
import { routes } from "@/lib/routes"
import { AskUs } from "./ask-us"
import { useCart } from "./cart-context"
import { CartEmpty } from "./cart-empty"
import { CartLines } from "./cart-lines"
import { CartProgress } from "./cart-progress"
import { AppliedGift, GiftCardField } from "./gift-card-field"
import { DeliveryPicker } from "./delivery-picker"
import { OrderSummary } from "./order-summary"
import { EmailHint } from "./email-hint"

/**
 * Оформление на одной странице (ТЗ, п. 6.4): контакты → получение → оплата → подтверждение.
 * Без обязательной регистрации. Согласие на обработку ПД — отдельная галочка, не отмечена (п. 8.7).
 */
export type PaymentOptions = PaymentSettings & {
  delivery_texts?: Partial<Record<DeliveryChoice["kind"], { title: string; hint: string; logo: string | null }>>
  payment_logos?: { name: string; logo: string | null }[]
}

export function CheckoutForm({ options: loaded, notice, defaults }: { options: PaymentOptions | null; notice?: string | null; defaults?: Partial<CheckoutInput> }) {
  const { cart, clear, ready, error: cartError } = useCart()
  const router = useRouter()
  const [v, setV] = useState<Partial<CheckoutInput>>({ consent: false, marketing: false, ...defaults })
  useEffect(() => { statCheckout() }, [])
  // Почту и согласие на новости сохраняем в корзину сразу — для письма о брошенной корзине
  const savedContact = useRef("")
  const saveContact = (marketing = !!v.marketing) => {
    const email = (v.email ?? "").trim()
    const key = `${email}|${marketing}`
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || savedContact.current === key) return
    savedContact.current = key
    void fetch("/api/cart/contact", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, marketing }) }).catch(() => null)
  }
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)
  const [chosenPayment, setPayment] = useState<PaymentMethod | null>(null)
  // Сообщение после возврата с оплаты — вверху страницы: у кнопки внизу его на телефоне не видно
  const [note, setNote] = useState(notice ?? null)
  const [sending, setSending] = useState(false)
  // Заказ создан, открывается страница «Заказ оформлен»: корзина уже пуста, но писать об этом не нужно
  const [placed, setPlaced] = useState(false)
  const form = useRef<HTMLFormElement>(null)
  // Сбой проверки (наличие, прошлая оплата): рядом с сообщением — кнопка «Проверить ещё раз»
  const [retry, setRetry] = useState(false)
  // Вернулись с формы оплаты кнопкой «Назад»: браузер показывает страницу такой, какой её оставили, — включаем кнопку снова
  useEffect(() => {
    const back = (e: PageTransitionEvent) => { if (e.persisted) setSending(false) }
    window.addEventListener("pageshow", back)
    return () => window.removeEventListener("pageshow", back)
  }, [])
  const [delivery, setDelivery] = useState<DeliveryChoice>({ kind: "cdek-pvz" })
  // Настройки оплаты; null — не загрузились: предлагаем повторить, сами ничего не включаем
  const [options, setOptions] = useState(loaded)
  const [loadingOptions, setLoadingOptions] = useState(false)
  const reloadOptions = async () => {
    setLoadingOptions(true)
    const r = await fetch("/api/checkout/options").catch(() => null)
    const o = r?.ok ? ((await r.json().catch(() => null)) as PaymentOptions | null) : null
    if (o) { setOptions(o); setError(null); setRetry(false) }
    setLoadingOptions(false)
  }
  const available = availablePayments(options, delivery.kind)
  const [quote, setQuote] = useState<Quote | null>(null)
  // Подарочная карта: сколько спишется — не больше суммы заказа с доставкой
  const [gift, setGift] = useState<AppliedGift | null>(null)
  const orderTotal = (cart?.item_total ?? 0) + (quote?.amount ?? 0)
  const giftAmount = gift ? Math.min(gift.balance, orderTotal) : 0
  const paidByGift = !!gift && !!quote && giftAmount >= orderTotal
  // Сплит с подарочной картой не совмещается; карта покрывает всё — оплата не нужна
  const offered = gift ? available.filter((m) => m !== "split") : available
  const payment: PaymentMethod | null = paidByGift ? "gift" : chosenPayment && offered.includes(chosenPayment) ? chosenPayment : offered[0] ?? null
  // Логотип Сплита — тот, что загружен для подвала («Доставка и оплата» → логотипы оплаты)
  const splitLogo = options?.payment_logos?.find((p) => /сплит|split/i.test(p.name))?.logo ?? null

  const set = (k: keyof CheckoutInput) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const value = e.target.type === "checkbox" ? (e.target as HTMLInputElement).checked : e.target.value
    setV((x) => ({ ...x, [k]: value }))
    setErrors((x) => ({ ...x, [k]: "" }))
  }

  /** Показать ошибки и привести покупателя к первой: прокрутка и курсор в поле (ТЗ, п. 6.4) */
  const showErrors = (found: Record<string, string>) => {
    // Сразу, а не после перерисовки: iPhone открывает клавиатуру только в ответ на само нажатие
    flushSync(() => setErrors(found))
    const first = form.current?.querySelector<HTMLElement>("[aria-invalid=true],[data-invalid=true]")
    if (!first) return
    first.focus({ preventScroll: true })
    first.scrollIntoView({ block: first.offsetHeight > window.innerHeight / 2 ? "start" : "center", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" })
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (sending) return
    const found = validateCheckout(v)
    const dErr = validateDelivery(delivery) ?? (delivery.kind !== "pickup" && !quote ? "Считаем доставку — подождите пару секунд и нажмите ещё раз" : null)
    if (dErr) found.delivery = dErr
    if (Object.keys(found).length) { showErrors(found); return }
    setErrors({})
    setNote(null)
    setSending(true)
    setError(null)
    setRetry(false)
    let leaving = false
    try {
      if (!payment) { setError(options ? "Оплата сейчас недоступна. Позвоните нам — оформим заказ по телефону." : "Не загрузились способы оплаты. Нажмите «Повторить» в разделе «Оплата»."); return }
      const res = await fetch("/api/checkout", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...v, delivery, payment }) })
      const data = (await res.json()) as { order?: { number: number }; paid?: boolean; redirect?: string; error?: string; retry?: boolean; options?: PaymentOptions; errors?: Record<string, string> }
      if (res.ok) rememberPurchase(cart)
      if (res.ok && data.redirect) {
        // Переход на платёжную форму Т-Банка; корзина сохраняется до подтверждения оплаты.
        // Кнопка остаётся выключенной, пока браузер уходит со страницы: второе нажатие не нужно
        leaving = true
        window.location.assign(data.redirect)
        return
      }
      if (!res.ok || !data.order) {
        if (data.errors) showErrors(data.errors)
        if (data.options) setOptions(data.options)
        setError(data.error ?? "Проверьте выделенные поля")
        setRetry(!!data.retry)
        return
      }
      setPlaced(true)
      clear()
      // Оплачен подарочной картой целиком или прошлой попыткой онлайн-оплаты: «Заказ оплачен»
      router.push(`/order/confirmed?n=${data.order.number}${data.paid ? "&paid=1" : ""}`)
    } catch {
      setError("Нет связи. Корзина и ваши данные сохранены — попробуйте ещё раз.")
      setRetry(true)
    } finally {
      if (!leaving) setSending(false)
    }
  }

  // Форма — только для корзины с товарами: загрузка, сбой и пустая корзина показываются отдельно
  if (placed || !cart?.lines.length) {
    const state = placed ? "loading" : emptyCartState(ready, cartError)
    return (
      <div className="mx-auto max-w-6xl px-4 pt-8 md:px-8">
        <h1 className="text-[28px] tracking-tight md:text-[40px]">Оформление заказа</h1>
        {note && <p className="mt-4 rounded-xl bg-sale/10 px-4 py-2 text-[13px] text-sale" role="alert">{note}</p>}
        <div className="py-24 text-center" role="status">
          {state === "loading" ? <p className="text-[15px] text-muted">{placed ? "Открываем ваш заказ…" : "Загружаем корзину…"}</p> : <CartEmpty link="Перейти в каталог" />}
        </div>
      </div>
    )
  }

  const field = "h-12 w-full rounded-xl border border-line bg-background px-4 text-[14px] outline-none transition-colors focus:border-foreground aria-[invalid=true]:border-sale"
  const err = (k: string) => errors[k] && <p id={`err-${k}`} className="mt-1 text-[12px] text-sale">{errors[k]}</p>
  const invalid = (k: string) => ({ "aria-invalid": !!errors[k], "aria-describedby": errors[k] ? `err-${k}` : undefined })

  return (
    <form ref={form} onSubmit={submit} noValidate className="mx-auto grid max-w-6xl grid-cols-1 gap-10 px-4 pt-8 md:grid-cols-[minmax(0,1fr)_380px] md:px-8">
      <div>
        <h1 className="text-[28px] tracking-tight md:text-[40px]">Оформление заказа</h1>
        {note && <p className="mt-4 rounded-xl bg-sale/10 px-4 py-2 text-[13px] text-sale" role="alert">{note}</p>}

        <section className="mt-8">
          <h2 className="mb-4 text-[17px]">1. Контакты</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <div><input className={field} placeholder="Имя" autoComplete="given-name" value={v.first_name ?? ""} onChange={set("first_name")} {...invalid("first_name")} />{err("first_name")}</div>
            <div><input className={field} placeholder="Фамилия" autoComplete="family-name" value={v.last_name ?? ""} onChange={set("last_name")} {...invalid("last_name")} />{err("last_name")}</div>
            <div><input className={field} placeholder="+7 (9__) ___-__-__" aria-label="Телефон" type="tel" inputMode="tel" autoComplete="tel" value={v.phone ?? ""} onChange={(e) => { setV((x) => ({ ...x, phone: formatPhoneInput(e.target.value, x.phone ?? "") })); setErrors((x) => ({ ...x, phone: "" })) }} {...invalid("phone")} />{err("phone")}</div>
            <div><input className={field} placeholder="Email" type="email" autoComplete="email" value={v.email ?? ""} onChange={set("email")} onBlur={() => saveContact()} {...invalid("email")} />{err("email")}<EmailHint value={v.email ?? ""} onFix={(email) => setV((x) => ({ ...x, email }))} /></div>
          </div>
        </section>

        <section className="mt-10">
          <h2 className="mb-4 text-[17px]">2. Получение</h2>
          <DeliveryPicker value={delivery} onChange={(d) => { setDelivery(d); setErrors((x) => ({ ...x, delivery: "" })) }}
            quote={quote} onQuote={(q) => { setQuote(q); if (q) setErrors((x) => ({ ...x, delivery: "" })) }} error={errors.delivery} texts={options?.delivery_texts} refreshKey={`${cart?.goods_total ?? 0}:${cart?.count ?? 0}`} />
        </section>

        <section className="mt-10">
          <h2 className="mb-4 text-[17px]">3. Оплата</h2>
          <div className="mb-4"><GiftCardField value={gift} onChange={setGift} due={orderTotal} /></div>
          {!options && !paidByGift ? (
            <div className="rounded-xl bg-surface px-4 py-4 text-[13px]" role="alert">
              <p>Не получилось загрузить способы оплаты. Введённые данные сохранены.</p>
              <button type="button" onClick={reloadOptions} disabled={loadingOptions} className="pill pill-sm mt-3">{loadingOptions ? "Загружаем…" : "Повторить"}</button>
            </div>
          ) : paidByGift ? (
            <p className="rounded-xl bg-surface px-4 py-3 text-[13px]">Заказ полностью оплачивается подарочной картой — доплачивать ничего не нужно.</p>
          ) : (
          <div className="space-y-2">
            {offered.includes("tbank") && (
              <PayOption checked={payment === "tbank"} onSelect={() => setPayment("tbank")} title="Картой или СБП онлайн" icon={<BankCardIcon className="h-7 w-12" />}
                hint="Visa, Mastercard, МИР, СБП, T-Pay — безопасная оплата на странице Т-Банка" />
            )}
            {offered.includes("split") && (
              <PayOption checked={payment === "split"} onSelect={() => setPayment("split")} title="Частями — Яндекс Сплит" icon={splitLogo ? <img src={splitLogo} alt="" className="max-h-7 max-w-[48px] object-contain" /> : <PartsIcon className="size-5 text-muted" />}
                hint={`4 платежа по ${formatPrice(Math.ceil((cart.goods_total + (quote?.amount ?? 0)) / 4))} раз в 2 недели, без переплаты. Первый — сейчас, одобрение за минуту на странице Яндекс Пэй`} />
            )}
            {offered.includes("manual") && (
              <PayOption checked={payment === "manual"} onSelect={() => setPayment("manual")} title="Предоплата по ссылке" icon={<BankCardIcon className="h-7 w-12" />}
                hint="Подтвердим наличие и пришлём ссылку на оплату. Отправим заказ после оплаты." />
            )}
            {offered.includes("cod") && (
              <PayOption checked={payment === "cod"} onSelect={() => setPayment("cod")} title="При получении" icon={<HandIcon className="size-5 text-muted" />}
                hint={delivery.kind === "pickup" ? "Картой или наличными в магазине" : "Картой или наличными при получении"} />
            )}
            {!offered.length && <p className="text-[13px] text-sale">Оплата сейчас недоступна — позвоните нам, оформим заказ по телефону.</p>}
          </div>
          )}
        </section>

        <section className="mt-10">
          <textarea className={`${field} h-24 py-3`} placeholder="Комментарий к заказу (необязательно)" value={v.comment ?? ""} onChange={set("comment")} maxLength={1000} />
          <label className="mt-4 flex cursor-pointer items-start gap-3 text-[13px]">
            <input type="checkbox" checked={!!v.consent} onChange={set("consent")} className="mt-0.5 size-4 shrink-0 rounded-[3px] accent-black aria-[invalid=true]:ring-2 aria-[invalid=true]:ring-sale" {...invalid("consent")} />
            <span>Согласен на <Link href={routes.page("privacy")} className="underline underline-offset-4" target="_blank">обработку персональных данных</Link> и принимаю <Link href={routes.page("offer")} className="underline underline-offset-4" target="_blank">условия оферты</Link></span>
          </label>
          {err("consent")}
          <label className="mt-3 flex cursor-pointer items-start gap-3 text-[13px] text-muted">
            <input type="checkbox" checked={!!v.marketing} onChange={(e) => { set("marketing")(e); saveContact(e.target.checked) }} className="mt-0.5 size-4 accent-black" />
            <span>Хочу получать новости о поступлениях и скидках</span>
          </label>
        </section>
      </div>

      <aside className="h-fit rounded-[22px] bg-surface p-6 md:sticky md:top-[96px]">
        <p className="text-[22px] tracking-tight">Ваш заказ</p>
        {/* Размер и количество можно поменять и здесь */}
        <div className="mt-2 border-b border-line pb-4"><CartLines cart={cart} compact />{cartError && <p className="mt-2 text-[12px] text-sale" role="alert">{cartError}</p>}</div>
        <div className="mt-5"><OrderSummary cart={cart} delivery={quote ? quote.amount : null} gift={gift ? { code: gift.code, amount: giftAmount } : null} /></div>
        {error && (
          <div className="mt-4 text-[13px] text-sale" role="alert">
            <p>{error}</p>
            {retry && <button type="submit" disabled={sending} className="pill pill-sm mt-3 text-foreground">Проверить ещё раз</button>}
          </div>
        )}
        <button type="submit" disabled={sending} className="mt-5 h-12 w-full rounded-full bg-foreground text-[14px] text-background disabled:opacity-60">
          {sending ? "Оформляем…" : payment === "tbank" || payment === "split" ? "Перейти к оплате" : "Подтвердить заказ"}
        </button>
        <CartProgress total={cart.goods_total} className="mt-5 border-t border-line pt-5" />
        <AskUs compact className="mt-4" message="Здравствуйте! Вопрос по оформлению заказа" />
      </aside>
    </form>
  )
}

function PayOption({ checked, onSelect, title, hint, icon }: { checked: boolean; onSelect: () => void; title: string; hint: string; icon: React.ReactNode }) {
  return (
    <label className={`flex cursor-pointer items-center gap-3 rounded-xl border p-4 transition-colors ${checked ? "border-foreground" : "border-line"}`}>
      <input type="radio" name="payment" checked={checked} onChange={onSelect} className="accent-black" />
      <span className="flex h-9 w-14 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-surface">{icon}</span>
      <span className="text-[14px]">
        {title}
        <span className="mt-1 block text-[12px] text-muted">{hint}</span>
      </span>
    </label>
  )
}
