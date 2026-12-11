import { defineWidgetConfig } from "@medusajs/admin-sdk"
import { Button, Container, Text } from "@medusajs/ui"
import { useEffect, useState } from "react"
import { useNavFilter } from "../lib/tabbed"

type Notice = { id: string; at: string; text: string; items: { id: string; title: string }[] }

/** Над списком товаров: оповещения (например, «Новинка снята») и переход к массовой правке флажков сайта. */
const ProductListFlagsWidget = () => {
  useNavFilter()
  const [notices, setNotices] = useState<Notice[]>([])
  useEffect(() => {
    fetch("/admin/notices", { credentials: "include" }).then((r) => r.json()).then((d) => setNotices(d.notices ?? [])).catch(() => null)
  }, [])
  const dismiss = (id: string) =>
    fetch("/admin/notices", { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: JSON.stringify({ id }) })
      .then((r) => r.json()).then((d) => setNotices(d.notices ?? [])).catch(() => null)
  return (
    <div className="flex flex-col gap-y-3">
      {notices.map((n) => (
        <Container key={n.id} className="border-l-4 border-l-ui-tag-orange-icon px-6 py-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <Text size="small" weight="plus">{n.text}</Text>
              <Text size="xsmall" className="text-ui-fg-muted">{new Date(n.at).toLocaleString("ru-RU", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })}</Text>
              {n.items.length > 0 && (
                <details className="mt-2">
                  <summary className="cursor-pointer text-sm text-ui-fg-interactive">Какие товары</summary>
                  <ul className="mt-1 columns-2 text-sm">
                    {n.items.map((i) => <li key={i.id}><a className="text-ui-fg-interactive hover:underline" href={`/app/products/${i.id}`}>{i.title}</a></li>)}
                  </ul>
                </details>
              )}
            </div>
            <Button size="small" variant="secondary" onClick={() => dismiss(n.id)}>Понятно</Button>
          </div>
        </Container>
      ))}
      <Container className="flex flex-wrap items-center justify-between gap-3 px-6 py-3">
        <Text size="small" className="text-ui-fg-subtle">
          Описание, характеристики, SEO и флажки (предзаказ, новинка, Outlet, скидки Club) — сразу у многих товаров таблицей. Там же — товары без описания и с 1–2 фото.
        </Text>
        <Button size="small" variant="secondary" asChild><a href="/app/bulk">Массовое редактирование</a></Button>
      </Container>
    </div>
  )
}

export const config = defineWidgetConfig({ zone: "product.list" })

export default ProductListFlagsWidget
