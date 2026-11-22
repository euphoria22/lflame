/** Оптовый кабинет: типы данных (общие для сервера и браузера) */
export type B2bPartner = { company: string; inn: string | null; contact_name: string; phone: string; city: string; email: string; status: "pending" | "approved" | "rejected" | "blocked" }
export type B2bConfig = { transfer_pct: number; min_order: number }
export type B2bSize = { variant_id: string; size: string; sku: string | null; stock: number; retail: number; compare_at: number | null; cash: number; transfer: number }
export type B2bItem = {
  id: string; handle: string; title: string; brand: { handle: string; name: string } | null; category: { handle: string; name: string } | null
  gender: string; color_name: string | null; image: string | null; images_count: number; preorder: boolean; preorder_date: string | null; outlet: boolean
  created_at: string; retail: number; compare_at: number | null; cash: number; transfer: number; stock: number; sizes: B2bSize[]
}
export type B2bProduct = B2bItem & { images: string[]; description: string | null; specs: string | null }
export type B2bOrder = {
  id: string; number: number; status: string; status_label: string; payment: "cash" | "transfer"; payment_label: string
  comment: string | null; total: number; units: number; created_at: string; updated_at: string
  items: { title: string; brand: string | null; size: string | null; handle: string | null; image: string | null; qty: number; price: number; retail_price: number | null }[]
}
/** Строка корзины: цены — для подсказки, итог пересчитывает сервер */
export type B2bLine = { variant_id: string; handle: string; title: string; brand: string | null; size: string; image: string | null; qty: number; stock: number; preorder: boolean; cash: number; transfer: number; retail: number; old?: number | null }
/** Зачёркнутая цена: старая цена на сайте, если её нет — текущая розничная */
export const oldPrice = (x: { compare_at: number | null; retail: number }) => (x.compare_at && x.compare_at > x.retail ? x.compare_at : x.retail)
export type Pay = "cash" | "transfer"

export const rub = (n: number) => `${Math.round(n).toLocaleString("ru-RU")} ₽`
