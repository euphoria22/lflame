"use client"

import { useMemo, useState } from "react"

import { rub, type B2bPriceList, type B2bPriceProduct, type B2bPriceSize } from "@/lib/b2b-types"
import { B2bImg } from "./b2b-img"

/** Цена товара в строке: одна на все размеры или «от …»; нет цены — «уточняйте» */
function price(sizes: B2bPriceSize[], key: "cash" | "transfer" | "drop") {
  const vals = sizes.map((s) => s[key]).filter((v): v is number => v !== null)
  if (!vals.length) return <span className="text-muted">уточняйте</span>
  const min = Math.min(...vals), max = Math.max(...vals)
  return <>{min === max ? "" : <span className="text-muted">от </span>}{rub(min)}</>
}

const anchor = (s: string) => `b-${s.toLowerCase().replace(/[^a-zа-я0-9]+/gi, "-")}`

/**
 * Прайс партнёра: бренды → категории → товары. Фото, размеры с остатками, опт (физлицо и юрлицо), дроп,
 * розница зачёркнутой. Описание — во всплывающем окне по нажатию на название. На телефоне — карточки вместо таблицы.
 */
export function B2bPriceListView({ list, xlsx }: { list: B2bPriceList; xlsx: string }) {
  const [q, setQ] = useState("")
  const [open, setOpen] = useState<B2bPriceProduct | null>(null)
  const date = new Date(list.date).toLocaleString("ru-RU", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" })
  const brands = useMemo(() => {
    const w = q.trim().toLowerCase().split(/\s+/).filter(Boolean)
    if (!w.length) return list.brands
    const hit = (p: B2bPriceProduct, b: string) => w.every((x) => `${b} ${p.title} ${p.sku ?? ""} ${p.color ?? ""}`.toLowerCase().includes(x))
    return list.brands
      .map((b) => ({ ...b, categories: b.categories.map((c) => ({ ...c, products: c.products.filter((p) => hit(p, b.name)) })).filter((c) => c.products.length) }))
      .filter((b) => b.categories.length)
  }, [list.brands, q])
  const count = list.brands.reduce((a, b) => a + b.categories.reduce((x, c) => x + c.products.length, 0), 0)
  const th = "px-3 py-2 text-left text-[11px] font-normal text-muted"

  return (
    <div className="mx-auto max-w-[1400px] px-4 pb-24 pt-6 md:px-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[26px] tracking-tight md:text-[30px]">Прайс для {list.company}</h1>
          <p className="mt-1 text-[13px] text-muted">На {date} · {count} моделей в наличии · цены и остатки — на эту дату</p>
        </div>
        <a href={xlsx} className="pill">Скачать Excel</a>
      </div>
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Поиск: бренд, модель, артикул" className="mt-5 h-11 w-full rounded-full border border-line px-5 text-[14px] outline-none focus:border-foreground md:max-w-md" />
      <nav className="chips-rail -mx-4 mt-4 flex gap-1.5 overflow-x-auto px-4 pb-1 md:mx-0 md:flex-wrap md:px-0">
        {brands.map((b) => <a key={b.name} href={`#${anchor(b.name)}`} className="shrink-0 whitespace-nowrap rounded-full border border-line px-3 py-1.5 text-[12px] hover:border-foreground">{b.name}</a>)}
      </nav>

      {!brands.length && <p className="py-16 text-center text-[14px] text-muted">{q ? "Ничего не нашлось" : "Сейчас нет товаров в наличии"}</p>}
      {brands.map((b) => (
        <section key={b.name} id={anchor(b.name)} className="scroll-mt-28 pt-10">
          <h2 className="text-[22px] tracking-tight">{b.name}</h2>
          {b.categories.map((c) => (
            <div key={c.name} className="mt-4">
              <h3 className="eyebrow text-muted">{c.name}</h3>
              {/* Компьютер — таблица */}
              <table className="mt-2 hidden w-full table-fixed border-collapse text-[13px] md:table">
                {/* Одинаковая сетка во всех таблицах — колонки брендов и категорий стоят ровно друг под другом */}
                <colgroup>
                  <col className="w-[78px]" /><col /><col className="w-[22%]" /><col className="w-[11%]" /><col className="w-[12%]" />
                  {list.dropship && <col className="w-[10%]" />}<col className="w-[10%]" />
                </colgroup>
                <thead className="border-b border-line">
                  <tr>
                    <th className={th}>Фото</th><th className={th}>Модель</th><th className={th}>Размеры — остаток</th>
                    <th className={`${th} text-right`}>Опт, физлицо</th><th className={`${th} text-right`}>Опт, юрлицо +{list.transfer_pct}%</th>
                    {list.dropship && <th className={`${th} text-right`}>Дроп</th>}
                    <th className={`${th} text-right`}>Розница</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {c.products.map((p) => (
                    <tr key={p.id} className="align-middle">
                      <td className="px-3 py-2"><div className="h-[72px] w-[54px] overflow-hidden rounded bg-[#f2f2f2]">{p.image && <B2bImg src={p.image} sizes="54px" />}</div></td>
                      <td className="px-3 py-2">
                        <button type="button" onClick={() => setOpen(p)} className="text-left hover:underline hover:underline-offset-4">{p.title}</button>
                        <p className="mt-0.5 font-mono text-[11px] text-muted">{[p.sku, p.color, p.preorder ? `предзаказ${p.preorder_date ? ` до ${p.preorder_date}` : ""}` : null].filter(Boolean).join(" · ")}</p>
                      </td>
                      <td className="px-3 py-2"><Sizes p={p} /></td>
                      <td className="px-3 py-2 text-right font-mono">{price(p.sizes, "cash")}</td>
                      <td className="px-3 py-2 text-right font-mono">{price(p.sizes, "transfer")}</td>
                      {list.dropship && <td className="px-3 py-2 text-right font-mono">{price(p.sizes, "drop")}</td>}
                      <td className="px-3 py-2 text-right font-mono text-muted"><s>{rub(Math.max(...p.sizes.map((s) => s.retail)))}</s></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {/* Телефон — карточки */}
              <div className="mt-2 divide-y divide-line border-y border-line md:hidden">
                {c.products.map((p) => (
                  <div key={p.id} className="flex gap-3 py-3">
                    <div className="h-[88px] w-[66px] shrink-0 overflow-hidden rounded bg-[#f2f2f2]">{p.image && <B2bImg src={p.image} sizes="66px" />}</div>
                    <div className="min-w-0 flex-1 text-[13px]">
                      <button type="button" onClick={() => setOpen(p)} className="text-left underline-offset-4 hover:underline">{p.title}</button>
                      <p className="font-mono text-[11px] text-muted">{[p.sku, p.color, p.preorder ? "предзаказ" : null].filter(Boolean).join(" · ")}</p>
                      <div className="mt-1.5"><Sizes p={p} /></div>
                      <p className="mt-1.5 font-mono text-[12px]">
                        опт {price(p.sizes, "cash")} <span className="text-muted">· юрлицо {price(p.sizes, "transfer")}</span>
                        {list.dropship && <> · дроп {price(p.sizes, "drop")}</>} · <s className="text-muted">{rub(Math.max(...p.sizes.map((s) => s.retail)))}</s>
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </section>
      ))}

      {open && (
        <div role="dialog" aria-modal className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 md:items-center md:p-6" onClick={() => setOpen(null)}>
          <div className="max-h-[85vh] w-full max-w-xl overflow-y-auto rounded-t-2xl bg-background p-5 md:rounded-2xl md:p-6" onClick={(e) => e.stopPropagation()}>
            <div className="flex gap-4">
              <div className="h-[120px] w-[90px] shrink-0 overflow-hidden rounded bg-[#f2f2f2]">{open.image && <B2bImg src={open.image} sizes="90px" />}</div>
              <div className="min-w-0">
                <p className="text-[16px] leading-snug">{open.title}</p>
                <p className="mt-1 font-mono text-[11px] text-muted">{[open.sku, open.color].filter(Boolean).join(" · ")}</p>
                <div className="mt-2"><Sizes p={open} /></div>
              </div>
            </div>
            <p className="mt-4 whitespace-pre-line text-[14px] leading-relaxed">{open.description || "Описания пока нет."}</p>
            <div className="mt-5 flex gap-2">
              <a href={`/product/${open.handle}`} className="pill pill-sm">Открыть в каталоге</a>
              <button type="button" onClick={() => setOpen(null)} className="pill pill-sm">Закрыть</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function Sizes({ p }: { p: B2bPriceProduct }) {
  return (
    <div className="flex flex-wrap gap-1">
      {p.sizes.map((s) => (
        <span key={s.size} className="rounded-md border border-line px-1.5 py-0.5 font-mono text-[11px]">
          {s.size} <span className="text-muted">· {(p.preorder || s.preorder) && s.stock < 1 ? "предз." : `${s.stock} шт${s.preorder && !p.preorder ? " · предз." : ""}`}</span>
        </span>
      ))}
    </div>
  )
}
