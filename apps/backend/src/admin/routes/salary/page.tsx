import { defineRouteConfig } from "@medusajs/admin-sdk"
import { CurrencyDollar } from "@medusajs/icons"
import { Button, Container, Heading, Tabs, Text, toast } from "@medusajs/ui"
import { useCallback, useEffect, useState } from "react"

import { api, Role } from "../../lib/salary/common"
import { MonthView } from "../../lib/salary/month"
import { FinanceView } from "../../lib/salary/finance"
import { MySalary } from "../../lib/salary/my"
import { Options, Settings, SettingsView } from "../../lib/salary/settings"

type Who = {
  owner: boolean
  can_claim: boolean
  employee: { id: string; name: string; role: Role } | null
  month: string
  staff_from?: string
  settings?: Settings
  me?: string
} & Partial<Options>

/**
 * «Зарплаты» (ТЗ, п. 9.1). Владелец — расчёт месяца и настройки; сотрудник — только «Моя зарплата».
 * Что показывать, решает сервер: чужие суммы сотруднику не отдаются.
 */
const SalaryPage = () => {
  const [who, setWho] = useState<Who | null>(null)
  const [error, setError] = useState<string | null>(null)
  const load = useCallback(() => {
    api<Who>("").then(setWho).catch((e) => setError(e.message))
  }, [])
  useEffect(load, [load])

  if (error) return <Container className="px-6 py-4"><Text className="text-ui-fg-error">{error}</Text></Container>
  if (!who) return <Container className="px-6 py-4"><Text className="text-ui-fg-subtle">Загрузка…</Text></Container>

  if (!who.owner) {
    return (
      <div className="flex flex-col gap-4">
        {who.can_claim && <Claim onDone={load} />}
        {who.employee ? <MySalary current={who.month} from={who.staff_from} /> : (
          <Container className="px-6 py-4">
            <Heading>Моя зарплата</Heading>
            <Text size="small" className="text-ui-fg-subtle">Ваша учётная запись пока не привязана к сотруднику. Попросите владельца выбрать её в настройках зарплат.</Text>
          </Container>
        )}
      </div>
    )
  }

  const settings = who.settings!
  const options: Options = { users: who.users ?? [], people: who.people ?? [], ms_channels: who.ms_channels ?? [], ms_error: who.ms_error ?? null }
  return (
    <div className="flex flex-col gap-4">
      <Container className="px-6 py-4">
        <Heading>Зарплаты</Heading>
        <Text size="small" className="text-ui-fg-subtle">Считаются сами: продажи — из МойСклада, смены — из «Смен». Суммы «на руки».</Text>
      </Container>
      <Tabs defaultValue={settings.employees.length ? "month" : "settings"}>
        <Tabs.List>
          <Tabs.Trigger value="month">Расчёт месяца</Tabs.Trigger>
          <Tabs.Trigger value="finance">Финансы</Tabs.Trigger>
          <Tabs.Trigger value="settings">Настройки</Tabs.Trigger>
          {who.employee && <Tabs.Trigger value="my">Моя зарплата</Tabs.Trigger>}
        </Tabs.List>
        <div className="mt-4">
          <Tabs.Content value="month"><MonthView current={who.month} settings={settings} /></Tabs.Content>
          <Tabs.Content value="finance"><FinanceView current={who.month} /></Tabs.Content>
          <Tabs.Content value="settings"><SettingsView settings={settings} options={options} me={who.me ?? ""} onSaved={load} /></Tabs.Content>
          {who.employee && <Tabs.Content value="my"><MySalary current={who.month} /></Tabs.Content>}
        </div>
      </Tabs>
    </div>
  )
}

/** Первый запуск: владельца ещё нет — открывший раздел назначает себя */
function Claim({ onDone }: { onDone: () => void }) {
  const [busy, setBusy] = useState(false)
  return (
    <Container className="flex flex-wrap items-center justify-between gap-3 px-6 py-4">
      <div>
        <Heading level="h2">Владелец раздела не назначен</Heading>
        <Text size="small" className="text-ui-fg-subtle">Владелец видит зарплаты всех сотрудников и настройки. Нажмите, только если это вы.</Text>
      </div>
      <Button size="small" isLoading={busy} onClick={async () => {
        if (!window.confirm("Назначить вашу учётную запись владельцем раздела «Зарплаты»?")) return
        setBusy(true)
        try { await api("/claim", {}); toast.success("Вы — владелец раздела"); onDone() } catch (e) { toast.error((e as Error).message) } finally { setBusy(false) }
      }}>Я владелец</Button>
    </Container>
  )
}

export const config = defineRouteConfig({ label: "Зарплаты", icon: CurrencyDollar, rank: 75 })

export default SalaryPage
