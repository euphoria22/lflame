"use client"

import Link from "next/link"

import { emptyCartState } from "@/lib/cart-state"
import { routes } from "@/lib/routes"
import { useCart } from "./cart-context"

/** Корзина без товаров: пуста, ещё загружается или не загрузилась (тогда — «Повторить», а не «пусто»). */
export function CartEmpty({ onNavigate, link = "Смотреть новинки" }: { onNavigate?: () => void; link?: string }) {
  const { ready, error, busy, refresh } = useCart()
  const state = emptyCartState(ready, error)
  const button = "mt-4 inline-block rounded-full bg-foreground px-6 py-3 text-[14px] text-background disabled:opacity-60"
  if (state === "failed") {
    return (
      <>
        <p className="text-[15px]">Не получилось загрузить корзину</p>
        <button type="button" onClick={refresh} disabled={busy} className={button}>Повторить</button>
      </>
    )
  }
  return (
    <>
      <p className="text-[15px]">{state === "empty" ? "В корзине пока пусто" : "Загружаем корзину…"}</p>
      <Link href={routes.newIn()} onClick={onNavigate} className={button}>{link}</Link>
    </>
  )
}
