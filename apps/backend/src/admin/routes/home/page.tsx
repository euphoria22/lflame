import { defineRouteConfig } from "@medusajs/admin-sdk"
import { House } from "@medusajs/icons"
import { Container, Heading, Text } from "@medusajs/ui"
import { useCallback, useEffect, useState } from "react"
import { CalendarView } from "../../lib/home/calendar"
import { OwnerBlocks } from "../../lib/home/owner"
import { SettingsView } from "../../lib/home/settings"
import { TodayView } from "../../lib/home/today"
import { Home } from "../../lib/home/types"
import { api, fullDay, Segmented, store } from "../../lib/home/ui"
import { useNavFilter } from "../../lib/tabbed"

/**
 * «Главная» (ТЗ, п. 9.2): что сделать сегодня — витрины (закончился / снова в наличии), заказы сайта, задачи,
 * заметки смене, план месяца; календарь смен и задач; владельцу — продажи, сайт, хиты, команда, проблемы данных.
 */

type Tab = "today" | "calendar" | "settings"

const HomePage = () => {
  useNavFilter()
  const [h, setH] = useState<Home | null>(null)
  const [err, setErr] = useState("")
  const [tab, setTabState] = useState<Tab>(() => (store.get("home-tab") as Tab) || "today")
  const setTab = (t: Tab) => { setTabState(t); store.set("home-tab", t) }
  const load = useCallback(() => {
    api<Home>("").then((d) => { setH(d); setErr("") }).catch((e) => setErr(e.message))
  }, [])
  useEffect(() => {
    load()
    // Заказы и остатки меняются в течение дня — обновляем раз в 2 минуты, пока страница открыта
    const t = setInterval(load, 120_000)
    return () => clearInterval(t)
  }, [load])

  if (err && !h) return <Container className="px-6 py-4"><Text className="text-ui-fg-error">Не удалось загрузить «Главную»: {err}</Text></Container>
  if (!h) return <Container className="px-6 py-4"><Text className="text-ui-fg-subtle">Загружаю…</Text></Container>
  const cur: Tab = tab === "settings" && !h.me.owner ? "today" : tab
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end justify-between gap-3 px-1">
        <div>
          <Heading level="h1">{fullDay(h.today)}</Heading>
          <Text size="small" className="text-ui-fg-subtle">{h.me.name}{h.shift.i_work ? " · вы сегодня на смене" : ""}</Text>
        </div>
        <Segmented value={cur} onChange={setTab} items={[["today", "Сегодня"], ["calendar", "Календарь"], ...(h.me.owner ? [["settings", "Настройки"] as [Tab, string]] : [])]} />
      </div>
      {h.announcement && (
        <div className="rounded-lg border border-ui-tag-orange-border bg-ui-tag-orange-bg px-5 py-3">
          <Text weight="plus" className="whitespace-pre-line text-ui-tag-orange-text">{h.announcement.text}</Text>
          <Text size="xsmall" className="text-ui-tag-orange-text opacity-80">{h.announcement.by}</Text>
        </div>
      )}
      {cur === "today" && (
        <>
          <TodayView h={h} reload={load} />
          {h.me.owner && <OwnerBlocks />}
        </>
      )}
      {cur === "calendar" && <CalendarView h={h} />}
      {cur === "settings" && <SettingsView h={h} onSaved={load} />}
    </div>
  )
}

export const config = defineRouteConfig({ label: "Главная", icon: House, rank: 0 })

export default HomePage
