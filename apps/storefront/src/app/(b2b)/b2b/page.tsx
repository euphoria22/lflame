import { connection } from "next/server"

import { B2bCatalog } from "@/components/b2b/catalog"
import { b2bCatalog } from "@/lib/b2b"
import { b2bGate } from "./gate"

export const instant = false

export default async function B2bHome() {
  await connection()
  const g = await b2bGate()
  if (!g.ok) return g.view
  const data = await b2bCatalog()
  if (!data) return <p className="py-24 text-center text-[14px] text-muted">Каталог не загрузился. Обновите страницу.</p>
  return <B2bCatalog items={data.items} config={data.config} />
}
