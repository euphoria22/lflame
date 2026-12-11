import "server-only"

import type { B2bConfig, B2bDrop, B2bFound, B2bItem, B2bMoneyPage, B2bOrder, B2bPartner, B2bProduct, B2bTeam } from "./b2b-types"
import { getAuthToken, storeFetch } from "./store-api"

export * from "./b2b-types"

/** Кто вошёл в оптовый кабинет: null — не вошёл; partner null — анкеты ещё нет */
export async function b2bMe(): Promise<{ email: string; partner: B2bPartner | null; config: B2bConfig } | null> {
  const token = await getAuthToken()
  if (!token) return null
  return storeFetch<{ email: string; partner: B2bPartner | null; config: B2bConfig }>("/store/wholesale/me", { token }).catch(() => null)
}

export async function b2bCatalog(): Promise<{ items: B2bItem[]; config: B2bConfig } | null> {
  const token = await getAuthToken()
  if (!token) return null
  return storeFetch<{ items: B2bItem[]; config: B2bConfig }>("/store/wholesale/catalog", { token }).catch(() => null)
}

export async function b2bProduct(handle: string): Promise<{ product: B2bProduct; config: B2bConfig } | null> {
  const token = await getAuthToken()
  if (!token) return null
  return storeFetch<{ product: B2bProduct; config: B2bConfig }>(`/store/wholesale/products/${encodeURIComponent(handle)}`, { token }).catch(() => null)
}

export async function b2bOrders(): Promise<B2bOrder[] | null> {
  const token = await getAuthToken()
  if (!token) return null
  return storeFetch<{ orders: B2bOrder[] }>("/store/wholesale/orders", { token }).then((d) => d.orders).catch(() => null)
}

/** Дроп-заказы с поиском: q, month (ГГГГ-ММ), status, limit; found — итоги по найденному и месяцы для фильтра */
export async function b2bDropOrders(f: { q?: string; month?: string; status?: string; limit?: number }): Promise<{ orders: B2bOrder[]; found: B2bFound } | null> {
  const token = await getAuthToken()
  if (!token) return null
  const qs = new URLSearchParams({ kind: "dropship", limit: String(f.limit ?? 30) })
  if (f.q) qs.set("q", f.q)
  if (f.month) qs.set("month", f.month)
  if (f.status) qs.set("status", f.status)
  return storeFetch<{ orders: B2bOrder[]; found: B2bFound }>(`/store/wholesale/orders?${qs}`, { token }).catch(() => null)
}

export async function b2bDrop(): Promise<B2bDrop | null> {
  const token = await getAuthToken()
  if (!token) return null
  return storeFetch<B2bDrop>("/store/wholesale/drop", { token }).catch(() => null)
}

export async function b2bMoney(): Promise<B2bMoneyPage | null> {
  const token = await getAuthToken()
  if (!token) return null
  return storeFetch<B2bMoneyPage>("/store/wholesale/money", { token }).catch(() => null)
}

export async function b2bTeam(): Promise<B2bTeam | null> {
  const token = await getAuthToken()
  if (!token) return null
  return storeFetch<B2bTeam>("/store/wholesale/team", { token }).catch(() => null)
}
