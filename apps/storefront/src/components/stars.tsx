/** Звёзды оценки: округляем до половинки (4,3 → четыре с половиной), чтобы не было «огрызков» звезды */
export function Stars({ value, className = "size-4" }: { value: number; className?: string }) {
  return (
    <span className="inline-flex items-center gap-0.5" role="img" aria-label={`Оценка ${String(value).replace(".", ",")} из 5`}>
      {[0, 1, 2, 3, 4].map((i) => {
        const fill = Math.max(0, Math.min(1, Math.round(value * 2) / 2 - i))
        return (
          <span key={i} className={`relative inline-block ${className}`}>
            <Star className="absolute inset-0 size-full text-line" />
            <span className="absolute inset-0 overflow-hidden" style={{ width: `${fill * 100}%` }}>
              <Star className={`max-w-none text-foreground ${className}`} />
            </span>
          </span>
        )
      })}
    </span>
  )
}

export function Star({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M10 1.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8L10 14.9l-5.2 2.7 1-5.8L1.6 7.7l5.8-.8L10 1.6z" />
    </svg>
  )
}
