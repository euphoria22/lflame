import { defineWidgetConfig } from "@medusajs/admin-sdk"
import type { AdminProduct, DetailWidgetProps } from "@medusajs/framework/types"
import { Badge, Button, Container, Heading, Text } from "@medusajs/ui"
import { useEffect, useState } from "react"
import { Link } from "react-router-dom"

type R = { rating: number; status: string }

/** «Отзывы» в карточке товара: сколько, средняя оценка, ссылки «Все отзывы» и «Добавить» (ТЗ, п. 9.9) */
const ProductReviewsWidget = ({ data: product }: DetailWidgetProps<AdminProduct>) => {
  const [rows, setRows] = useState<R[] | null>(null)
  useEffect(() => {
    fetch(`/admin/product-reviews?product_id=${product.id}`, { credentials: "include" })
      .then((r) => r.json()).then((d: { reviews?: R[] }) => setRows(d.reviews ?? [])).catch(() => setRows([]))
  }, [product.id])
  const live = (rows ?? []).filter((r) => r.status === "published")
  const pending = (rows ?? []).filter((r) => r.status === "pending").length
  const avg = live.length ? (live.reduce((s, r) => s + r.rating, 0) / live.length).toFixed(1).replace(".", ",") : null
  return (
    <Container className="flex flex-col gap-3 px-6 py-4">
      <div className="flex items-center justify-between">
        <Heading level="h2">Отзывы</Heading>
        {pending > 0 && <Badge size="2xsmall" color="orange">ждут проверки: {pending}</Badge>}
      </div>
      <Text size="small" className="text-ui-fg-subtle">
        {rows === null ? "…" : live.length ? <>На сайте: {live.length} · <span className="text-[#f5a623]">★</span> {avg}</> : "На сайте отзывов пока нет"}
      </Text>
      <div className="flex gap-2">
        <Button size="small" variant="secondary" asChild><Link to={`/product-reviews?product=${product.id}`}>Все отзывы</Link></Button>
        <Button size="small" variant="secondary" asChild><Link to={`/product-reviews?product=${product.id}&add=1`}>Добавить</Link></Button>
      </div>
    </Container>
  )
}

export const config = defineWidgetConfig({ zone: "product.details.side.after" })

export default ProductReviewsWidget
