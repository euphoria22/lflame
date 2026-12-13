import { defineWidgetConfig } from "@medusajs/admin-sdk"
import type { AdminOrder, DetailWidgetProps } from "@medusajs/framework/types"
import { Button, Container, Heading, Input, Select, Text, toast } from "@medusajs/ui"
import { useCallback, useEffect, useState } from "react"

import { CityPick, type CdekCity, PointPick } from "../lib/cdek-pick"

type Code = "pickup" | "omsk-courier" | "cdek-pvz" | "cdek-door" | "pochta"
type Info = {
  comment: string | null
  method: { name: string; amount: number; code: Code | null; data: Record<string, unknown> } | null
  address: { address_1: string; city: string; postal_code: string } | null
  editable: boolean
  reason: string | null
  options: { code: Code; name: string }[]
}

const rub = (n: number) => `${Math.round(n).toLocaleString("ru-RU")} ₽`

/** Блок «Доставка» в заказе сайта: способ и адрес, смена пункта СДЭК, города, способа — пока нет отправления */
const OrderDeliveryWidget = ({ data: order }: DetailWidgetProps<AdminOrder>) => {
  const [info, setInfo] = useState<Info | null>(null)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [code, setCode] = useState<Code>("cdek-pvz")
  const [city, setCity] = useState<CdekCity | null>(null)
  const [point, setPoint] = useState<{ code: string; address: string; postal_code?: string } | null>(null)
  const [address, setAddress] = useState("")
  const [postal, setPostal] = useState("")
  const [pochtaCity, setPochtaCity] = useState("")

  const load = useCallback(async () => {
    const r = await fetch(`/admin/order-delivery/${order.id}`, { credentials: "include" })
    if (r.ok) setInfo((await r.json()) as Info)
  }, [order.id])
  useEffect(() => { load().catch(() => null) }, [load])

  if (!info?.method) return null

  const start = () => {
    const d = info.method!.data as { city_code?: number; city?: string; pvz_code?: string; pvz_address?: string; postal_code?: string }
    setCode(info.method!.code ?? "cdek-pvz")
    setCity(d.city_code ? { code: Number(d.city_code), city: String(d.city ?? ""), full_name: String(d.city ?? "") } : null)
    setPoint(d.pvz_code ? { code: d.pvz_code, address: d.pvz_address ?? "" } : null)
    setAddress(info.method!.code === "cdek-pvz" || info.method!.code === "pickup" ? "" : info.address?.address_1 ?? "")
    setPostal(info.address?.postal_code ?? "")
    setPochtaCity(info.address?.city ?? "")
    setOpen(true)
  }

  const cdek = code === "cdek-pvz" || code === "cdek-door"
  const ok = code === "pickup" ? true
    : code === "omsk-courier" ? address.trim().length > 4
      : code === "cdek-pvz" ? Boolean(city && point)
        : code === "cdek-door" ? Boolean(city) && address.trim().length > 4
          : /^\d{6}$/.test(postal.trim()) && pochtaCity.trim().length > 1 && address.trim().length > 4

  const save = async () => {
    setBusy(true)
    const body = {
      code,
      city: cdek ? city?.city : code === "pochta" ? pochtaCity : null,
      city_code: cdek ? city?.code : null,
      pvz_code: code === "cdek-pvz" ? point?.code : null,
      pvz_address: code === "cdek-pvz" ? point?.address : null,
      address: code === "cdek-pvz" || code === "pickup" ? null : address,
      postal_code: code === "pochta" ? postal.trim() : code === "cdek-pvz" ? point?.postal_code ?? null : null,
    }
    const r = await fetch(`/admin/order-delivery/${order.id}`, { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
    const d = await r.json().catch(() => ({}))
    setBusy(false)
    if (!r.ok) return toast.error((d as { message?: string }).message ?? "Не получилось сохранить")
    setInfo(d as Info)
    setOpen(false)
    toast.success("Доставка изменена. Обновите страницу, чтобы увидеть новый адрес в блоке покупателя")
  }

  const d = info.method.data as { pvz_code?: string; pvz_address?: string; city?: string }
  return (
    <Container className="divide-y p-0">
      <div className="flex items-center justify-between px-6 py-4">
        <Heading level="h2">Доставка</Heading>
        {info.editable && !open && <Button size="small" variant="secondary" onClick={start}>Изменить</Button>}
      </div>
      <div className="flex flex-col gap-1 px-6 py-4">
        <Text size="small" weight="plus">{info.method.name} · {rub(info.method.amount)}</Text>
        <Text size="small" className="text-ui-fg-subtle">
          {d.pvz_code ? `Пункт ${d.pvz_code}: ${d.pvz_address ?? ""}, ${d.city ?? ""}` : [info.address?.city, info.address?.address_1].filter(Boolean).join(", ")}
          {info.address?.postal_code ? `, ${info.address.postal_code}` : ""}
        </Text>
        {!info.editable && info.reason && <Text size="xsmall" className="text-ui-fg-muted">{info.reason}</Text>}
      </div>
      {open && (
        <div className="flex flex-col gap-2 px-6 py-4">
          <Select value={code} onValueChange={(v) => { setCode(v as Code); setPoint(null) }}>
            <Select.Trigger><Select.Value /></Select.Trigger>
            <Select.Content>
              {info.options.map((o) => <Select.Item key={o.code} value={o.code}>{o.name}</Select.Item>)}
            </Select.Content>
          </Select>
          {cdek && <CityPick value={city} onChange={(c) => { setCity(c); setPoint(null) }} />}
          {code === "cdek-pvz" && city && <PointPick cityCode={city.code} value={point} onChange={(p) => setPoint(p ? { code: p.code, address: p.address, postal_code: p.postal_code } : null)} />}
          {code === "pochta" && (
            <>
              <Input size="small" placeholder="Индекс, 6 цифр" value={postal} onChange={(e) => setPostal(e.target.value.replace(/\D/g, "").slice(0, 6))} />
              <Input size="small" placeholder="Город" value={pochtaCity} onChange={(e) => setPochtaCity(e.target.value)} />
            </>
          )}
          {code !== "pickup" && code !== "cdek-pvz" && (code !== "cdek-door" || city) && (
            <Input size="small" placeholder={code === "pochta" ? "Адрес или отделение" : "Улица, дом, квартира"} value={address} onChange={(e) => setAddress(e.target.value)} />
          )}
          <Text size="xsmall" className="text-ui-fg-muted">
            Цена доставки в заказе останется {rub(info.method.amount)}. Если она должна быть другой — доплату или возврат разницы оформляет бэк-офис.
            Имя и телефон получателя меняются в блоке покупателя: «···» → «Адрес доставки».
          </Text>
          <div className="flex justify-end gap-2">
            <Button size="small" variant="transparent" disabled={busy} onClick={() => setOpen(false)}>Отмена</Button>
            <Button size="small" isLoading={busy} disabled={!ok} onClick={save}>Сохранить</Button>
          </div>
        </div>
      )}
    </Container>
  )
}

export const config = defineWidgetConfig({ zone: "order.details.side.before", id: "order-delivery" })

export default OrderDeliveryWidget
