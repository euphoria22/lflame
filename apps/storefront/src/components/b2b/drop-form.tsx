"use client"

import { useRouter } from "next/navigation"
import { useEffect, useMemo, useState } from "react"

import { rub, type B2bItem, type B2bSize } from "@/lib/b2b-types"
import { FileDrop, readFile } from "./file-drop"
import { B2bImg } from "./b2b-img"

type Line = { variant_id: string; title: string; brand: string | null; size: string; image: string | null; price: number; retail: number; site: number; stock: number; preorder: boolean; qty: number }
type City = { code: number; city: string; full_name: string }
type Point = { code: string; name: string; address: string; full_address: string; work_time: string }

const field = "h-11 w-full rounded-xl border border-line bg-transparent px-3 text-[14px] outline-none focus:border-foreground"
// Переключатель: выбранный — чёрный (класс .pill задаёт цвет текста сам, поэтому здесь свои классы)
const choice = (on: boolean, small = false) =>
  `inline-flex items-center rounded-full border ${small ? "px-[11px] py-[5px] text-[12px]" : "px-[14px] py-[7px] text-[13px]"} ${on ? "border-foreground bg-foreground text-background" : "border-line bg-transparent hover:border-foreground"}`
const norm = (s: string) => s.toLowerCase().replace(/ё/g, "е")

function Section({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <section className="border-t border-line py-6">
      <h2 className="flex items-baseline gap-3 text-[17px] tracking-tight"><span className="font-mono text-[12px] text-muted">{n}</span>{title}</h2>
      <div className="mt-4">{children}</div>
    </section>
  )
}

/** Новый дроп-заказ: товары → получатель → отправка (своя накладная или СДЭК от магазина) */
const SALE_STEPS = [10, 15, 20, 25, 30]
/** Цена со скидкой распродажи — как на сервере: от розницы, до 10 ₽ */
const salePrice = (retail: number, pct: number) => Math.max(0, Math.round((retail * (1 - pct / 100)) / 10) * 10)

