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
    // Прозрачная шапка — только если на странице есть полноэкранный баннер (на главной он может быть выключен в CMS)
    const hero = document.querySelector("[data-fullscreen-hero]")
    const update = () => setOver(Boolean(hero) && window.scrollY < window.innerHeight * 0.5)
    const id = requestAnimationFrame(update)
    if (!hero) return () => cancelAnimationFrame(id)
    window.addEventListener("scroll", update, { passive: true })
    return () => { cancelAnimationFrame(id); window.removeEventListener("scroll", update) }
  }, [path])
  return (
    <header data-over={over}
      className={`group/hdr fixed inset-x-0 top-[var(--bar-offset,var(--bar,0px))] z-50 px-3 pt-3 transition-[top,color] duration-300 md:px-4 ${over ? "text-white" : "text-foreground"}`}>
      {children}
    </header>
  )
}
