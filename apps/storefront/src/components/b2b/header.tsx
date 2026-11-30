"use client"

import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import { useEffect, useState } from "react"

import { useB2bCart } from "./cart"

/** Шапка оптового кабинета: каталог, заявки, дроп (если подключён), корзина, компания, выход */
export function B2bHeader({ company, drop = false }: { company: string | null; drop?: boolean }) {
  const path = usePathname()
  const router = useRouter()
  const { units, ready: loaded } = useB2bCart()
  // Шапка приходит с сервера позже корзины: число показываем только после первой отрисовки в браузере
  const [mounted, setMounted] = useState(false)
  // eslint-disable-next-line react-hooks/set-state-in-effect -- только отметка «отрисовано в браузере»
  useEffect(() => setMounted(true), [])
  const ready = mounted && loaded
  const logout = async () => {
    await fetch("/api/account/logout", { method: "POST" }).catch(() => null)
    router.replace("/")
    router.refresh()
  }
  // Адрес в браузере — b2b.<домен>/x (внутри сайта это страница /b2b/x); на всякий случай понимаем оба вида
  const pub = path.replace(/^\/b2b(?=\/|$)/, "") || "/"
  const active = (p: string) => (p === "/" ? pub === "/" || pub.startsWith("/product") : pub.startsWith(p))
  const tab = (href: string, label: React.ReactNode) => (
    <Link href={href} className={`rounded-full px-3 py-1.5 text-[13px] ${active(href) ? "bg-foreground text-background" : "hover:bg-black/5"}`}>{label}</Link>
  )
  return (
    <header className="sticky top-0 z-40 border-b border-line bg-background/95 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-[1600px] items-center gap-3 px-4 md:gap-6 md:px-6">
        <Link href="/" className="flex items-baseline gap-2">
          <span className="text-[20px] font-medium tracking-tight">la:flamme</span>
          <span className="eyebrow text-muted">b2b</span>
        </Link>
        {company && (
          <nav className="flex items-center gap-1">
            {tab("/", "Каталог")}
            {tab("/orders", "Заявки")}
            {drop && tab("/drop", "Дроп")}
            {drop && tab("/money", "Расчёты")}
            {tab("/team", "Команда")}
            {tab("/cart", <>Корзина{ready && units > 0 && <span className="ml-1.5 font-mono text-[11px]">{units}</span>}</>)}
          </nav>
        )}
        <div className="ml-auto flex items-center gap-3 text-[13px]">
          {company && <span className="hidden max-w-[240px] truncate text-muted md:inline">{company}</span>}
          {company !== null && <button type="button" onClick={logout} className="pill pill-sm">Выйти</button>}
        </div>
      </div>
    </header>
  )
}
