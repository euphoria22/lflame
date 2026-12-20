import { Container, Heading, Text } from "@medusajs/ui"
import { ComponentType, useEffect, useState } from "react"
import { useSearchParams } from "react-router-dom"

/**
 * Раздел из нескольких вкладок (ТЗ, п. 9.8): вкладка — в адресе (?tab=…), чтобы ссылки вели сразу в нужное место
 * и «назад» в браузере работал. На телефоне вкладки прокручиваются вбок.
 * Вкладки, к которым у сотрудника нет доступа (роль в «Команде → Права»), не показываются.
 */

type Level = "none" | "view" | "edit"
export type Me = { owner: boolean; sections: Record<string, Level> }

let meCache: Promise<Me> | null = null
export const loadMe = () =>
  (meCache ??= fetch("/admin/access/me", { credentials: "include" }).then((r) => r.json()).then((d) => ({ owner: d.owner === true, sections: d.sections ?? {} }))
    .catch(() => ({ owner: false, sections: {} })))

export function useMe(): Me | null {
  const [me, setMe] = useState<Me | null>(null)
  useEffect(() => { loadMe().then(setMe) }, [])
  return me
}

export const canSee = (me: Me, section?: string) => !section || me.owner || (me.sections[section] ?? "edit") !== "none"

/**
 * Пункты меню Medusa, к которым нет доступа, прячем стилем (меню Medusa не настраивается).
 * Стиль ставится один раз за сессию — при открытии любой нашей страницы (первой открывается «Главная»).
 */
const NAV: [string, string[]][] = [
  ["/app/orders", ["orders"]], ["/app/products", ["products"]], ["/app/inventory", ["products"]], ["/app/customers", ["customers"]],
  ["/app/promotions", ["promo"]], ["/app/price-lists", ["promo"]], ["/app/stats", ["stats", "reports", "recon"]], ["/app/wholesale", ["wholesale"]],
  ["/app/showroom", ["merch"]], ["/app/hiring", ["hiring"]], ["/app/site-settings", ["settings", "moysklad"]],
]
export function useNavFilter() {
  useEffect(() => {
    // Админка — по-русски (ТЗ, п. 9.8): Medusa хранит язык в cookie и localStorage «lng». Ставим один раз на браузер;
    // если потом сотрудник выберет другой язык в профиле — его выбор не трогаем
    try {
      if (!localStorage.getItem("lf-lang-ru") && localStorage.getItem("lng") !== "ru") {
        localStorage.setItem("lf-lang-ru", "1")
        localStorage.setItem("lng", "ru")
        // Medusa сначала смотрит cookie «lng», потом localStorage
        document.cookie = "lng=ru; path=/; max-age=31536000; samesite=lax"
        window.location.reload()
        return
      }
      localStorage.setItem("lf-lang-ru", "1")
    } catch { /* без хранилища — язык как есть */ }
    loadMe().then((me) => {
      if (me.owner || document.getElementById("lf-nav-filter")) return
      const hide = NAV.filter(([, secs]) => secs.every((s) => !canSee(me, s))).map(([href]) => `nav a[href="${href}"], aside a[href="${href}"]`)
      if (!hide.length) return
      const style = document.createElement("style")
      style.id = "lf-nav-filter"
      style.textContent = `${hide.join(", ")} { display: none !important; }`
      document.head.appendChild(style)
    })
  }, [])
}

export type Tab = { id: string; label: string; page: ComponentType; owner?: boolean; section?: string; notOwner?: boolean }

export function Tabbed({ tabs }: { tabs: Tab[] }) {
  const me = useMe()
  const [params, setParams] = useSearchParams()
  useNavFilter()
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
