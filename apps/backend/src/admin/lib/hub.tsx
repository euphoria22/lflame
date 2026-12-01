import { ArrowUpRightMini } from "@medusajs/icons"
import { Heading, Text } from "@medusajs/ui"
import { Link } from "react-router-dom"

/** Карточки-ссылки на разделы админки: название, что там, переход. Общие для «Настроек сайта» и «Шоурума» */
export type HubItem = { to: string; title: string; text: string }

export function HubCards({ title, items }: { title?: string; items: HubItem[] }) {
  return (
    <div className="flex flex-col gap-3">
      {title && <Heading level="h2">{title}</Heading>}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
        {items.map((i) => (
          <Link key={i.to} to={i.to} className="group flex flex-col gap-1 rounded-lg border border-ui-border-base bg-ui-bg-base p-4 transition-colors hover:bg-ui-bg-base-hover">
            <span className="flex items-center justify-between gap-2">
              <Text weight="plus">{i.title}</Text>
              <ArrowUpRightMini className="text-ui-fg-muted transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
            </span>
            <Text size="small" className="text-ui-fg-subtle">{i.text}</Text>
          </Link>
        ))}
      </div>
    </div>
  )
}
