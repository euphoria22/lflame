import type { Fit, Review, ReviewSummary, Reviews } from "@/lib/reviews"

import { ChevronIcon } from "./icons"
import { ReviewForm } from "./review-form"
import { Star, Stars } from "./stars"

/** Отзывы в боковой колонке карточки товара (ТЗ, п. 9.9): итог, «как сидит размер», список и форма. Всё в HTML — для поисковиков. */

const FIT: Record<Fit, string> = { small: "Маломерит", ok: "Соответствует размеру", big: "Большемерит" }
const SHOWN = 3

export const reviewsWord = (n: number) => {
  const a = n % 10, b = n % 100
  return a === 1 && b !== 11 ? "отзыв" : a >= 2 && a <= 4 && (b < 12 || b > 14) ? "отзыва" : "отзывов"
}
const avg = (n: number) => n.toFixed(1).replace(".", ",")
const date = (iso: string) => new Date(iso).toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Omsk" }).replace(/\s?г\.$/, "")
/** Полоски «сколько каких оценок» — когда отзывов достаточно, иначе это пустые нули */
const BARS_FROM = 5

/** Метка у выбора размера: «Соответствует размеру» / «Маломерит» / «Большемерит» — только если мнение покупателей явное (одно преобладает) */
export type FitHint = { label: string; title: string }
export function fitHint(s: ReviewSummary): FitHint | null {
  const list = (Object.entries(s.fit) as [Fit, number][]).sort((a, b) => b[1] - a[1])
  const total = list.reduce((n, [, c]) => n + c, 0)
  if (total < 2 || list[0][1] === list[1][1]) return null
  const advice = { small: "лучше взять на размер больше", ok: "соответствует размеру", big: "можно взять на размер меньше" }[list[0][0]]
  return { label: FIT[list[0][0]], title: `По ${total} ${total % 10 === 1 && total % 100 !== 11 ? "отзыву" : "отзывам"}: ${advice}` }
}

export function ProductReviews({ productId, data }: { productId: string; data: Reviews }) {
  const { summary: s, reviews } = data
  const fitTotal = s.fit.small + s.fit.ok + s.fit.big
  const fitTop = fitTotal ? (Object.entries(s.fit) as [Fit, number][]).sort((a, b) => b[1] - a[1])[0][0] : null
  // Пункт в боковой колонке карточки, как «Описание» и «Характеристики»; содержимое всё равно в HTML — для поисковиков
  return (
    <details id="reviews" className="group scroll-mt-24 py-4">
      <summary className="flex cursor-pointer items-center justify-between gap-3 text-[13px]">
        <span>Отзывы{s.count > 0 ? <span className="text-muted"> ({s.count})</span> : <span className="text-muted"> — пока нет</span>}</span>
        {s.count > 0 && (
          <span className="ml-auto inline-flex items-center gap-1 tabular-nums"><Star className="size-3.5" />{avg(s.average)}</span>
        )}
        <ChevronIcon className="size-4 shrink-0 transition-transform group-open:rotate-180" />
      </summary>

      <div className="mt-4">
        {s.count > 0 ? (
          <div className="grid grid-cols-[auto_1fr] items-center gap-x-5">
            <div>
              <span className="block text-[36px] leading-none tracking-tight">{avg(s.average)}</span>
              <span className="mt-1 block text-[12px] text-muted">{s.count} {reviewsWord(s.count)}</span>
            </div>
            {s.count >= BARS_FROM ? <ul className="space-y-1" aria-label="Сколько каких оценок">
              {([5, 4, 3, 2, 1] as const).map((n) => (
                <li key={n} className="flex items-center gap-2 text-[11px] text-muted">
                  <span className="w-2.5 text-right">{n}</span>
                  <span className="h-1 flex-1 overflow-hidden rounded-full bg-surface">
                    <span className="block h-full rounded-full bg-foreground" style={{ width: `${(s.stars[n] / s.count) * 100}%` }} />
                  </span>
                  <span className="w-5 text-right tabular-nums">{s.stars[n]}</span>
                </li>
              ))}
            </ul> : <Stars value={s.average} />}
          </div>
        ) : (
          <p className="text-[13px] leading-relaxed text-muted">Носили эту вещь? Расскажите, как она сидит — это поможет другим с размером.</p>
        )}

        {fitTop && (
          <div className="mt-5">
            <p className="text-[13px]"><b className="font-medium">{FIT[fitTop]}</b> <span className="text-[11px] text-muted">· по {fitTotal} {fitTotal % 10 === 1 && fitTotal % 100 !== 11 ? "отзыву" : "отзывам"}</span></p>
            <div className="mt-2 grid grid-cols-3 gap-1">
              {(["small", "ok", "big"] as const).map((f) => (
                <div key={f}>
                  <span className={`block h-1 rounded-full ${f === fitTop ? "bg-foreground" : "bg-surface"}`} />
                  <span className={`mt-1 block text-[11px] ${f === fitTop ? "text-foreground" : "text-muted"}`}>{FIT[f]}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {reviews.length > 0 && (
          <>
            <ul className="mt-4 divide-y divide-line border-t border-line">
              {reviews.slice(0, SHOWN).map((r) => <Item key={r.id} r={r} />)}
            </ul>
            {reviews.length > SHOWN && (
              <details className="group/more">
                <summary className="mb-2 inline-flex h-10 cursor-pointer items-center rounded-full border border-line px-5 text-[13px] group-open/more:hidden">
                  Показать ещё {reviews.length - SHOWN}
                </summary>
                <ul className="divide-y divide-line border-t border-line">
                  {reviews.slice(SHOWN).map((r) => <Item key={r.id} r={r} />)}
                </ul>
              </details>
            )}
          </>
        )}

        <div className="mt-4">
          <ReviewForm productId={productId} />
        </div>
      </div>
    </details>
  )
}

function Item({ r }: { r: Review }) {
  return (
    <li className="py-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Stars value={r.rating} className="size-3.5" />
        <span className="text-[13px] font-medium">{r.name}</span>
        <time dateTime={r.created_at} className="text-[12px] text-muted">{date(r.created_at)}</time>
      </div>
      {(r.verified || r.size_fit) && (
        <div className="mt-2 flex flex-wrap gap-1.5 text-[11px]">
          {r.verified && <span className="rounded-full bg-surface px-2.5 py-1">Покупка подтверждена</span>}
          {r.size_fit && <span className="rounded-full bg-surface px-2.5 py-1">{FIT[r.size_fit]}</span>}
        </div>
      )}
      <p className="mt-2 whitespace-pre-line break-words text-[13px] leading-relaxed">{r.text}</p>
      {r.reply && (
        <div className="mt-3 rounded-xl bg-surface px-4 py-3">
          <p className="text-[12px] font-medium">Ответ магазина</p>
          <p className="mt-1 whitespace-pre-line text-[13px] leading-relaxed">{r.reply}</p>
        </div>
      )}
    </li>
  )
}
