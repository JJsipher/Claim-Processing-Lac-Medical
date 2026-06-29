type SalvationMarkProps = {
  className?: string
  compact?: boolean
}

export function SalvationMark({ className = '', compact = false }: SalvationMarkProps) {
  return (
    <div className={`inline-flex items-center gap-3 ${className}`.trim()}>
      <div className="relative flex h-11 w-11 items-center justify-center overflow-hidden rounded-[16px] border border-[rgba(23,43,77,0.08)] bg-[linear-gradient(180deg,#ffffff_0%,#eef4ff_100%)] shadow-[0_18px_30px_-24px_rgba(30,55,90,0.18)]">
        <span className="absolute left-[9px] top-[8px] h-6 w-[3px] rounded-full bg-[#22b8a5]" />
        <span className="absolute left-[16px] top-[11px] h-4 w-[3px] rounded-full bg-[#8eb5ff]" />
        <span className="absolute left-[23px] top-[14px] h-8 w-[3px] rounded-full bg-[#2f6fed]" />
      </div>

      <div className="min-w-0">
        <p className="text-[1.12rem] font-semibold tracking-[-0.045em] text-[var(--page-ink)]">
          Salvation
        </p>
        {!compact && (
          <p className="text-[0.7rem] font-semibold uppercase tracking-[0.24em] text-[var(--page-ink-soft)]">
            Claims Operations
          </p>
        )}
      </div>
    </div>
  )
}
