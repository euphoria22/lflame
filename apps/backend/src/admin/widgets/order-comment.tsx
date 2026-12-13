import { defineWidgetConfig } from "@medusajs/admin-sdk"
import type { AdminOrder, DetailWidgetProps } from "@medusajs/framework/types"
import { Container, Heading, Text } from "@medusajs/ui"

/** Комментарий покупателя к заказу — сверху карточки заказа, чтобы его не пропустили при сборке */
const OrderCommentWidget = ({ data: order }: DetailWidgetProps<AdminOrder>) => {
  const comment = typeof order.metadata?.comment === "string" ? order.metadata.comment.trim() : ""
  if (!comment) return null
  return (
    <Container className="border-l-4 border-l-ui-tag-orange-icon px-6 py-4">
      <Heading level="h2">Комментарий покупателя</Heading>
      <Text className="mt-2 whitespace-pre-wrap">{comment}</Text>
    </Container>
  )
}

export const config = defineWidgetConfig({ zone: "order.details.before", id: "order-comment" })

export default OrderCommentWidget
