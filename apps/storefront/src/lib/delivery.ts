/** Способы получения на витрине (совпадают с type.code способов доставки в Medusa). */
export type DeliveryKind = "pickup" | "omsk-courier" | "cdek-pvz" | "cdek-door" | "pochta"

export type CdekCity = { code: number; city: string; full_name: string }
export type CdekPoint = { code: string; name: string; address: string; full_address: string; work_time: string; postal_code: string; lat: number; lon: number }
export type PochtaOffice = { code: string; postal_code: string; address: string; lat: number; lon: number; work_time: string; type: string }
export type Quote = { amount: number; days_min: number; days_max: number; full_amount?: number; free?: boolean; note?: string }

/** Данные выбранной доставки, которые форма отправляет при оформлении. */
export type DeliveryChoice = {
  kind: DeliveryKind
  city?: string
  city_code?: number
  /** Регион из справочника СДЭК («Новосибирская обл.») — для адреса и статистики */
  region?: string
  pvz_code?: string
  pvz_address?: string
  postal_code?: string
  address?: string
}

export const PICKUP = {
  title: "Самовывоз из магазина",
  address: "Омск, ул. Партизанская, 5а/8",
  hours: "ежедневно с 12:00 до 21:00",
}

export function daysLabel(q: Quote): string {
  if (q.note) return q.note
  return q.days_min === q.days_max ? `${q.days_min} дн.` : `${q.days_min}–${q.days_max} дн.`
}

/** Что не так с выбором доставки и в каком поле это исправить: форма подсветит его и поставит туда курсор (ТЗ, п. 6.4). */
export type DeliveryField = "kind" | "city" | "pvz" | "address" | "postal_code"

export function checkDelivery(d: Partial<DeliveryChoice> | undefined): { field: DeliveryField; message: string } | null {
  if (!d?.kind) return { field: "kind", message: "Выберите способ получения" }
  if (d.kind === "pickup") return null
  if (d.kind === "omsk-courier") return d.address?.trim() ? null : { field: "address", message: "Укажите адрес в Омске: улицу, дом, квартиру" }
  if (d.kind === "pochta" ? !d.city?.trim() : !d.city_code) return { field: "city", message: "Начните вводить город и выберите его из подсказок" }
  if (d.kind === "cdek-pvz") return d.pvz_code ? null : { field: "pvz", message: "Выберите пункт выдачи на карте или в списке" }
  if (!d.address?.trim()) return { field: "address", message: "Укажите адрес: улицу, дом, квартиру" }
  if (d.kind === "pochta" && !/^\d{6}$/.test(d.postal_code ?? "")) return { field: "postal_code", message: "Укажите индекс: 6 цифр" }
  return null
}

/** Проверка выбора доставки (общая для формы и сервера). */
export const validateDelivery = (d: Partial<DeliveryChoice> | undefined): string | null => checkDelivery(d)?.message ?? null
