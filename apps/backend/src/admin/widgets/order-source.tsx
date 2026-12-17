import { defineWidgetConfig } from "@medusajs/admin-sdk"
import type { AdminOrder, DetailWidgetProps } from "@medusajs/framework/types"
import { Badge, Container, Heading, Text } from "@medusajs/ui"
import { useEffect, useState } from "react"

/** Откуда пришёл покупатель: источник, первый визит, сколько раз заходил до заказа (по «Статистике» сайта) */
type Visit = { source: string; channel: string; channel_label: string; utm_campaign: string | null; referrer: string | null; landing: string; device: string; at: string }
type Src = { found: boolean; source: Visit | null; first: Visit | null; order_visit: Visit | null; visits: number; partner: string | null; reason: string | null }

const DEVICE: Record<string, string> = { mobile: "телефон", tablet: "планшет", desktop: "компьютер" }
const COLOR: Record<string, "green" | "blue" | "purple" | "orange" | "grey"> = { search: "green", ads: "orange", social: "purple", messenger: "blue", email: "blue", ai: "purple", referral: "grey", direct: "grey" }
const date = (s: string) => new Date(s).toLocaleString("ru-RU", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Moscow" })
const same = (a: Visit | null, b: Visit | null) => Boolean(a && b && a.at === b.at)

const Row = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div className="flex justify-between gap-4 py-1">
    <Text size="small" className="text-ui-fg-subtle shrink-0">{label}</Text>
    <Text size="small" className="text-right break-all">{children}</Text>
  </div>
)

const OrderSourceWidget = ({ data: order }: DetailWidgetProps<AdminOrder>) => {
  const [src, setSrc] = useState<Src | null>(null)
  useEffect(() => {
    let live = true
    fetch(`/admin/order-source/${order.id}`, { credentials: "include" })
      .then((r) => (r.ok ? r.json() : null)).then((j) => { if (live) setSrc(j?.source ?? null) }).catch(() => null)
    return () => { live = false }
  }, [order.id])
  if (!src) return null
  const s = src.source
  return (
    <Container className="px-6 py-4">
      <Heading level="h2">Откуда пришёл покупатель</Heading>
      {s ? (
        <div className="mt-3">
          <div className="flex flex-wrap items-center gap-2">
            <Text weight="plus">{s.source}</Text>
            <Badge size="2xsmall" color={COLOR[s.channel] ?? "grey"}>{s.channel_label}</Badge>
          </div>
          {s.utm_campaign && <Row label="Кампания">{s.utm_campaign}</Row>}
          {s.referrer && s.referrer !== s.source && <Row label="Сайт">{s.referrer}</Row>}
          <Row label="Первая страница">{s.landing}</Row>
          {src.first && !same(src.first, s) && <Row label="Первый визит">{`${src.first.source}, ${date(src.first.at)}`}</Row>}
          {src.order_visit && !same(src.order_visit, s) && <Row label="Заказ оформлен">{`${src.order_visit.source === "Прямые заходы" ? "вернулся напрямую" : src.order_visit.source}, ${date(src.order_visit.at)}`}</Row>}
          <Row label="Визитов до заказа">{src.visits}</Row>
          {src.order_visit && <Row label="Устройство">{DEVICE[src.order_visit.device] ?? src.order_visit.device}</Row>}
        </div>
      ) : (
        <Text size="small" className="text-ui-fg-subtle mt-2">{src.reason}</Text>
      )}
      {src.partner && <Row label="Партнёрская ссылка">{src.partner}</Row>}
    </Container>
  )
}

export const config = defineWidgetConfig({ zone: "order.details.side.after", id: "order-source" })

export default OrderSourceWidget
