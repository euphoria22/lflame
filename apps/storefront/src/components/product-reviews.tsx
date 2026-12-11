import type { Fit, Review, Reviews } from "@/lib/reviews"

import { ReviewForm } from "./review-form"
import { Stars } from "./stars"

/** Отзывы на странице товара (ТЗ, п. 9.9): итог, «как сидит размер», список и форма. Всё в HTML — для поисковиков. */

const FIT: Record<Fit, string> = { small: "Маломерит", ok: "В размер", big: "Большемерит" }
const SHOWN = 4

export const reviewsWord = (n: number) => {
  const a = n % 10, b = n % 100
  return a === 1 && b !== 11 ? "отзыв" : a >= 2 && a <= 4 && (b < 12 || b > 14) ? "отзыва" : "отзывов"
}
const avg = (n: number) => n.toFixed(1).replace(".", ",")
const date = (iso: string) => new Date(iso).toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Omsk" })

export function ProductReviews({ productId, data }: { productId: string; data: Reviews }) {
  const { summary: s, reviews } = data
  const fitTotal = s.fit.small + s.fit.ok + s.fit.big
  const fitTop = fitTotal ? (Object.entries(s.fit) as [Fit, number][]).sort((a, b) => b[1] - a[1])[0][0] : null
  return (
    <section id="reviews" aria-labelledby="reviews-title" className="scroll-mt-24 border-t border-line px-4 py-10 md:px-8 md:py-14">
      <div className="grid gap-8 md:grid-cols-[280px_1fr] md:gap-14 lg:grid-cols-[320px_1fr]">
        <div>
          <h2 id="reviews-title" className="text-[20px] tracking-tight md:text-[24px]">
            Отзывы{s.count ? <span className="text-muted"> {s.count}</span> : null}
          </h2>
          {s.count > 0 ? (
            <>
              <div className="mt-4 flex items-center gap-3">
                <span className="text-[40px] leading-none tracking-tight">{avg(s.average)}</span>
                <div>
                  <Stars value={s.average} />
                  <p className="mt-1 text-[12px] text-muted">{s.count} {reviewsWord(s.count)}</p>
                </div>
              </div>
              <ul className="mt-5 space-y-1.5" aria-label="Сколько каких оценок">
                {([5, 4, 3, 2, 1] as const).map((n) => (
                  <li key={n} className="flex items-center gap-2 text-[12px] text-muted">
                    <span className="w-3 text-right">{n}</span>
                    <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface">
                      <span className="block h-full rounded-full bg-foreground" style={{ width: `${(s.stars[n] / s.count) * 100}%` }} />
                    </span>
                    <span className="w-6 text-right tabular-nums">{s.stars[n]}</span>
                  </li>
                ))}
              </ul>
              {fitTop && (
                <div className="mt-6">
                  <p className="text-[13px]">Размер: <b className="font-medium">{FIT[fitTop].toLowerCase()}</b></p>
                  <div className="mt-2 grid grid-cols-3 gap-1">
                    {(["small", "ok", "big"] as const).map((f) => (
                      <div key={f}>
                        <span className={`block h-1.5 rounded-full ${f === fitTop ? "bg-foreground" : "bg-surface"}`} />
                        <span className={`mt-1 block text-[11px] ${f === fitTop ? "text-foreground" : "text-muted"}`}>{FIT[f]}</span>
                      </div>
                    ))}
                  </div>
                  <p className="mt-1 text-[11px] text-muted">по {fitTotal} {reviewsWord(fitTotal)}</p>
                </div>
              )}
            </>
          ) : (
            <p className="mt-3 text-[13px] leading-relaxed text-muted">Пока никто не написал. Носили эту вещь? Расскажите, как она сидит — это поможет другим с размером.</p>
          )}
          <div className="mt-6">
            <ReviewForm productId={productId} />
          </div>
        </div>

        {reviews.length > 0 && (
          <div>
            <ul className="divide-y divide-line border-y border-line">
              {reviews.slice(0, SHOWN).map((r) => <Item key={r.id} r={r} />)}
            </ul>
            {reviews.length > SHOWN && (
              <details className="group">
                <summary className="mt-4 inline-flex h-11 cursor-pointer items-center rounded-full border border-line px-5 text-[13px] group-open:hidden">
                  Показать ещё {reviews.length - SHOWN}
                </summary>
                <ul className="divide-y divide-line border-b border-line">
                  {reviews.slice(SHOWN).map((r) => <Item key={r.id} r={r} />)}
                </ul>
              </details>
            )}
          </div>
        )}
      </div>
    </section>
  )
}

function Item({ r }: { r: Review }) {
  return (
    <li className="py-5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Stars value={r.rating} className="size-3.5" />
        <span className="text-[13px] font-medium">{r.name}</span>
        <time dateTime={r.created_at} className="text-[12px] text-muted">{date(r.created_at)}</time>
      </div>
      {(r.verified || r.size_fit) && (
        <div className="mt-2 flex flex-wrap gap-1.5 text-[11px]">
          {r.verified && <span className="rounded-full bg-surface px-2.5 py-1">Купил(а) на сайте</span>}
          {r.size_fit && <span className="rounded-full bg-surface px-2.5 py-1">Размер: {FIT[r.size_fit].toLowerCase()}</span>}
        </div>
      )}
      <p className="mt-2 whitespace-pre-line break-words text-[14px] leading-relaxed">{r.text}</p>
      {r.reply && (
        <div className="mt-3 rounded-xl bg-surface px-4 py-3">
          <p className="text-[12px] font-medium">Ответ магазина</p>
          <p className="mt-1 whitespace-pre-line text-[13px] leading-relaxed">{r.reply}</p>
        </div>
      )}
    </li>
  )
}
