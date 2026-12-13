"use client"

import { useRouter } from "next/navigation"
import { useEffect, useMemo, useState } from "react"

import type { B2bRecipient } from "@/lib/b2b-types"

type City = { code: number; city: string; full_name: string }
type Point = { code: string; name: string; address: string; work_time: string }

const field = "h-11 w-full rounded-xl border border-line bg-transparent px-3 text-[14px] outline-none focus:border-foreground"
const choice = (on: boolean) =>
  `inline-flex items-center rounded-full border px-[11px] py-[5px] text-[12px] ${on ? "border-foreground bg-foreground text-background" : "border-line bg-transparent hover:border-foreground"}`
const norm = (s: string) => s.toLowerCase().replace(/ё/g, "е")

/**
 * Сменить получателя или адрес дроп-заказа, пока он не передан в доставку.
 * СДЭК от магазина — можно выбрать другой город, пункт или курьера (доставка пересчитается).
 * Своя накладная — меняются имя, телефон и почта; адрес — в накладной, её заменяют отдельно.
 */
export function RecipientEdit({ orderId, recipient, shipping }: { orderId: string; recipient: B2bRecipient | null; shipping: "own" | "cdek" | null }) {
  const router = useRouter()
  const cdek = shipping === "cdek"
  const [open, setOpen] = useState(false)
  const [rcp, setRcp] = useState({ name: recipient?.name ?? "", phone: recipient?.phone ?? "", email: recipient?.email ?? "" })
  const [delivery, setDelivery] = useState<"pvz" | "door">(recipient?.delivery === "door" ? "door" : "pvz")
  const [cityQ, setCityQ] = useState(recipient?.city ?? "")
  const [cities, setCities] = useState<City[]>([])
  const [city, setCity] = useState<City | null>(recipient?.city_code ? { code: recipient.city_code, city: recipient.city, full_name: recipient.city } : null)
  const [points, setPoints] = useState<Point[]>([])
  const [pointQ, setPointQ] = useState("")
  const [point, setPoint] = useState<Pick<Point, "code" | "address"> | null>(recipient?.pvz_code ? { code: recipient.pvz_code, address: recipient.pvz_address ?? "" } : null)
  const [address, setAddress] = useState(recipient?.address ?? "")
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  useEffect(() => {
    if (!open || !cdek || cityQ.trim().length < 2 || city?.full_name === cityQ) return
    const t = setTimeout(async () => {
      const r = await fetch(`/api/delivery/cities?q=${encodeURIComponent(cityQ.trim())}`).catch(() => null)
      const d = (await r?.json().catch(() => null)) as { cities?: City[] } | null
      setCities(d?.cities ?? [])
    }, 250)
    return () => clearTimeout(t)
  }, [open, cdek, cityQ, city])

  useEffect(() => {
    if (!open || !cdek || !city || delivery !== "pvz") return
    let alive = true
    fetch(`/api/delivery/points?city_code=${city.code}`).then((r) => r.json()).then((d: { points?: Point[] }) => { if (alive) setPoints(d.points ?? []) }).catch(() => null)
    return () => { alive = false }
  }, [open, cdek, city, delivery])

  const shown = useMemo(() => {
    const w = norm(pointQ).split(/\s+/).filter(Boolean)
    return points.filter((p) => w.every((x) => norm(`${p.address} ${p.name}`).includes(x))).slice(0, 30)
  }, [points, pointQ])

  const save = async () => {
    setBusy(true)
    setErr(null)
    const body = cdek
      ? { ...rcp, delivery, city: city?.city ?? "", city_code: city?.code ?? null, pvz_code: delivery === "pvz" ? point?.code ?? null : null, pvz_address: delivery === "pvz" ? point?.address ?? null : null, address: delivery === "door" ? address : null }
      : rcp
    const r = await fetch(`/api/b2b/drop/orders/${orderId}/recipient`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null)
    const d = (await r?.json().catch(() => null)) as { error?: string } | null
    setBusy(false)
    if (!r?.ok) return setErr(d?.error ?? "Не получилось сохранить — попробуйте ещё раз")
    setOpen(false)
    router.refresh()
  }

  if (!open) return <button type="button" onClick={() => setOpen(true)} className="pill pill-sm">Изменить получателя</button>

  return (
    <div className="mt-3 w-full space-y-3 rounded-xl border border-line p-3">
      <p className="text-[13px]">Новый получатель{cdek ? " и адрес" : ""}</p>
      <div className="grid gap-2 md:grid-cols-3">
        <input value={rcp.name} onChange={(e) => setRcp({ ...rcp, name: e.target.value })} placeholder="Имя и фамилия" className={field} />
        <input value={rcp.phone} onChange={(e) => setRcp({ ...rcp, phone: e.target.value })} placeholder="Телефон" inputMode="tel" className={field} />
        <input value={rcp.email} onChange={(e) => setRcp({ ...rcp, email: e.target.value })} placeholder="Почта — необязательно" inputMode="email" className={field} />
      </div>
      {cdek ? (
        <>
          <div className="flex gap-2">
            <button type="button" onClick={() => setDelivery("pvz")} className={choice(delivery === "pvz")}>В пункт выдачи</button>
            <button type="button" onClick={() => setDelivery("door")} className={choice(delivery === "door")}>Курьером</button>
          </div>
          <div className="relative">
            <input value={cityQ} onChange={(e) => { setCityQ(e.target.value); setCity(null); setPoint(null); setPoints([]) }} placeholder="Город" autoComplete="off" className={field} />
            {!city && cities.length > 0 && cityQ.trim().length >= 2 && (
              <div className="absolute inset-x-0 top-12 z-10 max-h-64 overflow-auto rounded-xl border border-line bg-background shadow-lg">
                {cities.slice(0, 10).map((c) => (
                  <button key={c.code} type="button" onClick={() => { setCity(c); setCityQ(c.full_name); setCities([]) }} className="block w-full px-3 py-2 text-left text-[13px] hover:bg-black/5">{c.full_name}</button>
                ))}
              </div>
            )}
          </div>
          {city && delivery === "pvz" && (point
            ? <p className="text-[13px]">Пункт: {point.address} <button type="button" onClick={() => setPoint(null)} className="ml-2 text-muted underline underline-offset-4">изменить</button></p>
            : (
              <div>
                <input value={pointQ} onChange={(e) => setPointQ(e.target.value)} placeholder={points.length ? `Улица или название пункта · всего ${points.length}` : "Загружаем пункты…"} className={field} />
                <div className="mt-2 max-h-56 divide-y divide-line overflow-auto rounded-xl border border-line">
                  {shown.map((p) => (
                    <button key={p.code} type="button" onClick={() => setPoint(p)} className="block w-full px-3 py-2 text-left hover:bg-black/5">
                      <span className="text-[13px]">{p.address}</span>
                      <span className="block text-[11px] text-muted">{p.work_time}</span>
                    </button>
                  ))}
                </div>
              </div>
            ))}
          {city && delivery === "door" && <input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Улица, дом, квартира" className={field} />}
          <p className="text-[12px] text-muted">Если город или способ доставки другие — стоимость доставки пересчитается.</p>
        </>
      ) : (
        <p className="text-[12px] text-muted">Адрес указан в вашей накладной. Если адрес другой — оформите новую накладную и замените её в заказе.</p>
      )}
      {err && <p className="text-[12px] text-sale">{err}</p>}
      <div className="flex gap-2">
        <button type="button" disabled={busy} onClick={save} className={`${choice(true)} disabled:opacity-60`}>{busy ? "Сохраняем…" : "Сохранить"}</button>
        <button type="button" onClick={() => setOpen(false)} className="pill pill-sm">Отмена</button>
      </div>
    </div>
  )
}
