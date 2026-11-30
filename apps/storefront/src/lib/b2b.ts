import "server-only"

import type { B2bConfig, B2bDrop, B2bItem, B2bOrder, B2bPartner, B2bProduct } from "./b2b-types"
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

export async function b2bDrop(): Promise<B2bDrop | null> {
  const token = await getAuthToken()
  if (!token) return null
  return storeFetch<B2bDrop>("/store/wholesale/drop", { token }).catch(() => null)
}
