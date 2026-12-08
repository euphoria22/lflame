"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useState } from "react"

import { checkBrandTerms } from "@/lib/b2b-terms"
import { rub, type B2bConfig } from "@/lib/b2b-types"
import { useB2bCart } from "./cart"
import { B2bImg } from "./b2b-img"

/** Корзина партнёра: количество, кто платит (физлицо — без наценки, юрлицо переводом — плюс процент), комментарий, отправка */
export function B2bCartPage({ config }: { config: B2bConfig }) {
  const cart = useB2bCart()
  const router = useRouter()
  const { pay, setPay } = cart
  const [comment, setComment] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const total = cart.lines.reduce((a, l) => a + l.qty * (pay === "cash" ? l.cash : l.transfer), 0)
  const retail = cart.lines.reduce((a, l) => a + l.qty * l.retail, 0)
  const short = config.min_order > 0 && total < config.min_order
  // Условия по брендам: минимум на бренд или другие бренды на % от его суммы
  const terms = checkBrandTerms(config.brand_terms ?? [], cart.lines.map((l) => ({ brand: l.brand, sum: l.qty * (pay === "cash" ? l.cash : l.transfer) })))

  const send = async () => {
    setBusy(true); setError(null)
    const r = await fetch("/api/b2b/orders", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ payment: pay, comment, items: cart.lines.map((l) => ({ variant_id: l.variant_id, qty: l.qty })) }) }).catch(() => null)
    const d = (await r?.json().catch(() => ({}))) as { order?: { number: number }; error?: string }
    setBusy(false)
    if (!r?.ok || !d.order) { setError(d.error ?? "Не получилось отправить. Попробуйте ещё раз"); return }
    cart.clear()
    router.push(`/orders?sent=${d.order.number}`)
  }

  if (!cart.ready) return null
  if (!cart.lines.length) {
    return (
      <div className="mx-auto max-w-xl px-4 py-24 text-center">
        <h1 className="text-[24px] tracking-tight">Корзина пуста</h1>
        <p className="mt-2 text-[14px] text-muted">Выберите товары в каталоге: нажатие на размер добавляет одну штуку.</p>
        <Link href="/" className="mt-6 inline-block rounded-full bg-foreground px-6 py-3 text-[14px] text-background">В каталог</Link>
      </div>
    )
  }
  return (
    <div className="mx-auto grid max-w-[1200px] gap-8 px-4 pb-24 pt-6 md:px-6 lg:grid-cols-[minmax(0,1fr)_360px]">
      <div>
        <h1 className="text-[24px] tracking-tight">Корзина</h1>
        <div className="mt-4 divide-y divide-line border-y border-line">
          {cart.lines.map((l) => {
            const price = pay === "cash" ? l.cash : l.transfer
            const over = l.qty > l.stock
            return (
              <div key={l.variant_id} className="flex items-center gap-3 py-3">
                <Link href={`/product/${l.handle}`} className="block h-16 w-12 shrink-0 overflow-hidden rounded-md bg-[#f2f2f2]">
                  {l.image && <B2bImg src={l.image} sizes="48px" />}
                </Link>
                <div className="min-w-0 flex-1">
                  <p className="font-mono text-[11px] uppercase text-muted">{l.brand}</p>
                  <Link href={`/product/${l.handle}`} className="line-clamp-1 text-[13px] hover:underline">{l.title}</Link>
                  <p className="font-mono text-[11px] text-muted">размер {l.size} · {`в наличии ${l.stock}`}{over ? <span className="text-sale"> · столько нет</span> : null}</p>
                </div>
                <div className="flex items-center rounded-full border border-line font-mono text-[13px]">
                  <button type="button" onClick={() => cart.set(l, l.qty - 1)} className="h-8 w-8" aria-label="Меньше">−</button>
                  <input value={l.qty} inputMode="numeric" onChange={(e) => cart.set(l, Number(e.target.value.replace(/\D/g, "")) || 0)} className="h-8 w-10 bg-transparent text-center outline-none" aria-label="Количество" />
                  <button type="button" disabled={l.qty >= l.stock} onClick={() => cart.set(l, l.qty + 1)} className="h-8 w-8 disabled:opacity-30" aria-label="Больше">+</button>
                </div>
                <div className="w-28 text-right font-mono text-[13px]">
                  <div>{rub(price * l.qty)}</div>
                  <div className="text-[11px] text-muted">{rub(price)} / шт{(l.old ?? l.retail) > price && <> · <s>{rub(l.old ?? l.retail)}</s></>}</div>
                </div>
              </div>
            )
          })}
        </div>
        <button type="button" onClick={() => cart.clear()} className="pill pill-sm mt-3">Очистить корзину</button>
      </div>

      <aside className="h-fit rounded-2xl border border-line p-5 lg:sticky lg:top-20">
        <p className="text-[14px]">Кто платит</p>
        <div className="mt-2 space-y-2">
          {([["cash", "Физлицо", "Цены без наценки"], ["transfer", "Юрлицо, перевод на счёт", `Плюс ${config.transfer_pct}% к цене`]] as const).map(([k, t, d]) => (
            <label key={k} className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 ${pay === k ? "border-foreground" : "border-line"}`}>
              <input type="radio" name="pay" checked={pay === k} onChange={() => setPay(k)} className="mt-1 accent-black" />
              <span><span className="block text-[14px]">{t}</span><span className="block text-[12px] text-muted">{d}</span></span>
            </label>
          ))}
        </div>
        <textarea value={comment} onChange={(e) => setComment(e.target.value)} rows={3} placeholder="Комментарий: сроки, доставка, пожелания" className="mt-4 w-full rounded-xl border border-line p-3 text-[13px] outline-none focus:border-foreground" />
        <dl className="mt-4 space-y-1.5 text-[13px]">
          <div className="flex justify-between"><dt className="text-muted">Товаров</dt><dd className="font-mono">{cart.units} шт</dd></div>
          <div className="flex justify-between"><dt className="text-muted">По нашей рознице</dt><dd className="font-mono text-muted">{rub(retail)}</dd></div>
          <div className="flex justify-between text-[16px]"><dt>Итого</dt><dd className="font-mono font-medium">{rub(total)}</dd></div>
        </dl>
        {short && <p className="mt-3 text-[12px] text-sale">Минимальная сумма заявки — {rub(config.min_order)}</p>}
        {terms.map((t) => <p key={t.brand} className="mt-3 text-[12px] leading-relaxed text-sale">{t.text}</p>)}
        {error && <p className="mt-3 text-[13px] text-sale" role="alert">{error}</p>}
        <button type="button" disabled={busy || short || terms.length > 0} onClick={send} className="mt-4 h-12 w-full rounded-full bg-foreground text-[14px] text-background disabled:opacity-40">{busy ? "Отправляем…" : "Отправить заявку"}</button>
        <p className="mt-3 text-[12px] leading-relaxed text-muted">Это заявка, а не оплата. Менеджер проверит наличие, зарезервирует товар и пришлёт итоговую сумму и реквизиты.</p>
      </aside>
    </div>
  )
}
