"use client"

import { usePathname } from "next/navigation"
import { useEffect, useState, type ReactNode } from "react"

/**
 * Оболочка шапки. Над полноэкранным баннером (главная) вверху шапка прозрачная, без стекла, логотип и меню белые —
 * поверх видео; когда баннер прокручен наполовину, проявляется обычная стеклянная капсула. На остальных страницах — всегда стекло.
 */
export function HeaderShell({ children }: { children: ReactNode }) {
  const path = usePathname()
  const [over, setOver] = useState(false)
  useEffect(() => {
    // Прозрачная шапка — только на главной и только если баннер правда на странице (в CMS его можно выключить).
    // Баннер ищем при каждой проверке: при переходе между страницами старая главная ещё мгновение в документе,
    // и найденный тогда баннер оставлял шапку белой на других страницах.
    const update = () => {
      const hero = path === "/" ? document.querySelector("[data-fullscreen-hero]") : null
      setOver(Boolean(hero?.isConnected) && window.scrollY < window.innerHeight * 0.5)
    }
    const id = requestAnimationFrame(update)
    // Новая страница дорисовывается не сразу — проверяем ещё пару раз
    const timers = [150, 600].map((ms) => setTimeout(update, ms))
    window.addEventListener("scroll", update, { passive: true })
    return () => { cancelAnimationFrame(id); timers.forEach(clearTimeout); window.removeEventListener("scroll", update) }
  }, [path])
  return (
    <header data-over={over}
      className={`group/hdr fixed inset-x-0 top-[var(--bar-offset,var(--bar,0px))] z-50 px-3 pt-3 transition-[top,color] duration-300 md:px-4 ${over ? "text-white" : "text-foreground"}`}>
      {children}
    </header>
  )
}
