import { defineRouteConfig } from "@medusajs/admin-sdk"
import { BuildingStorefront } from "@medusajs/icons"
import { Tabbed } from "../../lib/tabbed"
import MerchPage from "../merch/page"

/**
 * «Шоурум» — магазин в Омске: план зала, выкладка, задания с фотоотчётом (мерчендайзинг).
 * Раньше здесь была страница с двумя кнопками; график смен теперь в «Команде» (ТЗ, п. 9.8)
 */
const ShowroomPage = () => <Tabbed tabs={[{ id: "merch", label: "Выкладка", page: MerchPage, section: "merch" }]} />

export const config = defineRouteConfig({ label: "Шоурум", icon: BuildingStorefront, rank: 80 })

export default ShowroomPage
