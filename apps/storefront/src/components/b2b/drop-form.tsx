"use client"

import { useRouter } from "next/navigation"
import { useEffect, useMemo, useState } from "react"

import { rub, withinSite, type B2bItem, type B2bSize } from "@/lib/b2b-types"
import { FileDrop, readFile, uploadReceipts } from "./file-drop"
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

type SitePrice = { site: number; base: number; discounted: boolean; promo: string | null }

/** Новый дроп-заказ: товары (с ценой продажи и видом продажи у каждой строки) → получатель → отправка */
export function B2bDropForm({ items, cdek, prepay, siteDeferred, saleOwn = false, salePromo = null, depositK, siteNoCommission, start }: { items: B2bItem[]; cdek: boolean; prepay: boolean; siteDeferred: boolean; saleOwn?: boolean; salePromo?: string | null; depositK: number; siteNoCommission: boolean; start: string | null }) {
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
  const [receipts, setReceipts] = useState<File[]>([])
  const [ref, setRef] = useState("")
  // «Заказ с сайта»: деньги у партнёра, заказ уходит во взаимозачёт (если эта галочка ему включена)
  const [fromSite, setFromSite] = useState(false)
  // Распродажа в депозит (если партнёру включена) — у каждой строки своя: нам не больше цены на сайте (ТЗ, п. 9.10).
  // В одном заказе можно смешать: товар по распродаже (депозит) и обычный товар (заработок партнёра).
  const [sites, setSites] = useState<Record<string, SitePrice>>({})
  const [dep, setDep] = useState<Record<string, boolean>>({})
  // Цена продажи у каждого размера (по умолчанию — розница; при распродаже — цена на сайте)
  const [prices, setPrices] = useState<Record<string, string>>({})
  const siteOf = (l: Line) => sites[l.variant_id]?.site ?? l.site
  // По умолчанию в распродажу идёт товар, который сейчас на сайте со скидкой
  const isDep = (l: Line) => saleOwn && (dep[l.variant_id] ?? sites[l.variant_id]?.discounted ?? false)
  const defaultSale = (l: Line) => (isDep(l) ? siteOf(l) : Math.max(l.retail, l.price))
  const saleOf = (l: Line) => Number(prices[l.variant_id] ?? defaultSale(l)) || 0
  const pickDep = (l: Line, v: boolean) => {
    if (v === isDep(l)) return
    setDep((d) => ({ ...d, [l.variant_id]: v }))
    setPrices((cur) => { const next = { ...cur }; delete next[l.variant_id]; return next })
  }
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
      return [...cur, { variant_id: s.variant_id, title: i.title, brand: i.brand?.name ?? null, size: s.size, image: i.image, price: s.drop ?? s.cash, retail: s.retail, site: s.site ?? s.retail, stock: s.stock, preorder: i.preorder || Boolean(s.preorder), qty: 1 }]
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

  // Цены на сайте (с акциями и промокодом) — для новых строк, если партнёру включена распродажа
  const siteKey = saleOwn ? lines.map((l) => l.variant_id).filter((v) => !sites[v]).join(",") : ""
  useEffect(() => {
    if (!siteKey) return
    let alive = true
    fetch("/api/b2b/drop/site-prices", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ variant_ids: siteKey.split(",") }) })
      .then((r) => r.json()).then((d: { prices?: Record<string, SitePrice> }) => { if (alive && d.prices) setSites((cur) => ({ ...cur, ...d.prices })) }).catch(() => null)
    return () => { alive = false }
  }, [siteKey])

  const shownPoints = useMemo(() => {
    const w = norm(pointQ).split(/\s+/).filter(Boolean)
    return points.filter((p) => w.every((x) => norm(`${p.address} ${p.name}`).includes(x))).slice(0, 30)
  }, [points, pointQ])

  // Заказ с сайта у партнёра «без комиссии»: по обычным строкам должен всю цену продажи, заработка нет
  const noCommission = siteDeferred && fromSite && siteNoCommission
  // Наша часть строки: распродажа — не больше цены сайта; без комиссии — вся цена продажи; иначе — цена партнёра (дроп)
  const ourOf = (l: Line) => (isDep(l) ? (withinSite(saleOf(l), siteOf(l)) ? saleOf(l) : siteOf(l)) : noCommission ? saleOf(l) : l.price)
  const retail = lines.reduce((a, l) => a + l.qty * saleOf(l), 0)
  const goods = lines.reduce((a, l) => a + l.qty * ourOf(l), 0)
  const earn = retail - goods
  const anyDep = lines.some(isDep)
  // Депозит — только по строкам распродажи, проданным не дороже сайта (с допуском 3% на округления)
  const soDeposit = lines.reduce((a, l) => a + (isDep(l) && withinSite(saleOf(l), siteOf(l)) ? l.qty * ourOf(l) : 0), 0) * depositK
  const ship = shipping === "cdek" ? quote?.amount ?? 0 : 0
  const deferred = !prepay || (siteDeferred && fromSite)
  // Первый шаг «Откуда заказ» — если партнёру включены заказы с сайта
  const off = siteDeferred && prepay ? 1 : 0
  const units = lines.reduce((a, l) => a + l.qty, 0)

  const submit = async () => {
    setError(null)
    if (!lines.length) { setError("Добавьте товары"); return }
    const bad = lines.find((l) => !(saleOf(l) > 0))
    if (bad) { setError(`${bad.title}: укажите цену продажи`); return }
    const low = !noCommission ? lines.find((l) => !isDep(l) && saleOf(l) < l.price) : undefined
    if (low) { setError(`${low.title}: цена продажи ниже вашей цены ${rub(low.price)}`); return }
    setBusy(true)
    const label = shipping === "own" && file ? { data: await readFile(file).catch(() => ""), name: file.name } : undefined
    // Чеки — сразу с заказом, пока влезают в один запрос (~6 МБ); остальные дозагрузим к созданному заказу
    const inline: { data: string; name: string }[] = []
    const later: File[] = []
    let size = label?.data.length ?? 0
    for (const f of receipts) {
      const data = await readFile(f).catch(() => "")
      if (!data) continue
      if (size + data.length < 6_000_000) { inline.push({ data, name: f.name }); size += data.length } else later.push(f)
    }
    const body = {
      items: lines.map((l) => ({ variant_id: l.variant_id, qty: l.qty })),
      recipient: {
        ...rcp, delivery: shipping === "cdek" ? delivery : "pvz",
        city: city?.full_name ?? "", city_code: city?.code ?? null,
        pvz_code: point?.code ?? null, pvz_address: point?.address ?? null, address: delivery === "door" ? address : null,
      },
      shipping, partner_ref: ref, comment, label, receipts: inline, from_site: siteDeferred && fromSite,
      // Цены продажи; если есть строки распродажи — sale_own с отметкой у каждой строки
      sale_own: anyDep ? { prices: Object.fromEntries(lines.map((l) => [l.variant_id, saleOf(l)])), deposit: Object.fromEntries(lines.map((l) => [l.variant_id, isDep(l)])) } : null,
      prices: anyDep ? null : Object.fromEntries(lines.map((l) => [l.variant_id, saleOf(l)])),
    }
    const r = await fetch("/api/b2b/drop/orders", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null)
    const d = (await r?.json().catch(() => ({}))) as { order?: { id: string; number: number }; error?: string; label_error?: string | null }
    if (!r?.ok || !d.order) { setBusy(false); setError(d.error ?? "Не получилось отправить. Попробуйте ещё раз"); return }
    if (later.length) await uploadReceipts(d.order.id, later)
    setBusy(false)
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
            <p className="mt-2 text-[12px] text-muted">{fromSite ? `Заказ уйдёт во взаимозачёт ${siteNoCommission ? "по полной цене, без комиссии" : "по вашей цене"}.` : "Ваш заработок уйдёт во взаимозачёт."}</p>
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
                          {s.size} · {s.drop_ask ? "цена уточняется" : rub(s.drop ?? s.cash)}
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
                <div key={l.variant_id} className={`flex flex-wrap items-center gap-3 py-2.5 ${saleOwn ? "" : "sm:flex-nowrap"}`}>
                  <div className="h-14 w-10 shrink-0 overflow-hidden rounded bg-[#f2f2f2]">{l.image && <B2bImg src={l.image} sizes="40px" />}</div>
                  <div className="min-w-0 flex-1 text-[13px]">
                    <p className="font-mono text-[11px] uppercase text-muted">{l.brand}</p>
                    <p className="line-clamp-1">{l.title}</p>
                    <p className="font-mono text-[11px] text-muted">размер {l.size} · {`в наличии ${l.stock}`}</p>
                  </div>
                  {/* На телефоне количество и цена — отдельной строкой под названием */}
                  <div className={`flex w-full items-center justify-between gap-3 pl-[52px] ${saleOwn ? "" : "sm:w-auto sm:pl-0"}`}>
                  <div className="flex items-center rounded-full border border-line font-mono text-[13px]">
                    <button type="button" onClick={() => setQty(l.variant_id, l.qty - 1)} className="h-8 w-8" aria-label="Меньше">−</button>
                    <span className="w-6 text-center">{l.qty}</span>
                    <button type="button" disabled={l.qty >= l.stock} onClick={() => setQty(l.variant_id, l.qty + 1)} className="h-8 w-8 disabled:opacity-30" aria-label="Больше">+</button>
                  </div>
                  <label className="flex w-36 flex-col items-end text-[11px] text-muted sm:w-32">
                    цена продажи
                    <input value={prices[l.variant_id] ?? String(defaultSale(l))} onChange={(e) => setPrices({ ...prices, [l.variant_id]: e.target.value.replace(/[^\d]/g, "").slice(0, 7) })} inputMode="numeric" className={`mt-0.5 h-8 w-full rounded-full border px-3 text-right font-mono text-[13px] text-foreground outline-none focus:border-foreground ${!isDep(l) && !noCommission && saleOf(l) < l.price ? "border-sale" : "border-line"}`} />
                    <span className="mt-0.5 whitespace-nowrap">
                      {isDep(l) ? <>на сайте {rub(siteOf(l))}</> : noCommission ? "без комиссии" : <>ваша цена {rub(l.price)}</>}
                      {saleOf(l) > ourOf(l) && <span className="text-foreground"> · +{rub(l.qty * (saleOf(l) - ourOf(l)))}</span>}
                    </span>
                  </label>
                  </div>
                  {saleOwn && (
                    <div className="flex w-full gap-1.5 pl-[52px]">
                      <button type="button" onClick={() => pickDep(l, false)} className={choice(!isDep(l), true)}>Обычная продажа</button>
                      <button type="button" onClick={() => pickDep(l, true)} className={choice(isDep(l), true)}>Распродажа в депозит</button>
                      {sites[l.variant_id]?.discounted && <span className="self-center text-[11px] text-muted">на сайте со скидкой</span>}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
          {lines.length > 0 && !noCommission && <p className="mt-2 text-[12px] text-muted">Цену продажи можно изменить: всё, что выше вашей цены, — ваш заработок. Ниже вашей цены продать нельзя.</p>}
          {lines.length > 0 && saleOwn && (
            <p className="mt-2 text-[12px] text-muted">
              «Распродажа в депозит»: нам — цена на сайте{salePromo ? ` с промокодом ${salePromo}` : ""}. Продали не дороже (допуск +3% на округления) — заработка нет, нам вся сумма{depositK ? `, депозит пополнится на её сумму × ${depositK} после отправки` : ""}; дороже — разница ваша, депозита по строке нет. Такие товары идут в план распродажи. В одном заказе можно смешивать оба вида.
            </p>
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

        <Section n={4 + off} title="Чек об оплате">
          <FileDrop title={receipts.length ? "Добавить ещё чек" : "Чек об оплате"} hint="если уже оплатили — можно и позже, в списке заказов" onFiles={(fs) => setReceipts((cur) => [...cur, ...fs].slice(0, 10))} />
          {receipts.length > 0 && (
            <ul className="mt-2 space-y-1 text-[12px]">
              {receipts.map((f, k) => (
                <li key={k} className="flex items-baseline gap-3">
                  <span className="min-w-0 break-all">{f.name}</span>
                  <button type="button" onClick={() => setReceipts((cur) => cur.filter((_, j) => j !== k))} className="text-muted hover:text-sale">Убрать</button>
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section n={5 + off} title="Для себя">
          <div className="grid gap-3 md:grid-cols-[200px_minmax(0,1fr)]">
            <input value={ref} onChange={(e) => setRef(e.target.value)} placeholder="Номер заказа у вас" className={field} />
            <input value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Комментарий менеджеру" className={field} />
          </div>
        </Section>
      </div>

      <aside className="lg:sticky lg:top-20 lg:self-start">
        <div className="rounded-2xl border border-line p-5">
          <dl className="space-y-2 text-[14px]">
            <div className="flex justify-between"><dt className="text-muted">Цена продажи, {units} шт</dt><dd className="font-mono">{rub(retail)}</dd></div>
            {shipping === "cdek" && <div className="flex justify-between"><dt className="text-muted">Доставка СДЭК</dt><dd className="font-mono">{quote ? rub(quote.amount) : "—"}</dd></div>}
            <div className="flex justify-between border-t border-line pt-2 text-[16px]"><dt>{deferred ? "Во взаимозачёт" : "Покупатель платит"}</dt><dd className="font-mono">{rub((deferred ? goods : retail) + ship)}</dd></div>
            {noCommission
              ? <div className="flex justify-between"><dt className="text-muted">Комиссия</dt><dd className="font-mono">нет</dd></div>
              : (!anyDep || earn > 0) && <div className="flex justify-between"><dt className="text-muted">Ваш заработок</dt><dd className="font-mono">{rub(earn)}</dd></div>}
            {soDeposit > 0 && <div className="flex justify-between"><dt className="text-muted">На депозит после отправки</dt><dd className="font-mono">+{rub(soDeposit)}</dd></div>}
          </dl>
          <p className="mt-3 text-[12px] leading-relaxed text-muted">
            {deferred ? "Отправим после подтверждения." : "Менеджер подтвердит наличие и пришлёт реквизиты для оплаты покупателем, после оплаты отправим."}{" "}
            {soDeposit > 0 ? `Депозит пополнится после отправки.${earn > 0 ? " Заработок по обычным товарам войдёт во взаимозачёт." : ""}` : earn > 0 ? (deferred ? "Вы должны нам сумму «во взаимозачёт», заработок остаётся у вас." : "Ваш заработок войдёт в ежемесячный взаимозачёт.") : "Сумма войдёт в ежемесячный взаимозачёт."}
          </p>
          {error && <p className="mt-3 text-[13px] text-sale">{error}</p>}
          <button type="button" disabled={busy || !lines.length} onClick={submit} className="mt-4 h-12 w-full rounded-full bg-foreground text-[14px] text-background disabled:opacity-40">
            {busy ? "Отправляем…" : "Отправить заказ"}
          </button>
        </div>
      </aside>
    </div>
  )
}
