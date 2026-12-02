import { redirect } from "next/navigation"
import { connection } from "next/server"

import { getAuthToken, storeFetch } from "@/lib/store-api"
import { b2bGate } from "../gate"


// Страница ждёт данные целиком (как остальные страницы кабинета)
export const instant = false

/** «Прайс» в кабинете: своя ссылка на прайс (та же секретная, что у фида) */
export default async function PricesPage() {
  await connection()
  const g = await b2bGate()
  if (!g.ok) return g.view
  const token = await getAuthToken()
  const d = token ? await storeFetch<{ token: string }>("/store/wholesale/pricelist", { token }).catch(() => null) : null
  if (!d) return <p className="py-24 text-center text-[14px] text-muted">Прайс не загрузился. Обновите страницу.</p>
  redirect(`/price/${d.token}`)
}
