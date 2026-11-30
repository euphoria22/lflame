/** Вход в Medusa: получить токен покупателя (код на почту, обновление токена) */
const BACKEND = (process.env.MEDUSA_BACKEND_URL || "http://localhost:9000").replace(/\/+$/, "")

export async function authToken(path: string, init: { body?: unknown; token?: string }) {
  const res = await fetch(`${BACKEND}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...(init.token ? { authorization: `Bearer ${init.token}` } : {}) },
    body: init.body ? JSON.stringify(init.body) : undefined,
    cache: "no-store",
  })
  const data = (await res.json().catch(() => ({}))) as { token?: string; message?: string }
  if (!res.ok || !data.token) throw new Error(data.message ?? "Неверный или устаревший код")
  return data.token
}

export const hasActor = (token: string) => {
  try {
    const payload = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString()) as { actor_id?: string }
    return Boolean(payload.actor_id)
  } catch {
    return false
  }
}

/** Метка «менеджер в кабинете партнёра» (вход из админки): плашка сверху кабинета, стирается при выходе */
export const AS_COOKIE = "lf_b2b_as"
