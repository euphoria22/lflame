import { defineRouteConfig } from "@medusajs/admin-sdk"
import { BuildingStorefront } from "@medusajs/icons"
import { Container, Heading, Text } from "@medusajs/ui"

import { HubCards } from "../../lib/hub"

/** «Шоурум»: всё про офлайн-магазин в одном месте — смены продавцов и мерчендайзинг */
const ShowroomPage = () => (
  <div className="flex flex-col gap-y-3">
    <Container className="px-6 py-4">
      <Heading level="h1">Шоурум</Heading>
      <Text size="small" className="text-ui-fg-subtle">Магазин в Омске: график продавцов и выкладка товара.</Text>
    </Container>
    <Container className="px-6 py-4">
      <HubCards items={[
        { to: "/shifts", title: "Смены", text: "График продавцов, бот смен, отметки прихода" },
        { to: "/merch", title: "Мерчендайзинг", text: "План зала, раскладка товара, задания с фотоотчётом, проверки" },
      ]} />
    </Container>
  </div>
)

export const config = defineRouteConfig({ label: "Шоурум", icon: BuildingStorefront, rank: 80 })

export default ShowroomPage