export function B2bDropForm({ items, cdek, prepay, siteDeferred, sale, saleOwn = false, depositK, customMode = null, deposit = false, siteNoCommission, start }: { items: B2bItem[]; cdek: boolean; prepay: boolean; siteDeferred: boolean; sale: boolean; saleOwn?: boolean; depositK: number; customMode?: "commission" | "discount" | null; deposit?: boolean; siteNoCommission: boolean; start: string | null }) {
  const router = useRouter()
  const first = start ? items.find((i) => i.handle === start) : undefined
  const [q, setQ] = useState(first ? first.title : "")
  const [lines, setLines] = useState<Line[]>([])
  const [rcp, setRcp] = useState({ name: "", phone: "", email: "" })
  const [shipping, setShipping] = useState<"own" | "cdek">("own")
  const [delivery, setDelivery] = useState<"pvz" | "door">("pvz")
  const [cityQ, setCityQ] = useState("")
  const [cities, setCities] = useState<City[]>([])
  const [city, setCity] = useState<City | null>(null)
  const [points, setPoints] = useState<Point[]>([])
  const [pointQ, setPointQ] = useState("")
  const [point, setPoint] = useState<Point | null>(null)
  const [address, setAddress] = useState("")
  const [quote, setQuote] = useState<{ amount: number; days_min: number; days_max: number } | null>(null)
  const [quoteErr, setQuoteErr] = useState<string | null>(null)
  const [file, setFile] = useState<File | null>(null)
  // Чек об оплате — по желанию, можно приложить и позже в списке заказов
  const [receipt, setReceipt] = useState<File | null>(null)
  const [ref, setRef] = useState("")
  // «Заказ с сайта»: деньги у партнёра, заказ уходит во взаимозачёт (если эта галочка ему включена)
  const [fromSite, setFromSite] = useState(false)
  // Распродажа: скидка покупателю от розницы; null — обычная цена
  const [salePct, setSalePct] = useState<number | null>(null)
  const [custom, setCustom] = useState("")
  // Своя цена: партнёр продал по своей цене (у каждого размера), процент и куда заработок (если ему включено)
  const [own, setOwn] = useState(false)
  const [ownPrices, setOwnPrices] = useState<Record<string, string>>({})
  const [ownPct, setOwnPct] = useState("")
  const [ownDeposit, setOwnDeposit] = useState(false)
  // Распродажа со своей ценой: нам — не больше цены на сайте, всё сверху — заработок партнёра (ТЗ, п. 9.10)
  const [so, setSo] = useState(false)
  const defaultSale = (l: { price: number; retail: number; site?: number }) => (so ? l.site ?? l.retail : Math.max(l.retail, l.price))
  const salePriceOf = (l: { variant_id: string; price: number; retail: number; site?: number }) => Number(ownPrices[l.variant_id] ?? defaultSale(l)) || 0
  const pick = (mode: { pct?: number | null; own?: boolean; so?: boolean }) => {
    if (Boolean(mode.so) !== so) setOwnPrices({})
    setSalePct(mode.pct ?? null); setOwn(Boolean(mode.own)); setSo(Boolean(mode.so))
  }
  // Цена партнёра при своей цене: комиссия — от цены продажи, скидка — от нашей розницы
  const ownPartnerPrice = (l: { variant_id: string; price: number; retail: number }) =>
    Math.round((customMode === "discount" ? Math.max(l.retail, l.price) : salePriceOf(l)) * (1 - (Number(ownPct) || 0) / 100) * 100) / 100
  // Цена строки: своя цена — цена партнёра; распродажа — розница со скидкой; заказ с сайта «без комиссии» — полная розница; иначе — цена партнёра
  const priceOf = (l: { variant_id: string; price: number; retail: number; site: number }) =>
    so ? Math.min(salePriceOf(l), l.site) : own ? ownPartnerPrice(l) : salePct !== null ? salePrice(Math.max(l.retail, l.price), salePct) : siteDeferred && fromSite && siteNoCommission ? Math.max(l.retail, l.price) : l.price
  const [comment, setComment] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const found = useMemo(() => {
    const words = norm(q).split(/\s+/).filter(Boolean)
    if (!words.length) return []
    return items.filter((i) => {
      const hay = norm(`${i.brand?.name ?? ""} ${i.title} ${i.sizes.map((s) => s.sku ?? "").join(" ")}`)
      return words.every((w) => hay.includes(w))
    }).slice(0, 8)
  }, [q, items])

  const add = (i: B2bItem, s: B2bSize) => {
    setLines((cur) => {
      const has = cur.find((l) => l.variant_id === s.variant_id)
      if (has) return cur.map((l) => (l.variant_id === s.variant_id ? { ...l, qty: Math.min(s.stock, l.qty + 1) } : l))
      return [...cur, { variant_id: s.variant_id, title: i.title, brand: i.brand?.name ?? null, size: s.size, image: i.image, price: s.drop ?? s.cash, retail: s.retail, site: s.site ?? s.retail, stock: s.stock, preorder: i.preorder, qty: 1 }]
    })
  }
  const setQty = (id: string, qty: number) => setLines((cur) => cur.flatMap((l) => (l.variant_id !== id ? [l] : qty > 0 ? [{ ...l, qty: Math.min(l.stock, qty) }] : [])))

  // Город СДЭК: подсказки по мере ввода
  useEffect(() => {
    if (shipping !== "cdek" || cityQ.trim().length < 2 || city?.full_name === cityQ) return
    const t = setTimeout(async () => {
      const r = await fetch(`/api/delivery/cities?q=${encodeURIComponent(cityQ.trim())}`).catch(() => null)
      const d = (await r?.json().catch(() => ({}))) as { cities?: City[] }
      setCities(d.cities ?? [])
    }, 250)
    return () => clearTimeout(t)
  }, [cityQ, shipping, city])

  useEffect(() => {
    if (!city) return
    let alive = true
    fetch(`/api/delivery/points?city_code=${city.code}`).then((r) => r.json()).then((d: { points?: Point[] }) => { if (alive) setPoints(d.points ?? []) }).catch(() => null)
    return () => { alive = false }
  }, [city])

  // Стоимость СДЭК — когда известны город, способ и товары
  const quoteKey = shipping === "cdek" && city && lines.length ? `${city.code}:${delivery}:${lines.map((l) => `${l.variant_id}x${l.qty}`).join(",")}` : ""
  useEffect(() => {
    if (!quoteKey || !city) return
    let alive = true
    const t = setTimeout(async () => {
      const r = await fetch("/api/b2b/drop/quote", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ items: lines.map((l) => ({ variant_id: l.variant_id, qty: l.qty })), recipient: { city_code: city.code, delivery } }) }).catch(() => null)
      const d = (await r?.json().catch(() => ({}))) as { amount?: number; days_min?: number; days_max?: number; error?: string }
      if (!alive) return
      if (r?.ok && typeof d.amount === "number") { setQuote({ amount: d.amount, days_min: d.days_min ?? 0, days_max: d.days_max ?? 0 }); setQuoteErr(null) } else { setQuote(null); setQuoteErr(d.error ?? "СДЭК не посчитал доставку") }
    }, 300)
    return () => { alive = false; clearTimeout(t) }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- пересчёт только при смене ключа
  }, [quoteKey])

  const shownPoints = useMemo(() => {
    const w = norm(pointQ).split(/\s+/).filter(Boolean)
    return points.filter((p) => w.every((x) => norm(`${p.address} ${p.name}`).includes(x))).slice(0, 30)
  }, [points, pointQ])

  const goods = lines.reduce((a, l) => a + l.qty * priceOf(l), 0)
  const retail = own || so ? lines.reduce((a, l) => a + l.qty * salePriceOf(l), 0) : salePct === null ? lines.reduce((a, l) => a + l.qty * Math.max(l.retail, l.price), 0) : goods
  // Заработок партнёра при своей цене и куда он уходит
  const ownEarn = retail - goods
  const ownToDeposit = own && deposit && ownDeposit
  // Распродажа со своей ценой: продал дороже сайта — заработок во взаимозачёт и без депозита; иначе депозит с суммы
  const soDeposit = so && ownEarn <= 0 ? goods * depositK : 0
  const hasPrice = sale || saleOwn || Boolean(customMode)
  // Выбранный режим цены — для карточек в блоке «Цена»
  const mode = so ? "so" : own ? "own" : salePct !== null || custom ? "sale" : "normal"
  const ship = shipping === "cdek" ? quote?.amount ?? 0 : 0
  const deferred = !prepay || (siteDeferred && fromSite)
  // Первый шаг «Откуда заказ» — если партнёру включены заказы с сайта
  const off = siteDeferred && prepay ? 1 : 0
  // Заказ с сайта у партнёра «без комиссии»: должен полную цену покупателя
  const noCommission = siteDeferred && fromSite && siteNoCommission && salePct === null && !own && !so

  const submit = async () => {
    setError(null)
    if (!lines.length) { setError("Добавьте товары"); return }
    if (own) {
      if (ownPct === "") { setError("Укажите процент"); return }
      const bad = lines.find((l) => !(salePriceOf(l) > 0))
      if (bad) { setError(`${bad.title}: укажите цену продажи`); return }
      const low = lines.find((l) => ownPartnerPrice(l) > salePriceOf(l))
      if (low) { setError(`${low.title}: цена продажи ниже вашей цены`); return }
    }
    if (so) {
      const bad = lines.find((l) => !(salePriceOf(l) > 0))
      if (bad) { setError(`${bad.title}: укажите цену продажи`); return }
    }
    setBusy(true)
    const label = shipping === "own" && file ? { data: await readFile(file).catch(() => ""), name: file.name } : undefined
    const receiptFile = receipt ? { data: await readFile(receipt).catch(() => ""), name: receipt.name } : undefined
    const body = {
      items: lines.map((l) => ({ variant_id: l.variant_id, qty: l.qty })),
      recipient: {
        ...rcp, delivery: shipping === "cdek" ? delivery : "pvz",
        city: city?.full_name ?? "", city_code: city?.code ?? null,
        pvz_code: point?.code ?? null, pvz_address: point?.address ?? null, address: delivery === "door" ? address : null,
      },
      shipping, partner_ref: ref, comment, label, receipt: receiptFile, from_site: siteDeferred && fromSite, sale_pct: own || so ? null : salePct,
      sale_own: so ? { prices: Object.fromEntries(lines.map((l) => [l.variant_id, salePriceOf(l)])) } : null,
      custom: own ? { pct: Number(ownPct) || 0, deposit: ownToDeposit, prices: Object.fromEntries(lines.map((l) => [l.variant_id, salePriceOf(l)])) } : null,
    }
    const r = await fetch("/api/b2b/drop/orders", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null)
    const d = (await r?.json().catch(() => ({}))) as { order?: { number: number }; error?: string; label_error?: string | null }
    setBusy(false)
    if (!r?.ok || !d.order) { setError(d.error ?? "Не получилось отправить. Попробуйте ещё раз"); return }
    router.push(`/drop?sent=${d.order.number}`)
    router.refresh()
  }

  return (
    <div className="mx-auto grid max-w-[1200px] gap-8 px-4 pb-24 pt-6 md:px-6 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div>
        <h1 className="text-[24px] tracking-tight">Новый дроп-заказ</h1>
        <p className="mt-1 text-[13px] text-muted">Отправим вашему покупателю без чеков и упаковки Laflamme.</p>

        {siteDeferred && prepay && (
          <Section n={1} title="Откуда заказ">
            <div className="grid gap-2 md:grid-cols-2">
              {([[false, "Обычный заказ", "Покупатель оплатит заказ нам"], [true, "Заказ с вашего сайта", "Покупатель уже оплатил вам"]] as const).map(([v, t, d]) => (
                <button key={t} type="button" onClick={() => setFromSite(v)} className={`rounded-xl border p-3 text-left ${fromSite === v ? "border-foreground" : "border-line hover:border-foreground/40"}`}>
                  <span className="block text-[14px]">{t}</span>
                  <span className="block text-[12px] text-muted">{d}</span>
                </button>
              ))}
            </div>
            <p className="mt-2 text-[12px] text-muted">{fromSite ? `Заказ уйдёт во взаимозачёт ${siteNoCommission ? "по полной цене, без комиссии" : "по вашей цене"}.` : "Ваша комиссия уйдёт во взаимозачёт."}</p>
          </Section>
        )}
        <Section n={1 + off} title="Товары">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Бренд, название или артикул" className={field} />
          {found.length > 0 && (
            <div className="mt-2 divide-y divide-line rounded-xl border border-line">
              {found.map((i) => (
                <div key={i.id} className="flex gap-3 px-3 py-2.5">
                  <div className="h-14 w-10 shrink-0 overflow-hidden rounded bg-[#f2f2f2]">{i.image && <B2bImg src={i.image} sizes="40px" />}</div>
                  <div className="min-w-0 flex-1">
                  <p className="text-[13px]"><span className="font-mono text-[11px] uppercase text-muted">{i.brand?.name} </span>{i.title}</p>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {i.sizes.map((s) => {
                      // Нет остатка или цена требует уточнения — не заказать
                      const off = s.stock < 1 || !!s.drop_ask
                      return (
                        <button key={s.variant_id} type="button" disabled={off} onClick={() => add(i, s)} className="rounded-full border border-line px-2.5 py-1 font-mono text-[11px] hover:border-foreground disabled:opacity-30">
                          {s.size} · {s.drop_ask ? "цена уточняется" : rub(so ? s.site ?? s.retail : salePct === null ? s.drop ?? s.cash : salePrice(Math.max(s.retail, s.drop ?? s.cash), salePct))}
                        </button>
                      )
                    })}
                  </div>
                  </div>
                </div>
              ))}
            </div>
          )}
          {lines.length > 0 && (
            <div className="mt-4 divide-y divide-line border-y border-line">
              {lines.map((l) => (
                <div key={l.variant_id} className="flex flex-wrap items-center gap-3 py-2.5 sm:flex-nowrap">
                  <div className="h-14 w-10 shrink-0 overflow-hidden rounded bg-[#f2f2f2]">{l.image && <B2bImg src={l.image} sizes="40px" />}</div>
                  <div className="min-w-0 flex-1 text-[13px]">
                    <p className="font-mono text-[11px] uppercase text-muted">{l.brand}</p>
                    <p className="line-clamp-1">{l.title}</p>
                    <p className="font-mono text-[11px] text-muted">размер {l.size} · {`в наличии ${l.stock}`}</p>
                  </div>
                  {/* На телефоне количество и цена — отдельной строкой под названием */}
                  <div className="flex w-full items-center justify-between gap-3 pl-[52px] sm:w-auto sm:pl-0">
                  <div className="flex items-center rounded-full border border-line font-mono text-[13px]">
                    <button type="button" onClick={() => setQty(l.variant_id, l.qty - 1)} className="h-8 w-8" aria-label="Меньше">−</button>
                    <span className="w-6 text-center">{l.qty}</span>
                    <button type="button" disabled={l.qty >= l.stock} onClick={() => setQty(l.variant_id, l.qty + 1)} className="h-8 w-8 disabled:opacity-30" aria-label="Больше">+</button>
                  </div>
                  {own || so ? (
                    <label className="flex w-32 flex-col items-end text-[11px] text-muted sm:w-28">
                      цена продажи
                      <input value={ownPrices[l.variant_id] ?? String(defaultSale(l))} onChange={(e) => setOwnPrices({ ...ownPrices, [l.variant_id]: e.target.value.replace(/[^\d]/g, "").slice(0, 7) })} inputMode="numeric" className="mt-0.5 h-8 w-full rounded-full border border-line px-3 text-right font-mono text-[13px] text-foreground outline-none focus:border-foreground" />
                      {so && <span className="mt-0.5 whitespace-nowrap">на сайте {rub(l.site)}{salePriceOf(l) > l.site ? <span className="text-foreground"> · +{rub(l.qty * (salePriceOf(l) - l.site))}</span> : null}</span>}
                    </label>
                  ) : (
                  <span className="w-24 text-right font-mono text-[13px]">{salePct !== null && <s className="mr-1 block text-[11px] text-muted">{rub(l.qty * Math.max(l.retail, l.price))}</s>}{rub(l.qty * priceOf(l))}</span>
                  )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Section>

        <Section n={2 + off} title="Получатель">
          <div className="grid gap-3 md:grid-cols-3">
            <input value={rcp.name} onChange={(e) => setRcp({ ...rcp, name: e.target.value })} placeholder={shipping === "cdek" ? "Имя и фамилия" : "Имя — необязательно"} autoComplete="off" className={field} />
            <input value={rcp.phone} onChange={(e) => setRcp({ ...rcp, phone: e.target.value })} placeholder={shipping === "cdek" ? "Телефон" : "Телефон — необязательно"} inputMode="tel" autoComplete="off" className={field} />
            <input value={rcp.email} onChange={(e) => setRcp({ ...rcp, email: e.target.value })} placeholder="Почта — необязательно" inputMode="email" autoComplete="off" className={field} />
          </div>
        </Section>

        <Section n={3 + off} title="Отправка">
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => setShipping("own")} className={choice(shipping === "own")}>Моя накладная</button>
            {cdek && <button type="button" onClick={() => setShipping("cdek")} className={choice(shipping === "cdek")}>СДЭК от магазина</button>}
          </div>
          {shipping === "own" ? (
            <div className="mt-4">
              <p className="text-[13px] text-muted">Оформите отправку в своём кабинете службы доставки и приложите накладную. Можно и позже — в списке заказов.</p>
              <div className="mt-3 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2.5 text-[13px] text-amber-950">
                <b className="font-medium">СДЭК: только штрихкод формата A6 в PDF.</b> Накладную в другом формате или размере мы не сможем распечатать — заказ не уйдёт.
              </div>
              <div className="mt-3"><FileDrop title="Накладная" hint="СДЭК — штрихкод A6, PDF · другие службы — PDF, JPG или PNG · до 5 МБ" file={file} onFile={setFile} /></div>
              {file && !/\.pdf$/i.test(file.name) && <p className="mt-2 text-[12px] text-sale">Это не PDF. Для СДЭК нужен штрихкод A6 в PDF — иначе отправить не получится.</p>}
            </div>
          ) : (
            <div className="mt-4 space-y-3">
              <p className="text-[13px] text-muted">В накладной отправителем будете вы, без упоминания Laflamme. Стоимость доставки добавится к заказу.</p>
              <div className="flex gap-2">
                <button type="button" onClick={() => setDelivery("pvz")} className={choice(delivery === "pvz", true)}>В пункт выдачи</button>
                <button type="button" onClick={() => setDelivery("door")} className={choice(delivery === "door", true)}>Курьером</button>
              </div>
              <div className="relative">
                <input value={cityQ} onChange={(e) => { setCityQ(e.target.value); setCity(null); setPoint(null); setPoints([]); setQuote(null) }} placeholder="Город" autoComplete="off" className={field} />
                {!city && cities.length > 0 && cityQ.trim().length >= 2 && (
                  <div className="absolute inset-x-0 top-12 z-10 max-h-64 overflow-auto rounded-xl border border-line bg-background shadow-lg">
                    {cities.slice(0, 10).map((c) => (
                      <button key={c.code} type="button" onClick={() => { setCity(c); setCityQ(c.full_name); setCities([]) }} className="block w-full px-3 py-2 text-left text-[13px] hover:bg-black/5">{c.full_name}</button>
                    ))}
                  </div>
                )}
              </div>
              {city && delivery === "pvz" && (
                <div>
                  <input value={pointQ} onChange={(e) => setPointQ(e.target.value)} placeholder={points.length ? `Улица или название пункта · всего ${points.length}` : "Загружаем пункты…"} className={field} />
                  {point
                    ? <p className="mt-2 text-[13px]">Пункт: {point.address} <button type="button" onClick={() => setPoint(null)} className="ml-2 text-muted underline underline-offset-4">изменить</button></p>
                    : (
                      <div className="mt-2 max-h-64 divide-y divide-line overflow-auto rounded-xl border border-line">
                        {shownPoints.map((p) => (
                          <button key={p.code} type="button" onClick={() => setPoint(p)} className="block w-full px-3 py-2 text-left hover:bg-black/5">
                            <span className="text-[13px]">{p.address}</span>
                            <span className="block text-[11px] text-muted">{p.work_time}</span>
                          </button>
                        ))}
                        {!shownPoints.length && points.length > 0 && <p className="px-3 py-2 text-[13px] text-muted">Ничего не нашлось</p>}
                      </div>
                    )}
                </div>
              )}
              {city && delivery === "door" && <input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Улица, дом, квартира" className={field} />}
              {quote && <p className="text-[13px]">Доставка: <span className="font-mono">{rub(quote.amount)}</span>{quote.days_max ? <span className="text-muted"> · {quote.days_min === quote.days_max ? quote.days_max : `${quote.days_min}–${quote.days_max}`} дн.</span> : null}</p>}
              {quoteErr && <p className="text-[12px] text-sale">{quoteErr}</p>}
            </div>
          )}
        </Section>

        {hasPrice && (
          <Section n={4 + off} title="Цена">
            <div className="grid gap-2 sm:grid-cols-2">
              {([
                ["normal", "Обычная", "Покупатель платит розницу, ваша комиссия — во взаимозачёт", true],
                ["own", "Своя цена", "Вы продали по своей цене и указываете свой процент", Boolean(customMode)],
                ["so", "Распродажа — своя цена", "Цена продажи ваша, нам — не больше цены на сайте", saleOwn],
                ["sale", "Распродажа со скидкой", "Скидка покупателю от розницы: 10–30% или своя", sale],
              ] as const).filter((x) => x[3]).map(([m, t, d]) => {
                const on = mode === m
                return (
                  <button key={m} type="button" onClick={() => { setCustom(""); pick(m === "own" ? { own: true } : m === "so" ? { so: true } : m === "sale" ? { pct: salePct ?? SALE_STEPS[0] } : {}) }}
                    className={`flex items-start gap-3 rounded-xl border p-3 text-left transition-colors ${on ? "border-foreground bg-black/[0.03]" : "border-line hover:border-foreground/40"}`}>
                    <span className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${on ? "border-foreground" : "border-line"}`}>{on && <span className="h-2 w-2 rounded-full bg-foreground" />}</span>
                    <span><span className="block text-[14px]">{t}</span><span className="block text-[12px] text-muted">{d}</span></span>
                  </button>
                )
              })}
            </div>
            {mode === "sale" && (
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <span className="text-[13px] text-muted">Скидка</span>
                <div className="inline-flex overflow-hidden rounded-full border border-line">
                  {SALE_STEPS.map((p) => {
                    const on = salePct === p && !custom
                    return <button key={p} type="button" onClick={() => { setCustom(""); pick({ pct: p }) }} className={`border-r border-line px-3.5 py-1.5 font-mono text-[13px] last:border-r-0 ${on ? "bg-foreground text-background" : "hover:bg-black/5"}`}>{p}%</button>
                  })}
                </div>
                <label className="flex items-center gap-1.5 text-[13px] text-muted">
                  другая
                  <input value={custom} onChange={(e) => { const v = e.target.value.replace(/[^\d]/g, "").slice(0, 2); setCustom(v); if (Number(v) > 0) pick({ pct: Number(v) }) }} placeholder="—" inputMode="numeric" className={`h-8 w-14 rounded-full border px-2 text-center font-mono text-foreground outline-none ${custom ? "border-foreground" : "border-line"}`} />%
                </label>
              </div>
            )}
            {so ? (
              <p className="mt-3 text-[12px] text-muted">Цену продажи укажите у каждого товара выше — по ней платит покупатель. Нам — не больше цены на сайте. Продали дороже — разница ваш заработок во взаимозачёт, депозит по такому заказу не начисляется. Без заработка — комиссии нет{depositK ? `, депозит на выкуп пополнится на сумму заказа × ${depositK} после отправки` : ""}.</p>
            ) : own ? (
              <div className="mt-3 space-y-2">
                <label className="flex items-center gap-2 text-[13px]">
                  {customMode === "discount" ? "Ваша скидка от нашей розницы" : "Ваша комиссия от цены продажи"}
                  <input value={ownPct} onChange={(e) => setOwnPct(e.target.value.replace(/[^\d.,]/g, "").replace(",", ".").slice(0, 4))} inputMode="decimal" placeholder="0" className="h-8 w-16 rounded-full border border-line px-3 text-center font-mono outline-none focus:border-foreground" />%
                </label>
                {deposit && (
                  <label className="flex items-center gap-2 text-[13px]">
                    <input type="checkbox" checked={ownDeposit} onChange={(e) => setOwnDeposit(e.target.checked)} />
                    Заработок с заказа — на депозит на выкуп (а не во взаимозачёт)
                  </label>
                )}
                <p className="text-[12px] text-muted">Цену продажи укажите у каждого товара выше — по ней платит покупатель. {customMode === "discount" ? "Ваша цена — наша розница минус процент, всё сверху — ваш заработок." : "Ваш заработок — процент от цены продажи."}</p>
              </div>
            ) : (
              <p className="mt-3 text-[12px] text-muted">{salePct === null ? "Покупатель платит розницу, ваша комиссия — во взаимозачёт." : `Покупатель получает скидку ${salePct}% от розницы. Комиссии нет${depositK ? `, но после отправки ваш депозит на выкуп пополнится на сумму заказа × ${depositK}` : ""}.`}</p>
            )}
          </Section>
        )}

        <Section n={(hasPrice ? 5 : 4) + off} title="Чек об оплате">
          <FileDrop title="Чек об оплате" hint="если уже оплатили — можно и позже, в списке заказов" file={receipt} onFile={setReceipt} />
        </Section>

        <Section n={(hasPrice ? 6 : 5) + off} title="Для себя">
          <div className="grid gap-3 md:grid-cols-[200px_minmax(0,1fr)]">
            <input value={ref} onChange={(e) => setRef(e.target.value)} placeholder="Номер заказа у вас" className={field} />
            <input value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Комментарий менеджеру" className={field} />
          </div>
        </Section>
      </div>

      <aside className="lg:sticky lg:top-20 lg:self-start">
        <div className="rounded-2xl border border-line p-5">
          {so ? (
            <dl className="space-y-2 text-[14px]">
              <div className="flex justify-between"><dt className="text-muted">Цена продажи, {lines.reduce((a, l) => a + l.qty, 0)} шт</dt><dd className="font-mono">{rub(retail)}</dd></div>
              {shipping === "cdek" && <div className="flex justify-between"><dt className="text-muted">Доставка СДЭК</dt><dd className="font-mono">{quote ? rub(quote.amount) : "—"}</dd></div>}
              <div className="flex justify-between border-t border-line pt-2 text-[16px]"><dt>{deferred ? "Во взаимозачёт" : "Покупатель платит"}</dt><dd className="font-mono">{rub((deferred ? goods : retail) + ship)}</dd></div>
              {ownEarn > 0
                ? <div className="flex justify-between text-[14px]"><dt className="text-muted">Ваш заработок (дороже сайта)</dt><dd className="font-mono">{rub(ownEarn)}</dd></div>
                : depositK > 0 && <div className="flex justify-between text-[14px]"><dt className="text-muted">На депозит после отправки</dt><dd className="font-mono">+{rub(soDeposit)}</dd></div>}
            </dl>
          ) : own ? (
            <dl className="space-y-2 text-[14px]">
              <div className="flex justify-between"><dt className="text-muted">Цена продажи, {lines.reduce((a, l) => a + l.qty, 0)} шт</dt><dd className="font-mono">{rub(retail)}</dd></div>
              {shipping === "cdek" && <div className="flex justify-between"><dt className="text-muted">Доставка СДЭК</dt><dd className="font-mono">{quote ? rub(quote.amount) : "—"}</dd></div>}
              <div className="flex justify-between border-t border-line pt-2 text-[16px]"><dt>{deferred ? "Во взаимозачёт" : "Покупатель платит"}</dt><dd className="font-mono">{rub((deferred && !ownToDeposit ? goods : retail) + ship)}</dd></div>
              <div className="flex justify-between text-[14px]"><dt className="text-muted">Ваш заработок{ownToDeposit ? " — на депозит" : ""}</dt><dd className="font-mono">{rub(ownEarn)}</dd></div>
            </dl>
          ) : salePct !== null ? (
            <dl className="space-y-2 text-[14px]">
              <div className="flex justify-between"><dt className="text-muted">Распродажа −{salePct}%, {lines.reduce((a, l) => a + l.qty, 0)} шт</dt><dd className="font-mono">{rub(goods)}</dd></div>
              {shipping === "cdek" && <div className="flex justify-between"><dt className="text-muted">Доставка СДЭК</dt><dd className="font-mono">{quote ? rub(quote.amount) : "—"}</dd></div>}
              <div className="flex justify-between border-t border-line pt-2 text-[16px]"><dt>{deferred ? "Во взаимозачёт" : "Покупатель платит"}</dt><dd className="font-mono">{rub(goods + ship)}</dd></div>
              <div className="flex justify-between text-[14px]"><dt className="text-muted">Комиссия</dt><dd className="font-mono">нет</dd></div>
              {depositK > 0 && <div className="flex justify-between text-[14px]"><dt className="text-muted">На депозит после отправки</dt><dd className="font-mono">+{rub(goods * depositK)}</dd></div>}
            </dl>
          ) : noCommission ? (
            <dl className="space-y-2 text-[14px]">
              <div className="flex justify-between"><dt className="text-muted">Полная цена, {lines.reduce((a, l) => a + l.qty, 0)} шт</dt><dd className="font-mono">{rub(retail)}</dd></div>
              {shipping === "cdek" && <div className="flex justify-between"><dt className="text-muted">Доставка СДЭК</dt><dd className="font-mono">{quote ? rub(quote.amount) : "—"}</dd></div>}
              <div className="flex justify-between border-t border-line pt-2 text-[16px]"><dt>Во взаимозачёт</dt><dd className="font-mono">{rub(retail + ship)}</dd></div>
              <div className="flex justify-between text-[14px]"><dt className="text-muted">Комиссия</dt><dd className="font-mono">нет</dd></div>
            </dl>
          ) : deferred ? (
            <dl className="space-y-2 text-[14px]">
              <div className="flex justify-between"><dt className="text-muted">Ваша цена, {lines.reduce((a, l) => a + l.qty, 0)} шт</dt><dd className="font-mono">{rub(goods)}</dd></div>
              {shipping === "cdek" && <div className="flex justify-between"><dt className="text-muted">Доставка СДЭК</dt><dd className="font-mono">{quote ? rub(quote.amount) : "—"}</dd></div>}
              <div className="flex justify-between border-t border-line pt-2 text-[16px]"><dt>Во взаимозачёт</dt><dd className="font-mono">{rub(goods + ship)}</dd></div>
            </dl>
          ) : (
            <dl className="space-y-2 text-[14px]">
              <div className="flex justify-between"><dt className="text-muted">Розница, {lines.reduce((a, l) => a + l.qty, 0)} шт</dt><dd className="font-mono">{rub(retail)}</dd></div>
              {shipping === "cdek" && <div className="flex justify-between"><dt className="text-muted">Доставка СДЭК</dt><dd className="font-mono">{quote ? rub(quote.amount) : "—"}</dd></div>}
              <div className="flex justify-between border-t border-line pt-2 text-[16px]"><dt>Покупатель платит</dt><dd className="font-mono">{rub(retail + ship)}</dd></div>
              <div className="flex justify-between text-[14px]"><dt className="text-muted">Ваша комиссия</dt><dd className="font-mono">{rub(retail - goods)}</dd></div>
            </dl>
          )}
          <p className="mt-3 text-[12px] leading-relaxed text-muted">{so ? `${deferred ? "Отправим после подтверждения. Сумма войдёт во взаимозачёт." : "Менеджер подтвердит наличие и пришлёт реквизиты для оплаты покупателем, после оплаты отправим."} ${ownEarn > 0 ? "Ваш заработок войдёт во взаимозачёт, депозит по заказу не начисляется." : "Депозит пополнится после отправки."}` : own ? `${deferred ? "Отправим после подтверждения. Сумма войдёт во взаимозачёт." : "Менеджер подтвердит наличие и пришлёт реквизиты для оплаты покупателем, после оплаты отправим."} ${ownToDeposit ? "Ваш заработок поступит на депозит после отправки." : "Ваш заработок войдёт в ежемесячный взаимозачёт."}` : salePct !== null ? (deferred ? "Отправим после подтверждения. Сумма войдёт во взаимозачёт, депозит пополнится после отправки." : "Менеджер подтвердит наличие и пришлёт реквизиты для оплаты покупателем. Депозит пополнится после отправки.") : deferred ? "Отправим после подтверждения. Сумма войдёт в ежемесячный взаимозачёт." : "Менеджер подтвердит наличие и пришлёт реквизиты для оплаты покупателем, после оплаты отправим. Комиссия войдёт в ежемесячный взаимозачёт."}</p>
          {error && <p className="mt-3 text-[13px] text-sale">{error}</p>}
          <button type="button" disabled={busy || !lines.length} onClick={submit} className="mt-4 h-12 w-full rounded-full bg-foreground text-[14px] text-background disabled:opacity-40">
            {busy ? "Отправляем…" : "Отправить заказ"}
          </button>
        </div>
      </aside>
    </div>
  )
}
