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
  const active = (p: string) => (p === "/" ? pub === "/" || pub.startsWith("/product") : p === "/prices" ? pub.startsWith("/price") : pub.startsWith(p))
  const tab = (href: string, label: React.ComponentProps<typeof Link>["children"]) => (
    <Link href={href} className={`shrink-0 whitespace-nowrap rounded-full px-3 py-1.5 text-[13px] ${active(href) ? "bg-foreground text-background" : "hover:bg-black/5"}`}>{label}</Link>
  )
  return (
    <header className="sticky top-0 z-40 border-b border-line bg-background/95 backdrop-blur">
      {/* На телефоне — две строки: логотип и «Выйти», ниже меню с прокруткой вбок (иначе страница шире экрана) */}
      <div className="mx-auto flex max-w-[1600px] flex-wrap items-center gap-x-3 px-4 md:h-14 md:flex-nowrap md:gap-6 md:px-6">
        <div className="flex h-12 items-center md:h-auto">
        <Link href="/" className="flex items-baseline gap-2">
          <span className="text-[20px] font-medium tracking-tight">la:flamme</span>
          <span className="eyebrow text-muted">b2b</span>
        </Link>
        </div>
        {company && (
          <nav className="chips-rail order-last -mx-4 flex w-[calc(100%+2rem)] items-center gap-1 overflow-x-auto px-4 pb-2 md:order-none md:mx-0 md:w-auto md:overflow-visible md:px-0 md:pb-0">
            {tab("/", "Каталог")}
            {tab("/orders", "Заявки")}
            {drop && tab("/drop", "Дроп")}
            {drop && tab("/money", "Расчёты")}
            {tab("/prices", "Прайс")}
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
