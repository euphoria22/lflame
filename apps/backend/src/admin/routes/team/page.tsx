import { defineRouteConfig } from "@medusajs/admin-sdk"
import { Users } from "@medusajs/icons"
import { Tabbed } from "../../lib/tabbed"
import AccessPage from "../access/page"
import SalaryPage from "../salary/page"
import ShiftsPage from "../shifts/page"

/**
 * «Команда» (ТЗ, п. 9.8): всё про сотрудников — график смен, зарплаты, права в админке и журнал действий.
 * Сотрудник видит график и свою зарплату; права — только владелец.
 */
const TeamPage = () => (
  <Tabbed tabs={[
    { id: "shifts", label: "График смен", page: ShiftsPage, section: "shifts" },
    { id: "salary", label: "Зарплаты", page: SalaryPage },
    { id: "access", label: "Права и журнал действий", page: AccessPage, owner: true },
  ]} />
)

export const config = defineRouteConfig({ label: "Команда", icon: Users, rank: 75 })

export default TeamPage
