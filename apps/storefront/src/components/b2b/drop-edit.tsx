"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useEffect, useMemo, useState } from "react"

import { rub, withinSite, type B2bItem, type B2bSize } from "@/lib/b2b-types"
import { B2bImg } from "./b2b-img"

/** Изменить состав дроп-заказа, пока он не отправлен (ТЗ, п. 9.10): добавить, убрать, количество, цена продажи, вид продажи строки */

export type EditOrder = {
  order: { id: string; number: number; status: string; sale_own: boolean; from_site: boolean; shipping: "own" | "cdek" | null; delivery_cost: number; editable: boolean }
  items: { variant_id: string | null; title: string; brand: string | null; size: string | null; image: string | null; qty: number; price: number; retail_price: number | null; deposit?: boolean }[]
}
type Line = { variant_id: string; title: string; brand: string | null; size: string; image: string | null; price: number; site: number; max: number; qty: number; sale: string; was: number; dep: boolean | null; retail: number }
type SitePrice = { site: number; discounted: boolean }

const field = "h-11 w-full rounded-xl border border-line bg-transparent px-3 text-[14px] outline-none focus:border-foreground"
const norm = (s: string) => s.toLowerCase().replace(/ё/g, "е")

export function B2bDropEdit({ data, catalog, noCommission, saleOwn = false, depositK = 0 }: { data: EditOrder; catalog: B2bItem[]; noCommission: boolean; saleOwn?: boolean; depositK?: number }) {
  const router = useRouter()
  // Распродажа в депозит у каждой строки своя; переключать можно, если она партнёру включена
  const canDep = saleOwn
  const sizeOf = useMemo(() => new Map(catalog.flatMap((i) => i.sizes.map((s) => [s.variant_id, s] as const))), [catalog])
  const [lines, setLines] = useState<Line[]>(() => data.items.filter((i) => i.variant_id).map((i) => {
    const s = sizeOf.get(i.variant_id!)
    // Уже в заказе — эти штуки за вами; добавить можно ещё столько, сколько свободно на складе
    return {
      variant_id: i.variant_id!, title: i.title, brand: i.brand, size: i.size ?? "", image: i.image, price: i.price, site: s?.site ?? s?.retail ?? i.price,
      max: i.qty + Math.max(0, s?.stock ?? 0), qty: i.qty, sale: String(i.retail_price ?? i.price), was: i.qty,
      dep: Boolean(i.deposit), retail: s?.retail ?? i.retail_price ?? i.price,
    }
  }))
  const [q, setQ] = useState("")
  const [sites, setSites] = useState<Record<string, SitePrice>>({})
  // Новая строка без выбора — распродажа, если товар сейчас на сайте со скидкой
  const isDep = (l: Line) => canDep && (l.dep ?? sites[l.variant_id]?.discounted ?? false)
  const siteOf = (l: Line) => sites[l.variant_id]?.site ?? l.site
  const siteKey = canDep ? lines.map((l) => l.variant_id).filter((v) => !sites[v]).join(",") : ""
  useEffect(() => {
    if (!siteKey) return
    let alive = true
    fetch("/api/b2b/drop/site-prices", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ variant_ids: siteKey.split(",") }) })
      .then((r) => r.json()).then((d: { prices?: Record<string, SitePrice> }) => { if (alive && d.prices) setSites((cur) => ({ ...cur, ...d.prices })) }).catch(() => null)
    return () => { alive = false }
  }, [siteKey])
  // У новой строки цена продажи по умолчанию — от вида продажи (sale пустая — подставим при показе)
  const saleShown = (l: Line) => (l.sale !== "" ? l.sale : String(isDep(l) ? siteOf(l) : Math.max(l.retail, l.price)))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const found = useMemo(() => {
    const words = norm(q).split(/\s+/).filter(Boolean)
    if (!words.length) return []
    return catalog.filter((i) => words.every((w) => norm(`${i.brand?.name ?? ""} ${i.title} ${i.sizes.map((s) => s.sku ?? "").join(" ")}`).includes(w))).slice(0, 8)
  }, [q, catalog])

  const add = (i: B2bItem, s: B2bSize) => setLines((cur) => {
    const has = cur.find((l) => l.variant_id === s.variant_id)
    if (has) return cur.map((l) => (l === has ? { ...l, qty: Math.min(l.max, l.qty + 1) } : l))
    const price = s.drop ?? s.cash
    return [...cur, { variant_id: s.variant_id, title: i.title, brand: i.brand?.name ?? null, size: s.size, image: i.image, price, site: s.site ?? s.retail, max: s.stock, qty: 1, sale: "", was: 0, dep: null, retail: s.retail }]
  })
  const set = (id: string, patch: Partial<Line>) => setLines((cur) => cur.map((l) => (l.variant_id === id ? { ...l, ...patch } : l)))
  const remove = (id: string) => setLines((cur) => cur.filter((l) => l.variant_id !== id))

  const saleOf = (l: Line) => Number(saleShown(l)) || 0
  // Старая обычная строка — ваша цена прежняя; распродажа — нам не больше цены на сайте
  const ourOf = (l: Line) => (isDep(l) ? (withinSite(saleOf(l), siteOf(l)) ? saleOf(l) : siteOf(l)) : noCommission ? saleOf(l) : l.price)
  const sales = lines.reduce((s, l) => s + l.qty * saleOf(l), 0)
  const ours = lines.reduce((s, l) => s + l.qty * ourOf(l), 0)
  const deposit = lines.reduce((a, l) => a + (isDep(l) && withinSite(saleOf(l), siteOf(l)) ? l.qty * ourOf(l) : 0), 0) * depositK
  const bad = lines.find((l) => saleOf(l) <= 0 || (!isDep(l) && !noCommission && saleOf(l) < l.price))
  const pickDep = (l: Line, v: boolean) => { if (v !== isDep(l)) set(l.variant_id, { dep: v, sale: "" }) }

  const save = async () => {
    setError(null)
    if (!lines.length) { setError("В заказе должен остаться хотя бы один товар. Если заказ не нужен — отмените его в списке заказов"); return }
    if (bad) { setError(`${bad.title}: ${saleOf(bad) <= 0 ? "укажите цену продажи" : `цена продажи ниже вашей цены ${rub(bad.price)}`}`); return }
    setBusy(true)
    const r = await fetch(`/api/b2b/drop/orders/${data.order.id}/items`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ items: lines.map((l) => ({ variant_id: l.variant_id, qty: l.qty, sale: saleOf(l), ...(canDep ? { deposit: isDep(l) } : {}) })) }),
    }).catch(() => null)
    const d = await r?.json().catch(() => null)
    setBusy(false)
    if (!r?.ok) { setError(d?.error ?? "Не получилось сохранить — попробуйте ещё раз"); return }
    router.push(`/drop?q=${data.order.number}`)
    router.refresh()
  }

  if (!data.order.editable) {
    return (
      <div className="mx-auto max-w-[760px] px-4 py-10">
        <h1 className="text-[26px]">Заказ № {data.order.number}</h1>
        <p className="mt-3 text-[14px] text-muted">Этот заказ уже отправлен или передан в доставку — изменить его нельзя. Напишите менеджеру.</p>
        <Link href="/drop" className="pill mt-6 inline-flex">К заказам</Link>
      </div>
    )
  }

  return (
    <div className="mx-auto grid max-w-[1180px] gap-8 px-4 py-8 lg:grid-cols-[1fr_340px]">
      <div className="min-w-0">
        <Link href="/drop" className="text-[13px] text-muted hover:text-foreground">← К заказам</Link>
        <h1 className="mt-2 text-[26px]">Изменить заказ № {data.order.number}</h1>
        <p className="mt-1 text-[13px] text-muted">
          Пока заказ не отправлен, можно добавить или убрать товары, поменять количество и цену продажи.
          {" У товаров, которые уже были в заказе, ваша цена не меняется."}
          {canDep && " Распродажа в депозит: нам — не больше цены на сайте, депозит — только по таким строкам."}
        </p>

        <div className="mt-6 divide-y divide-line border-y border-line">
          {lines.map((l) => (
            <div key={l.variant_id} className={`flex flex-wrap items-center gap-3 py-2.5 ${canDep ? "" : "sm:flex-nowrap"}`}>
              <div className="h-14 w-10 shrink-0 overflow-hidden rounded bg-[#f2f2f2]">{l.image && <B2bImg src={l.image} sizes="40px" />}</div>
              <div className="min-w-0 flex-1 text-[13px]">
                <p className="font-mono text-[11px] uppercase text-muted">{l.brand}</p>
                <p className="line-clamp-1">{l.title}</p>
                <p className="font-mono text-[11px] text-muted">размер {l.size}{l.was ? ` · было ${l.was} шт.` : " · новый"}{l.max > l.qty ? "" : " · больше нет"}</p>
              </div>
              <div className={`flex w-full items-center justify-between gap-3 pl-[52px] ${canDep ? "" : "sm:w-auto sm:pl-0"}`}>
                <div className="flex items-center rounded-full border border-line font-mono text-[13px]">
                  <button type="button" onClick={() => (l.qty > 1 ? set(l.variant_id, { qty: l.qty - 1 }) : remove(l.variant_id))} className="h-8 w-8" aria-label="Меньше">−</button>
                  <span className="w-6 text-center">{l.qty}</span>
                  <button type="button" disabled={l.qty >= l.max} onClick={() => set(l.variant_id, { qty: l.qty + 1 })} className="h-8 w-8 disabled:opacity-30" aria-label="Больше">+</button>
                </div>
                <label className="flex w-36 flex-col items-end text-[11px] text-muted sm:w-32">
                  цена продажи
                  <input value={saleShown(l)} onChange={(e) => set(l.variant_id, { sale: e.target.value.replace(/[^\d]/g, "").slice(0, 7) })} inputMode="numeric"
                    className={`mt-0.5 h-8 w-full rounded-full border px-3 text-right font-mono text-[13px] text-foreground outline-none focus:border-foreground ${!isDep(l) && !noCommission && saleOf(l) < l.price ? "border-sale" : "border-line"}`} />
                  <span className="mt-0.5 whitespace-nowrap">
                    {isDep(l) ? <>на сайте {rub(siteOf(l))}</> : noCommission ? "без комиссии" : <>ваша цена {rub(l.price)}</>}
                    {saleOf(l) > ourOf(l) && <span className="text-foreground"> · +{rub(l.qty * (saleOf(l) - ourOf(l)))}</span>}
                  </span>
                </label>
                <button type="button" onClick={() => remove(l.variant_id)} className="text-[12px] text-muted underline-offset-4 hover:text-sale hover:underline">Убрать</button>
              </div>
              {canDep && (
                <div className="flex w-full gap-1.5 pl-[52px]">
                  {([[false, "Обычная продажа"], [true, "Распродажа в депозит"]] as const).map(([v, t]) => (
                    <button key={t} type="button" onClick={() => pickDep(l, v)} className={`inline-flex items-center rounded-full border px-[11px] py-[5px] text-[12px] ${isDep(l) === v ? "border-foreground bg-foreground text-background" : "border-line hover:border-foreground"}`}>{t}</button>
                  ))}
                </div>
              )}
            </div>
          ))}
          {!lines.length && <p className="py-4 text-[13px] text-muted">Товаров не осталось. Добавьте товар ниже или отмените заказ в списке заказов.</p>}
        </div>

        <h2 className="mt-8 text-[17px]">Добавить товар</h2>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Бренд, название или артикул" className={`${field} mt-3`} />
        {found.length > 0 && (
          <div className="mt-2 divide-y divide-line rounded-xl border border-line">
            {found.map((i) => (
              <div key={i.id} className="flex gap-3 px-3 py-2.5">
                <div className="h-14 w-10 shrink-0 overflow-hidden rounded bg-[#f2f2f2]">{i.image && <B2bImg src={i.image} sizes="40px" />}</div>
                <div className="min-w-0 flex-1">
                  <p className="text-[13px]"><span className="font-mono text-[11px] uppercase text-muted">{i.brand?.name} </span>{i.title}</p>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {i.sizes.map((s) => {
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
      </div>

      <aside className="h-fit rounded-2xl border border-line p-5 lg:sticky lg:top-24">
        <div className="flex justify-between text-[14px]"><span className="text-muted">Цена продажи, {lines.reduce((n, l) => n + l.qty, 0)} шт</span><span className="font-mono">{rub(sales)}</span></div>
        <div className="mt-2 flex justify-between border-t border-line pt-2 text-[15px]"><span>{lines.some(isDep) ? "Нам" : "Ваша цена"}</span><span className="font-mono">{rub(ours)}</span></div>
        <div className="mt-1 flex justify-between text-[14px] text-muted"><span>Ваш заработок</span><span className="font-mono">{rub(Math.max(0, sales - ours))}</span></div>
        {deposit > 0 && <div className="mt-1 flex justify-between text-[14px] text-muted"><span>На депозит после отправки</span><span className="font-mono">+{rub(deposit)}</span></div>}
        {data.order.shipping === "cdek" && <p className="mt-3 text-[12px] text-muted">Доставку СДЭК пересчитаем по новому составу.</p>}
        <p className="mt-3 text-[12px] text-muted">Менеджер получит сообщение об изменении. Если уже оплатили — приложите новый чек, если сумма выросла.</p>
        {error && <p className="mt-3 text-[13px] text-sale">{error}</p>}
        <button type="button" disabled={busy} onClick={save} className="mt-4 h-12 w-full rounded-full bg-foreground text-[14px] text-background disabled:opacity-50">{busy ? "Сохраняем…" : "Сохранить изменения"}</button>
        <Link href="/drop" className="mt-2 block text-center text-[13px] text-muted hover:text-foreground">Отмена</Link>
      </aside>
    </div>
  )
}
