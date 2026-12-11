"use client"

import Link from "next/link"
import { useEffect, useRef, useState } from "react"

import { oldPrice, rub, type B2bConfig, type B2bProduct } from "@/lib/b2b-types"
import { PayToggle, useB2bCart } from "./cart"
import { lineOf, margin } from "./catalog"
import { B2bImg } from "./b2b-img"

/** Товар для партнёра: все фото (можно открыть оригинал), описание, таблица размеров с остатком и ценами, количество */
export function B2bProductView({ product: p, config }: { product: B2bProduct; config: B2bConfig }) {
  const cart = useB2bCart()
  const [photo, setPhoto] = useState(0)
  const [draft, setDraft] = useState<Record<string, number>>(() => Object.fromEntries(p.sizes.map((s) => [s.variant_id, cart.qty(s.variant_id)])))
  // Корзина читается из браузера после загрузки — подставляем количество, когда она готова
  const synced = useRef(false)
  useEffect(() => {
    if (!cart.ready || synced.current) return
    synced.current = true
    setDraft(Object.fromEntries(p.sizes.map((s) => [s.variant_id, cart.qty(s.variant_id)])))
  }, [cart, p.sizes])
  const changed = p.sizes.some((s) => (draft[s.variant_id] ?? 0) !== cart.qty(s.variant_id))
  const apply = () => { for (const s of p.sizes) cart.set(lineOf(p, s), draft[s.variant_id] ?? 0) }
  const specs = (p.specs ?? "").split(/\n+/).map((l) => l.trim()).filter(Boolean)
  const units = Object.values(draft).reduce((a, n) => a + n, 0)
  const sum = p.sizes.reduce((a, s) => a + (draft[s.variant_id] ?? 0) * (cart.pay === "cash" ? s.cash : s.transfer), 0)
  // Партнёр с дропшиппингом видит ещё и цену дропа
  const drop = p.sizes.some((s) => s.drop !== undefined)

  return (
    <div className="mx-auto max-w-[1400px] px-4 pb-24 pt-5 md:px-6">
      <Link href="/" className="text-[13px] text-muted hover:text-foreground">← Каталог</Link>
      {/* min-w-0: на телефоне фото и таблица размеров не растягивают страницу шире экрана */}
      <div className="mt-4 grid grid-cols-[minmax(0,1fr)] gap-8 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <div className="min-w-0">
          <div className="relative aspect-[3/4] overflow-hidden rounded-2xl bg-[#f2f2f2]">
            {p.images[photo] && <B2bImg src={p.images[photo]} alt={p.title} sizes="(min-width: 1024px) 50vw, 100vw" priority />}
            {p.images[photo] && <a href={p.images[photo]} target="_blank" rel="noreferrer" className="pill pill-sm absolute bottom-3 right-3 bg-white">Открыть оригинал</a>}
          </div>
          {p.images.length > 1 && (
            <div className="mt-3 grid grid-cols-6 gap-2 md:grid-cols-8">
              {p.images.map((src, i) => (
                <button key={src} type="button" onClick={() => setPhoto(i)} className={`aspect-[3/4] overflow-hidden rounded-lg bg-[#f2f2f2] ring-offset-2 ${i === photo ? "ring-1 ring-foreground" : ""}`}>
                  <B2bImg src={src} sizes="80px" />
                </button>
              ))}
            </div>
          )}
        </div>
        <div>
          <p className="font-mono text-[12px] uppercase tracking-wide text-muted">{p.brand?.name}</p>
          <h1 className="mt-1 text-[24px] leading-tight tracking-tight">{p.title}</h1>
          <div className="mt-2 flex flex-wrap gap-2 font-mono text-[11px]">
            {p.category && <span className="rounded-full border border-line px-2 py-0.5">{p.category.name}</span>}
            {p.color_name && <span className="rounded-full border border-line px-2 py-0.5">{p.color_name}</span>}
            {p.preorder && <span className="rounded-full bg-foreground px-2 py-0.5 text-background">предзаказ{p.preorder_date ? ` · поступление ${new Date(p.preorder_date).toLocaleDateString("ru-RU")}` : ""}</span>}
            {p.outlet && <span className="rounded-full bg-sale px-2 py-0.5 text-white">outlet</span>}
          </div>

          <div className="mt-5 overflow-x-auto rounded-xl border border-line">
            <table className="w-full text-[13px]">
              <thead className="bg-black/[0.03] text-left text-[11px] text-muted">
                <tr>
                  <th className="px-3 py-2 font-normal">Размер</th>
                  <th className="px-3 py-2 text-right font-normal">Остаток</th>
                  <th className="px-3 py-2 text-right font-normal">Розница</th>
                  <th className="px-3 py-2 text-right font-normal">{cart.pay === "cash" ? "Опт, физлицо" : "Опт, юрлицо"}</th>
                  {drop && <th className="px-3 py-2 text-right font-normal">Дроп</th>}
                  <th className="px-3 py-2 text-right font-normal">Кол-во</th>
                </tr>
              </thead>
              <tbody className="font-mono">
                {p.sizes.map((s) => {
                  // Цена требует уточнения — заказать нельзя
                  const max = s.ask ? 0 : s.stock
                  const v = draft[s.variant_id] ?? 0
                  return (
                    <tr key={s.variant_id} className="border-t border-line">
                      <td className="px-3 py-2">{s.size}{s.preorder && !p.preorder && <span className="ml-1.5 font-sans text-[11px] text-muted">предзаказ</span>}</td>
                      <td className={`px-3 py-2 text-right ${s.stock ? "" : "text-muted"}`}>{s.stock || "—"}</td>
                      <td className="px-3 py-2 text-right text-muted"><s>{rub(oldPrice(s))}</s></td>
                      <td className="px-3 py-2 text-right font-medium">{s.ask ? <span className="font-sans text-[12px] font-normal text-muted">требует уточнения</span> : rub(cart.pay === "cash" ? s.cash : s.transfer)}</td>
                      {drop && <td className="px-3 py-2 text-right">{s.drop === undefined ? "—" : s.drop_ask ? <span className="font-sans text-[12px] text-muted">требует уточнения</span> : rub(s.drop)}</td>}
                      <td className="px-3 py-1.5 text-right">
                        <div className="ml-auto flex w-[104px] items-center rounded-full border border-line">
                          <button type="button" disabled={!v} onClick={() => setDraft({ ...draft, [s.variant_id]: v - 1 })} className="h-8 w-8 disabled:opacity-30" aria-label="Меньше">−</button>
                          <input value={v} inputMode="numeric" aria-label={`Количество, ${s.size}`}
                            onChange={(e) => setDraft({ ...draft, [s.variant_id]: Math.min(max, Math.max(0, Number(e.target.value.replace(/\D/g, "")) || 0)) })}
                            className="h-8 w-10 bg-transparent text-center outline-none" />
                          <button type="button" disabled={v >= max} onClick={() => setDraft({ ...draft, [s.variant_id]: v + 1 })} className="h-8 w-8 disabled:opacity-30" aria-label="Больше">+</button>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <PayToggle transferPct={config.transfer_pct} />
            {p.ask ? <span className="text-[12px] text-muted">Цену уточнит менеджер — напишите нам</span> : <span className="text-[12px] text-muted">Маржа до нашей розницы: +{margin(p.retail, cart.pay === "cash" ? p.cash : p.transfer)}%</span>}
          </div>
          <div className="mt-4 flex items-center gap-3">
            <button type="button" disabled={!changed} onClick={apply} className="h-12 flex-1 rounded-full bg-foreground text-[14px] text-background disabled:opacity-40">
              {changed ? (units ? `В корзину: ${units} шт. · ${rub(sum)}` : "Убрать из корзины") : units ? "В корзине" : "Выберите количество"}
            </button>
            {cart.units > 0 && <Link href="/cart" className="pill">Корзина · {cart.units}</Link>}
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {drop && <Link href={`/drop/new?product=${encodeURIComponent(p.handle)}`} className="pill pill-sm">Дроп-заказ с этим товаром</Link>}
            {p.images.length > 0 && <a href={`/photos/${encodeURIComponent(p.handle)}`} className="pill pill-sm">Скачать фото · {p.images.length}</a>}
          </div>

          {p.description && <div className="mt-8 whitespace-pre-line text-[14px] leading-relaxed">{p.description}</div>}
          {specs.length > 0 && (
            <dl className="mt-6 divide-y divide-line border-y border-line text-[13px]">
              {specs.map((l, i) => {
                const m = l.match(/^([^:]{1,40}):\s*(.+)$/)
                return m ? (
                  <div key={i} className="flex gap-4 py-2"><dt className="w-40 shrink-0 text-muted">{m[1]}</dt><dd>{m[2]}</dd></div>
                ) : <div key={i} className="py-2">{l}</div>
              })}
            </dl>
          )}
        </div>
      </div>
    </div>
  )
}
