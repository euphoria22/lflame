"use client"

/** «★ 4,5 · 4 отзыва» под названием: раскрывает пункт «Отзывы» в колонке и прокручивает к нему */
export function ReviewsLink({ children }: { children: React.ReactNode }) {
  return (
    <a href="#reviews" className="mt-2 inline-flex items-center gap-2 text-[12px] text-muted hover:text-foreground"
      onClick={(e) => {
        const d = document.getElementById("reviews") as HTMLDetailsElement | null
        if (!d) return
        e.preventDefault()
        d.open = true
        d.scrollIntoView({ behavior: "smooth", block: "start" })
      }}>
      {children}
    </a>
  )
}
