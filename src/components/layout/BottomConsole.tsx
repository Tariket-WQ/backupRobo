type BottomConsoleProps = {
  lastResult: string
}

export function BottomConsole({ lastResult }: BottomConsoleProps) {
  return (
    <section className="relative z-10 flex min-h-[22px] shrink-0 items-center border-t border-border bg-card px-3 py-0.5 text-xs">
      <div className="flex min-w-0 max-w-[42%] items-center gap-2 sm:max-w-[48%]">
        <span className="shrink-0 font-medium uppercase tracking-wide text-muted-foreground">Last result</span>
        <span className="min-w-0 truncate font-mono text-[11px] text-foreground">{lastResult}</span>
      </div>
      <p className="pointer-events-none absolute left-1/2 top-1/2 z-[1] w-full max-w-[90%] -translate-x-1/2 -translate-y-1/2 text-center text-[10px] tracking-wide text-zinc-300">
        developed by: HenrikoT & NewAge
      </p>
    </section>
  )
}
