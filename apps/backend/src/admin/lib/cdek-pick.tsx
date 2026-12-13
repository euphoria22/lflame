import { Input, Text } from "@medusajs/ui"
import { useEffect, useMemo, useState } from "react"

export type CdekCity = { code: number; city: string; full_name: string }
export type CdekPoint = { code: string; name: string; address: string; work_time: string; postal_code?: string }

const norm = (s: string) => s.toLowerCase().replace(/ё/g, "е")

/** Город СДЭК с подсказками (для смены доставки заказа и получателя дроп-заказа) */
export function CityPick({ value, onChange }: { value: CdekCity | null; onChange: (c: CdekCity | null) => void }) {
  const [q, setQ] = useState(value?.full_name ?? "")
  const [list, setList] = useState<CdekCity[]>([])
  useEffect(() => {
    if (q.trim().length < 2 || value?.full_name === q) return
    const t = setTimeout(async () => {
      const r = await fetch(`/admin/delivery-lookup/cities?q=${encodeURIComponent(q.trim())}`, { credentials: "include" }).catch(() => null)
      setList(((await r?.json().catch(() => null)) as { cities?: CdekCity[] } | null)?.cities ?? [])
    }, 250)
    return () => clearTimeout(t)
  }, [q, value])
  return (
    <div className="relative">
      <Input size="small" placeholder="Город — начните вводить" value={q} onChange={(e) => { setQ(e.target.value); onChange(null) }} />
      {!value && list.length > 0 && q.trim().length >= 2 && (
        <div className="absolute inset-x-0 top-9 z-10 max-h-56 overflow-auto rounded-md border border-ui-border-base bg-ui-bg-base shadow">
          {list.map((c) => (
            <button key={c.code} type="button" className="block w-full px-2 py-1.5 text-left text-xs hover:bg-ui-bg-base-hover" onClick={() => { onChange(c); setQ(c.full_name); setList([]) }}>{c.full_name}</button>
          ))}
        </div>
      )}
    </div>
  )
}

/** Пункт выдачи СДЭК в выбранном городе: поиск по улице или названию */
export function PointPick({ cityCode, value, onChange }: { cityCode: number; value: Pick<CdekPoint, "code" | "address"> | null; onChange: (p: CdekPoint | null) => void }) {
  const [points, setPoints] = useState<CdekPoint[] | null>(null)
  const [q, setQ] = useState("")
  useEffect(() => {
    let alive = true
    setPoints(null)
    fetch(`/admin/delivery-lookup/points?city_code=${cityCode}`, { credentials: "include" })
      .then((r) => r.json()).then((d: { points?: CdekPoint[] }) => { if (alive) setPoints(d.points ?? []) }).catch(() => { if (alive) setPoints([]) })
    return () => { alive = false }
  }, [cityCode])
  const shown = useMemo(() => {
    const w = norm(q).split(/\s+/).filter(Boolean)
    return (points ?? []).filter((p) => w.every((x) => norm(`${p.address} ${p.name} ${p.code}`).includes(x))).slice(0, 40)
  }, [points, q])
  if (value) return (
    <Text size="small">Пункт {value.code}: {value.address} <button type="button" className="ml-2 text-ui-fg-interactive" onClick={() => onChange(null)}>изменить</button></Text>
  )
  return (
    <div className="flex flex-col gap-1">
      <Input size="small" placeholder={points === null ? "Загружаем пункты…" : `Улица, название или код пункта · всего ${points.length}`} value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="max-h-56 divide-y overflow-auto rounded-md border border-ui-border-base">
        {shown.map((p) => (
          <button key={p.code} type="button" className="block w-full px-2 py-1.5 text-left hover:bg-ui-bg-base-hover" onClick={() => onChange(p)}>
            <span className="text-xs">{p.address}</span>
            <span className="block text-[11px] text-ui-fg-muted">{p.code} · {p.work_time}</span>
          </button>
        ))}
        {points !== null && !shown.length && <Text size="xsmall" className="px-2 py-1.5 text-ui-fg-muted">Ничего не нашлось</Text>}
      </div>
    </div>
  )
}
