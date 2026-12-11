/** Ответы API «Главной» (src/api/admin/home) */

export type Check = { id: string; label: string; hint: string; message?: boolean; done_by: string | null; done_at: string | null }
export type Task = {
  id: string; kind: "stock_out" | "stock_back" | "recurring" | "manual"; date: string; title: string; note: string | null
  assignee: string | null; assignee_name: string | null; checks: Check[]; data: Record<string, unknown> | null
  status: "open" | "done" | "canceled"; done_by: string | null; done_at: string | null; created_at: string | null
}
export type StockData = { product_id: string; handle: string; product_title: string; thumbnail: string | null; sizes: string[]; left: string[]; whole: boolean; text: string }
export type HomeOrder = {
  id: string; number: number; created_at: string; customer: string; city: string; delivery: string
  items: { title: string; size: string; qty: number; preorder: boolean }[]; days: number; status?: string
}
export type Person = { id: string; name: string }
export type CrewMember = { id: string; name: string; from: string; to: string; partial: boolean }
export type Note = { id: string; text: string; by: string; at: string }
export type Err = { error: string }

export type Home = {
  site_url: string
  me: { name: string; owner: boolean; person_id: string | null }
  today: string
  now: string
  shift: { today: CrewMember[]; tomorrow: CrewMember[]; i_work: boolean }
  announcement: { text: string; until: string | null; by: string; at: string } | null
  notes: Note[]
  people: Person[]
  tasks: { today: string; stock: Task[]; tasks: Task[]; overdue: Task[]; done: Task[] } | Err
  orders: { pack: HomeOrder[]; ship: HomeOrder[]; pickup: HomeOrder[]; preorder: HomeOrder[]; problems: HomeOrder[]; pickup_shop_days: number } | Err
  wholesale: { orders: { id: string; number: number; partner: string; kind: string; units: number; created_at: string }[]; partners: { id: string; company: string; city: string; created_at: string }[] } | Err
  restock: { total: number; rows: { variant_id: string; title: string; handle: string; size: string; count: number }[] } | Err
  reviews: { url: string; items: { id: number; name: string; text: string; date: string }[] } | Err
}

export type Plan = { month: string; total: number; plan: { amount: number; actual: number; done: boolean; bonus: number }; left: number; days_left: number; per_day: number; fetched_at: string | null }

export type Channel = { id: string; label: string; out: string; back: string; message: boolean }
export type Rule = { id: string; title: string; note: string; assignee: string | null; repeat: "daily" | "weekly" | "monthly" | "once"; weekdays: number[]; month_day: number; date: string; enabled: boolean }
export type Settings = { channels: Channel[]; rules: Rule[]; announcement: Home["announcement"] }

export type CalendarResp = {
  month: string; today: string; people: Person[]
  days: { date: string; shift: "w" | "o" | "?" | "." | null; crew: string[]; tasks: Task[] }[]
}
