"use client"

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react"

import type { B2bLine, Pay } from "@/lib/b2b-types"

/** Оптовая корзина: хранится в браузере, при отправке заявки сервер пересчитывает цены и проверяет остатки */
type Ctx = {
  lines: B2bLine[]
  set: (line: Omit<B2bLine, "qty">, qty: number) => void
  add: (line: Omit<B2bLine, "qty">, qty?: number) => void
  qty: (variantId: string) => number
  clear: () => void
  units: number
  ready: boolean
  /** Способ оплаты: от него зависят показанные цены (каталог, товар, корзина) */
  pay: Pay
  setPay: (p: Pay) => void
}
const CartCtx = createContext<Ctx | null>(null)
const KEY = "lf_b2b_cart"
const PAY_KEY = "lf_b2b_pay"

export function B2bCartProvider({ children }: { children: React.ReactNode }) {
  const [lines, setLines] = useState<B2bLine[]>([])
  const [ready, setReady] = useState(false)
  const [pay, setPayState] = useState<Pay>("cash")
  const setPay = useCallback((p: Pay) => {
    setPayState(p)
    try { localStorage.setItem(PAY_KEY, p) } catch { /* приватный режим */ }
  }, [])
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- выбор хранится только в браузере
    try { if (localStorage.getItem(PAY_KEY) === "transfer") setPayState("transfer") } catch { /* по умолчанию физлицо */ }
    try {
      const raw = JSON.parse(localStorage.getItem(KEY) ?? "[]") as B2bLine[]
      // eslint-disable-next-line react-hooks/set-state-in-effect -- корзина хранится только в браузере
      if (Array.isArray(raw)) setLines(raw.filter((l) => l?.variant_id && l.qty > 0))
    } catch { /* пустая корзина */ }
    setReady(true)
  }, [])
  useEffect(() => {
    if (!ready) return
    try { localStorage.setItem(KEY, JSON.stringify(lines)) } catch { /* приватный режим */ }
  }, [lines, ready])

  const set = useCallback((line: Omit<B2bLine, "qty">, qty: number) => {
    const q = Math.max(0, Math.min(999, Math.floor(qty) || 0))
    setLines((cur) => {
      const rest = cur.filter((l) => l.variant_id !== line.variant_id)
      if (!q) return rest
      const at = cur.findIndex((l) => l.variant_id === line.variant_id)
      const next = { ...line, qty: q }
      if (at < 0) return [...cur, next]
      const copy = [...cur]
      copy[at] = next
      return copy
    })
  }, [])
  const qty = useCallback((id: string) => lines.find((l) => l.variant_id === id)?.qty ?? 0, [lines])
  const add = useCallback((line: Omit<B2bLine, "qty">, n = 1) => set(line, qty(line.variant_id) + n), [set, qty])
  const clear = useCallback(() => setLines([]), [])
  const units = lines.reduce((a, l) => a + l.qty, 0)
  const value = useMemo(() => ({ lines, set, add, qty, clear, units, ready, pay, setPay }), [lines, set, add, qty, clear, units, ready, pay, setPay])
  return <CartCtx.Provider value={value}>{children}</CartCtx.Provider>
}

export function useB2bCart() {
  const c = useContext(CartCtx)
  if (!c) throw new Error("B2bCartProvider")
  return c
}

/** Переключатель «физлицо / юрлицо, перевод» */
export function PayToggle({ transferPct }: { transferPct: number }) {
  const { pay, setPay } = useB2bCart()
  return (
    <div className="flex items-center gap-2 text-[12px]">
      <span className="text-muted">Цены для:</span>
      <div className="flex rounded-full border border-line p-0.5">
        <button type="button" onClick={() => setPay("cash")} className={`rounded-full px-3 py-1 ${pay === "cash" ? "bg-foreground text-background" : ""}`}>физлица</button>
        <button type="button" onClick={() => setPay("transfer")} className={`rounded-full px-3 py-1 ${pay === "transfer" ? "bg-foreground text-background" : ""}`}>юрлица, перевод +{transferPct}%</button>
      </div>
    </div>
  )
}
