"use client"

import Link from "next/link"
import { useEffect, useState } from "react"
import { createPortal } from "react-dom"

import { routes } from "@/lib/routes"
import { CloseIcon, HeartIcon, MenuIcon, UserIcon } from "./icons"
import type { NavBrand, NavGender } from "./nav-data"
import { useFavoritesOptional } from "./favorites-context"
import { usePresence } from "./use-presence"

/** Мобильное меню: стеклянная панель на весь экран. */
export function MobileMenu({ nav }: { nav: { genders: NavGender[]; brands: NavBrand[]; outletCount: number } }) {
  const [open, setOpen] = useState(false)
  const [tab, setTab] = useState(nav.genders[0]?.slug)
  const { mounted, state } = usePresence(open, 200)
  const favCount = useFavoritesOptional()?.list.length ?? 0

  useEffect(() => {
    document.documentElement.style.overflow = open ? "hidden" : ""
    return () => { document.documentElement.style.overflow = "" }
  }, [open])

  const close = () => setOpen(false)
  const g = nav.genders.find((x) => x.slug === tab)

  return (
    <>
      <button type="button" aria-label="Меню" aria-expanded={open} onClick={() => setOpen(true)} className="rounded-full p-2 hover:bg-black/5">
        <MenuIcon className="size-[22px]" />
      </button>
      {/* В портале: «стеклянная» шапка (backdrop-filter) иначе запирает fixed-панель внутри себя */}
      {mounted && createPortal(
        <div className="fixed inset-0 z-[60] p-3" role="dialog" aria-modal="true" aria-label="Меню">
          <div data-state={state} className="overlay absolute inset-0 bg-black/20" onClick={close} />
          <div data-state={state} className="pop relative flex h-full flex-col overflow-y-auto rounded-[28px] bg-background p-5 shadow-[0_10px_40px_rgba(0,0,0,0.15)]">
            <div className="mb-6 flex items-center justify-between">
              <div className="flex gap-2">
                {nav.genders.map((x) => (
                  <button key={x.slug} type="button" onClick={() => setTab(x.slug)}
                    className={`rounded-full px-4 py-2 text-[13px] ${x.slug === tab ? "bg-foreground text-background" : "bg-black/5"}`}>
                    {x.name}
                  </button>
                ))}
              </div>
              {/* Избранное и кабинет — иконками рядом с крестиком; на сердечке — сколько вещей в избранном */}
              <div className="flex items-center gap-1">
                <Link onClick={close} href={routes.favorites()} aria-label={favCount ? `Избранное: ${favCount}` : "Избранное"} className="relative rounded-full p-2 hover:bg-black/5">
                  <HeartIcon className="size-[22px]" />
                  {favCount > 0 && <span className="absolute right-0.5 top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-foreground px-1 text-[10px] text-background">{favCount}</span>}
                </Link>
                <Link onClick={close} href={routes.account()} aria-label="Личный кабинет" className="rounded-full p-2 hover:bg-black/5"><UserIcon className="size-[22px]" /></Link>
                <button type="button" aria-label="Закрыть" onClick={close} className="rounded-full p-2 hover:bg-black/5"><CloseIcon className="size-6" /></button>
              </div>
            </div>
            {g && (
              <ul className="space-y-1 text-[22px] leading-tight">
                <li><Link onClick={close} href={routes.newIn(g.slug)} className="block py-1.5">Новинки</Link></li>
                <li><Link onClick={close} href={routes.gender(g.slug)} className="block py-1.5">Всё</Link></li>
                {g.links.map((c) => (
                  <li key={c.key}><Link onClick={close} href={c.href} className="block py-1.5">{c.name}</Link></li>
                ))}
                {nav.outletCount > 0 && <li><Link onClick={close} href={routes.outlet(g.slug)} className="block py-1.5 text-sale">Outlet</Link></li>}
              </ul>
            )}
            <p className="eyebrow mb-3 mt-8 text-muted">Бренды</p>
            <ul className="grid grid-cols-2 gap-x-4 text-[15px] leading-8">
              {nav.brands.slice(0, 16).map((b) => (
                <li key={b.handle}><Link onClick={close} href={routes.brand(b.handle)}>{b.name}</Link></li>
              ))}
            </ul>
            <Link onClick={close} href={routes.brands()} className="pill mt-4 self-start">Все бренды</Link>
          </div>
        </div>,
        document.body
      )}
    </>
  )
}
