"use client"

import { usePathname } from "next/navigation"
import { useEffect, useState } from "react"

import { useHoneypot } from "./honeypot"
import { Star } from "./stars"

/** Форма отзыва (ТЗ, п. 9.9): только для вошедших, один отзыв на товар, публикуется после проверки */

type Fit = "small" | "ok" | "big"
type Mine = { status: "pending" | "published" | "rejected" } | null
type Me = { customer: { first_name: string | null } | null; mine: Mine }

const FITS: [Fit, string][] = [["small", "Маломерит"], ["ok", "Соответствует размеру"], ["big", "Большемерит"]]
const LABELS = ["", "Плохо", "Так себе", "Нормально", "Хорошо", "Отлично"]

const btn = "inline-flex h-12 items-center justify-center rounded-full px-6 text-[14px] transition-opacity disabled:opacity-60"

export function ReviewForm({ productId }: { productId: string }) {
  const path = usePathname()
  const bot = useHoneypot()
  const [me, setMe] = useState<Me | null>(null)
  const [open, setOpen] = useState(false)
  const [rating, setRating] = useState(0)
  const [hover, setHover] = useState(0)
  const [fit, setFit] = useState<Fit | null>(null)
  const [text, setText] = useState("")
  const [name, setName] = useState("")
  const [state, setState] = useState<"idle" | "sending" | "done">("idle")
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    fetch(`/api/reviews?product_id=${encodeURIComponent(productId)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: Me | null) => {
        if (!alive || !d) return
        setMe(d)
        setName((cur) => cur || d.customer?.first_name || "")
      })
      .catch(() => undefined)
    return () => { alive = false }
  }, [productId])

  if (!me) return <div className="h-12" aria-hidden="true" />

  if (!me.customer) {
    return (
      <div>
        <a href={`/account/login?next=${encodeURIComponent(`${path}#reviews`)}`} className={`${btn} border border-foreground`}>Написать отзыв</a>
        <p className="mt-2 text-[12px] text-muted">Нужно войти — по коду на почту, без пароля.</p>
      </div>
    )
  }

  if (state === "done" || me.mine) {
    const status = state === "done" ? "pending" : me.mine!.status
    return (
      <p className="rounded-2xl bg-surface px-5 py-4 text-[13px] leading-relaxed" role="status">
        {status === "published" ? "Ваш отзыв уже на сайте. Спасибо!"
          : status === "rejected" ? "Ваш отзыв на этот товар не прошёл проверку."
          : "Спасибо за отзыв! Он появится на сайте после проверки — обычно в течение дня."}
      </p>
    )
  }

  if (!open) {
    return <button type="button" onClick={() => setOpen(true)} className={`${btn} border border-foreground`}>Написать отзыв</button>
  }

  const submit = async () => {
    setError(null)
    if (!rating) { setError("Поставьте оценку"); return }
    setState("sending")
    try {
      const r = await fetch("/api/reviews", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ product_id: productId, rating, text, size_fit: fit, name, ...bot.extra() }),
      })
      const d = (await r.json()) as { error?: string }
      if (!r.ok) throw new Error(d.error ?? "Не получилось")
      setState("done")
    } catch (e) {
      setError((e as Error).message)
      setState("idle")
    }
  }

  const shown = hover || rating
  return (
    <form className="relative space-y-5 rounded-2xl bg-surface p-5" onSubmit={(e) => { e.preventDefault(); void submit() }}>
      {bot.field}
      <fieldset>
        <legend className="text-[13px]">Оценка</legend>
        <div className="mt-2 flex items-center gap-1" onMouseLeave={() => setHover(0)}>
          {[1, 2, 3, 4, 5].map((n) => (
            <button key={n} type="button" aria-label={`${n} из 5`} aria-pressed={rating === n}
              onClick={() => setRating(n)} onMouseEnter={() => setHover(n)}
              className="p-0.5">
              <Star className={`size-7 transition-colors ${n <= shown ? "text-foreground" : "text-line"}`} />
            </button>
          ))}
          <span className="ml-2 text-[12px] text-muted">{LABELS[shown]}</span>
        </div>
      </fieldset>
      <fieldset>
        <legend className="text-[13px]">Как сел размер <span className="text-muted">— необязательно</span></legend>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {FITS.map(([v, label]) => (
            <button key={v} type="button" aria-pressed={fit === v} onClick={() => setFit(fit === v ? null : v)}
              className={`h-9 rounded-full border px-4 text-[13px] ${fit === v ? "border-foreground bg-foreground text-background" : "border-line bg-background"}`}>
              {label}
            </button>
          ))}
        </div>
      </fieldset>
      <label className="block">
        <span className="text-[13px]">Отзыв</span>
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={5} maxLength={2000} required minLength={10}
          placeholder="Качество, посадка, ваш рост и какой размер взяли — всё, что поможет другим"
          className="mt-2 block w-full resize-y rounded-2xl border border-line bg-background px-4 py-3 text-[14px] leading-relaxed outline-none focus:border-foreground" />
      </label>
      <label className="block">
        <span className="text-[13px]">Имя на сайте</span>
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} autoComplete="given-name"
          className="mt-2 block h-12 w-full rounded-full border border-line bg-background px-5 text-[14px] outline-none focus:border-foreground" />
      </label>
      {error && <p className="text-[13px] text-red-600" role="alert">{error}</p>}
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={state === "sending"} className={`${btn} bg-foreground text-background`}>
          {state === "sending" ? "Отправляем…" : "Отправить"}
        </button>
        <button type="button" onClick={() => setOpen(false)} className="text-[13px] text-muted underline-offset-4 hover:underline">Отмена</button>
      </div>
      <p className="text-[11px] leading-relaxed text-muted">Отзыв появится после проверки. Без ссылок и личных данных.</p>
    </form>
  )
}
