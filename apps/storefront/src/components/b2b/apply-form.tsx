"use client"

import { useRouter } from "next/navigation"
import { useState } from "react"

/** Анкета оптового партнёра: после отправки — проверка менеджером */
export function B2bApplyForm({ email }: { email: string }) {
  const router = useRouter()
  const [v, setV] = useState({ company: "", inn: "", contact_name: "", phone: "", city: "", links: "", about: "" })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const field = "h-11 w-full rounded-xl border border-line bg-background px-4 text-[14px] outline-none focus:border-foreground"
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setV({ ...v, [k]: e.target.value })
  const send = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true); setError(null)
    const r = await fetch("/api/b2b/apply", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(v) }).catch(() => null)
    const d = (await r?.json().catch(() => ({}))) as { error?: string }
    setBusy(false)
    if (!r?.ok) { setError(d.error ?? "Не получилось отправить"); return }
    router.refresh()
  }
  return (
    <form onSubmit={send} className="mx-auto max-w-lg space-y-3 px-4 py-14">
      <h1 className="text-[28px] tracking-tight">Заявка на опт</h1>
      <p className="text-[14px] leading-relaxed text-muted">Расскажите о себе. Мы проверим заявку и откроем доступ к оптовым ценам и остаткам — придёт письмо на {email}.</p>
      <input className={field} placeholder="Компания или ИП *" value={v.company} onChange={set("company")} required />
      <input className={field} placeholder="ИНН (если есть)" inputMode="numeric" value={v.inn} onChange={set("inn")} />
      <input className={field} placeholder="Контактное лицо *" value={v.contact_name} onChange={set("contact_name")} required />
      <input className={field} placeholder="Телефон *" type="tel" inputMode="tel" value={v.phone} onChange={set("phone")} required />
      <input className={field} placeholder="Город *" value={v.city} onChange={set("city")} required />
      <input className={field} placeholder="Сайт, магазин или соцсети" value={v.links} onChange={set("links")} />
      <textarea className="w-full rounded-xl border border-line p-4 text-[14px] outline-none focus:border-foreground" rows={3} placeholder="Чем занимаетесь, какие бренды интересны, примерный объём" value={v.about} onChange={set("about")} />
      {error && <p className="text-[13px] text-sale" role="alert">{error}</p>}
      <button disabled={busy} className="h-12 w-full rounded-full bg-foreground text-[14px] text-background disabled:opacity-60">{busy ? "Отправляем…" : "Отправить заявку"}</button>
    </form>
  )
}
