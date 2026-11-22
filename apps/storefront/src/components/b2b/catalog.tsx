"use client"

import Link from "next/link"
import { useMemo, useState } from "react"

import { rub, type B2bConfig, type B2bItem, type B2bSize } from "@/lib/b2b-types"
import { useB2bCart } from "./cart"

type Sort = "new" | "brand" | "cheap" | "expensive" | "stock" | "margin"
const SORTS: [Sort, string][] = [["new", "Сначала новые"], ["brand", "По бренду"], ["cheap", "Опт дешевле"], ["expensive", "Опт дороже"], ["stock", "Больше остаток"], ["margin", "Больше маржа"]]
const PAGE = 60

/** Маржа до розницы: сколько процентов партнёр заработает, продав по нашей рознице */
export const margin = (retail: number, opt: number) => (opt > 0 && retail > opt ? Math.round(((retail - opt) / opt) * 100) : 0)

export function lineOf(item: B2bItem, s: B2bSize) {
  return { variant_id: s.variant_id, handle: item.handle, title: item.title, brand: item.brand?.name ?? null, size: s.size, image: item.image, stock: s.stock, preorder: item.preorder, cash: s.cash, transfer: s.transfer, retail: s.retail }
}

/** Размеры: остаток по каждому, нажатие — +1 в корзину */
export function SizeChips({ item, compact = false }: { item: B2bItem; compact?: boolean }) {
  const cart = useB2bCart()
  return (
    <div className={`flex flex-wrap ${compact ? "gap-1" : "gap-1.5"}`}>
      {item.sizes.map((s) => {
        const inCart = cart.qty(s.variant_id)
        const can = item.preorder || s.stock > inCart
        return (
          <button key={s.variant_id} type="button" disabled={!can} onClick={() => cart.add(lineOf(item, s))}
            title={can ? "Добавить 1 шт." : inCart ? "В корзине весь остаток" : "Нет в наличии"}
            className={`relative rounded-lg border px-2 py-1 text-left font-mono text-[11px] leading-tight transition-colors disabled:cursor-not-allowed ${inCart ? "border-foreground bg-foreground text-background" : "border-line hover:border-foreground disabled:opacity-35"}`}>
            <span className="block">{s.size}</span>
            <span className={`block text-[10px] ${inCart ? "text-background/70" : "text-muted"}`}>{item.preorder && !s.stock ? "пред." : `${s.stock} шт`}</span>
            {inCart > 0 && <span className="absolute -right-1.5 -top-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-sale px-1 text-[10px] text-white">{inCart}</span>}
          </button>
        )
      })}
    </div>
  )
}

function Prices({ item, pay }: { item: B2bItem; pay: "cash" | "transfer" }) {
  const opt = pay === "cash" ? item.cash : item.transfer
  const m = margin(item.retail, opt)
  return (
    <div className="space-y-0.5">
      <div className="flex flex-wrap items-baseline gap-x-2">
        <span className="font-mono text-[15px] font-medium">{rub(opt)}</span>
        {item.retail > opt && <s className="font-mono text-[12px] text-muted">{rub(item.retail)}</s>}
        {m > 0 && <span className="font-mono text-[10px] text-emerald-700">маржа +{m}%</span>}
      </div>
      <div className="font-mono text-[11px] text-muted">{pay === "cash" ? `переводом ${rub(item.transfer)}` : `наличными ${rub(item.cash)}`}</div>
    </div>
  )
}

