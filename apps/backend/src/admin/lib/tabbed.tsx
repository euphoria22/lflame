import { Container, Heading, Text } from "@medusajs/ui"
import { ComponentType, useEffect, useState } from "react"
import { useSearchParams } from "react-router-dom"
import { canSee, loadMe, Me } from "./nav-filter"

/**
 * Раздел из нескольких вкладок (ТЗ, п. 9.8): вкладка — в адресе (?tab=…), чтобы ссылки вели сразу в нужное место
 * и «назад» в браузере работал. На телефоне вкладки прокручиваются вбок.
 * Вкладки, к которым у сотрудника нет доступа (роль в «Команде → Права»), не показываются.
 */

export { canSee, loadMe }
export type { Me }

export function useMe(): Me | null {
  const [me, setMe] = useState<Me | null>(null)
  useEffect(() => { loadMe().then(setMe) }, [])
  return me
}

export type Tab = { id: string; label: string; page: ComponentType; owner?: boolean; section?: string; notOwner?: boolean }

export function Tabbed({ tabs }: { tabs: Tab[] }) {
  const me = useMe()
  const [params, setParams] = useSearchParams()
  if (!me) return null
  const visible = tabs.filter((t) => (!t.owner || me.owner) && !(t.notOwner && me.owner) && canSee(me, t.section))
  if (!visible.length) {
    return (
      <Container className="px-6 py-4">
        <Heading level="h2">Нет доступа</Heading>
        <Text size="small" className="text-ui-fg-subtle">Этот раздел вам закрыт. Если он нужен для работы — попросите владельца открыть доступ («Команда → Права и журнал действий»).</Text>
      </Container>
    )
  }
  const current = visible.find((t) => t.id === params.get("tab")) ?? visible[0]
  const Page = current.page
  return (
    <div className="flex flex-col gap-3">
      {visible.length > 1 && (
        <div className="-mx-1 overflow-x-auto px-1">
          <div className="flex w-max gap-1 rounded-lg border border-ui-border-base bg-ui-bg-base p-1">
            {visible.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setParams((p) => { const n = new URLSearchParams(p); n.set("tab", t.id); return n })}
                className={`whitespace-nowrap rounded-md px-3 py-1.5 text-sm transition-colors ${t.id === current.id ? "bg-ui-bg-base-pressed font-medium text-ui-fg-base" : "text-ui-fg-subtle hover:text-ui-fg-base"}`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>
      )}
      <Page key={current.id} />
    </div>
  )
}