export function B2bCatalog({ items, config }: { items: B2bItem[]; config: B2bConfig }) {
  const [q, setQ] = useState("")
  const [brand, setBrand] = useState("")
  const [category, setCategory] = useState("")
  const [gender, setGender] = useState<"" | "men" | "women">("")
  const [stockOnly, setStockOnly] = useState(true)
  const [preorderOnly, setPreorderOnly] = useState(false)
  const [outletOnly, setOutletOnly] = useState(false)
  const [sort, setSort] = useState<Sort>("new")
  const [view, setView] = useState<"grid" | "list">("grid")
  const [pay, setPay] = useState<"cash" | "transfer">("cash")
  const [limit, setLimit] = useState(PAGE)

  const brands = useMemo(() => [...new Map(items.filter((i) => i.brand).map((i) => [i.brand!.handle, i.brand!.name])).entries()].sort((a, b) => a[1].localeCompare(b[1])), [items])
  const categories = useMemo(() => [...new Map(items.filter((i) => i.category).map((i) => [i.category!.handle, i.category!.name])).entries()].sort((a, b) => a[1].localeCompare(b[1])), [items])

  const list = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean)
    const price = (i: B2bItem) => (pay === "cash" ? i.cash : i.transfer)
    const out = items.filter((i) => {
      if (brand && i.brand?.handle !== brand) return false
      if (category && i.category?.handle !== category) return false
      if (gender && i.gender !== gender && i.gender !== "unisex") return false
      if (stockOnly && !i.stock && !i.preorder) return false
      if (preorderOnly && !i.preorder) return false
      if (outletOnly && !i.outlet) return false
      if (words.length) {
        const hay = `${i.title} ${i.brand?.name ?? ""} ${i.color_name ?? ""} ${i.sizes.map((s) => s.sku ?? "").join(" ")}`.toLowerCase()
        if (!words.every((w) => hay.includes(w))) return false
      }
      return true
    })
    const by: Record<Sort, (a: B2bItem, b: B2bItem) => number> = {
      new: (a, b) => b.created_at.localeCompare(a.created_at),
      brand: (a, b) => (a.brand?.name ?? "").localeCompare(b.brand?.name ?? "") || a.title.localeCompare(b.title),
      cheap: (a, b) => price(a) - price(b),
      expensive: (a, b) => price(b) - price(a),
      stock: (a, b) => b.stock - a.stock,
      margin: (a, b) => margin(b.retail, price(b)) - margin(a.retail, price(a)),
    }
    return out.sort(by[sort])
  }, [items, q, brand, category, gender, stockOnly, preorderOnly, outletOnly, sort, pay])

  const units = list.reduce((a, i) => a + i.stock, 0)
  const sel = "h-9 rounded-full border border-line bg-background px-3 text-[13px] outline-none focus:border-foreground"
  const toggle = (on: boolean, set: (v: boolean) => void, label: string) => (
    <button type="button" onClick={() => { set(!on); setLimit(PAGE) }} className={`h-9 rounded-full border px-3 text-[13px] ${on ? "border-foreground bg-foreground text-background" : "border-line hover:border-foreground"}`}>{label}</button>
  )

  return (
    <div className="mx-auto max-w-[1600px] px-4 pb-24 pt-5 md:px-6">
      <div className="flex flex-wrap items-center gap-2">
        <input value={q} onChange={(e) => { setQ(e.target.value); setLimit(PAGE) }} placeholder="Поиск: модель, бренд, артикул" className={`${sel} w-full md:w-72`} />
        <select value={brand} onChange={(e) => { setBrand(e.target.value); setLimit(PAGE) }} className={sel} aria-label="Бренд">
          <option value="">Все бренды</option>
          {brands.map(([h, n]) => <option key={h} value={h}>{n}</option>)}
        </select>
        <select value={category} onChange={(e) => { setCategory(e.target.value); setLimit(PAGE) }} className={sel} aria-label="Категория">
          <option value="">Все категории</option>
          {categories.map(([h, n]) => <option key={h} value={h}>{n}</option>)}
        </select>
        <select value={gender} onChange={(e) => { setGender(e.target.value as typeof gender); setLimit(PAGE) }} className={sel} aria-label="Пол">
          <option value="">Мужское и женское</option>
          <option value="men">Мужское</option>
          <option value="women">Женское</option>
        </select>
        {toggle(stockOnly, setStockOnly, "В наличии")}
        {toggle(preorderOnly, setPreorderOnly, "Предзаказ")}
        {toggle(outletOnly, setOutletOnly, "Outlet")}
        <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} className={sel} aria-label="Сортировка">
          {SORTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-b border-line pb-3">
        <p className="text-[13px] text-muted">{list.length.toLocaleString("ru-RU")} моделей · {units.toLocaleString("ru-RU")} шт. в наличии</p>
        <div className="flex items-center gap-2 text-[12px]">
          <span className="text-muted">Цены при оплате:</span>
          <div className="flex rounded-full border border-line p-0.5">
            <button type="button" onClick={() => setPay("cash")} className={`rounded-full px-3 py-1 ${pay === "cash" ? "bg-foreground text-background" : ""}`}>наличными</button>
            <button type="button" onClick={() => setPay("transfer")} className={`rounded-full px-3 py-1 ${pay === "transfer" ? "bg-foreground text-background" : ""}`}>переводом +{config.transfer_pct}%</button>
          </div>
          <div className="ml-2 flex rounded-full border border-line p-0.5">
            <button type="button" onClick={() => setView("grid")} className={`rounded-full px-3 py-1 ${view === "grid" ? "bg-foreground text-background" : ""}`}>Плитка</button>
            <button type="button" onClick={() => setView("list")} className={`rounded-full px-3 py-1 ${view === "list" ? "bg-foreground text-background" : ""}`}>Список</button>
          </div>
        </div>
      </div>

      {!list.length && <p className="py-20 text-center text-[14px] text-muted">Ничего не нашлось. Попробуйте убрать фильтры.</p>}

      {view === "grid" ? (
        <div className="mt-4 grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 lg:grid-cols-5 2xl:grid-cols-6">
          {list.slice(0, limit).map((i) => (
            <div key={i.id} className="flex flex-col">
              <Link href={`/product/${i.handle}`} className="relative block aspect-[3/4] overflow-hidden rounded-xl bg-[#f2f2f2]">
                {i.image && <img src={i.image} alt="" loading="lazy" className="h-full w-full object-contain mix-blend-multiply" />}
                <div className="absolute left-2 top-2 flex flex-col gap-1">
                  {i.preorder && <span className="rounded-full bg-foreground px-2 py-0.5 font-mono text-[10px] text-background">предзаказ{i.preorder_date ? ` · ${new Date(i.preorder_date).toLocaleDateString("ru-RU", { day: "numeric", month: "short" })}` : ""}</span>}
                  {i.outlet && <span className="rounded-full bg-sale px-2 py-0.5 font-mono text-[10px] text-white">outlet</span>}
                </div>
                {i.images_count > 1 && <span className="absolute bottom-2 right-2 rounded-full bg-white/90 px-2 py-0.5 font-mono text-[10px]">{i.images_count} фото</span>}
              </Link>
              <p className="mt-2 font-mono text-[11px] uppercase tracking-wide text-muted">{i.brand?.name}</p>
              <Link href={`/product/${i.handle}`} className="line-clamp-2 text-[13px] leading-snug hover:underline">{i.title}</Link>
              <div className="mt-1.5"><Prices item={i} pay={pay} /></div>
              <div className="mt-2"><SizeChips item={i} /></div>
            </div>
          ))}
        </div>
      ) : (
        <div className="mt-2 divide-y divide-line">
          {list.slice(0, limit).map((i) => (
            <div key={i.id} className="flex items-start gap-3 py-3">
              <Link href={`/product/${i.handle}`} className="block h-20 w-16 shrink-0 overflow-hidden rounded-lg bg-[#f2f2f2]">
                {i.image && <img src={i.image} alt="" loading="lazy" className="h-full w-full object-contain mix-blend-multiply" />}
              </Link>
              <div className="min-w-0 flex-1 md:flex md:items-start md:gap-6">
                <div className="min-w-0 md:w-80">
                  <p className="font-mono text-[11px] uppercase text-muted">{i.brand?.name}{i.preorder ? " · предзаказ" : ""}{i.outlet ? " · outlet" : ""}</p>
                  <Link href={`/product/${i.handle}`} className="text-[13px] leading-snug hover:underline">{i.title}</Link>
                  <div className="mt-1"><Prices item={i} pay={pay} /></div>
                </div>
                <div className="mt-2 md:mt-0"><SizeChips item={i} compact /></div>
              </div>
            </div>
          ))}
        </div>
      )}
      {list.length > limit && (
        <div className="mt-10 text-center">
          <button type="button" onClick={() => setLimit((l) => l + PAGE)} className="pill">Показать ещё · {list.length - limit}</button>
        </div>
      )}
    </div>
  )
}
