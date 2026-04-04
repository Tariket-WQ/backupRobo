import * as React from 'react'
import { useSidebar } from '@/components/ui/sidebar'

const SEGMENTS_PER_HALF = 10
const LOOP_MS = 22_000
/** Se medição falhar (pai rotacionado / Electron), ainda há deslize visível. */
const FALLBACK_HALF_PX = 720

function TickerHalf({ prefix }: { prefix: string }) {
  return (
    <>
      {Array.from({ length: SEGMENTS_PER_HALF }, (_, i) => (
        <React.Fragment key={`${prefix}-${i}`}>
          <span className="sidebar-marquee-txt whitespace-nowrap text-[9px] font-bold uppercase tracking-[0.15em] text-white">
            KRAKEN LAUNCHER
          </span>
          <span className="shrink-0 text-[9px] text-white/45" aria-hidden>
            ·
          </span>
        </React.Fragment>
      ))}
    </>
  )
}

function TickerTrack() {
  const ref = React.useRef<HTMLDivElement>(null)
  const rafRef = React.useRef<number | null>(null)
  const t0Ref = React.useRef<number | null>(null)
  const halfPxRef = React.useRef(FALLBACK_HALF_PX)

  const syncHalf = React.useCallback(() => {
    const el = ref.current
    if (!el) return

    const first = el.querySelector<HTMLElement>('[data-marquee-half="a"]')
    if (first && first.offsetWidth > 20) {
      halfPxRef.current = first.offsetWidth
      return
    }

    const sw = el.scrollWidth
    if (sw >= 40) {
      halfPxRef.current = sw / 2
      return
    }

    halfPxRef.current = FALLBACK_HALF_PX
  }, [])

  React.useLayoutEffect(() => {
    const el = ref.current
    if (!el) return undefined

    let alive = true

    const startLoop = () => {
      if (!alive) return
      syncHalf()
      t0Ref.current = null

      const step = (now: number) => {
        if (!alive) return
        if (t0Ref.current === null) t0Ref.current = now
        const elapsed = now - t0Ref.current
        const p = (elapsed % LOOP_MS) / LOOP_MS
        const x = -p * halfPxRef.current
        el.style.transform = `translate3d(${x}px, 0, 0)`
        rafRef.current = requestAnimationFrame(step)
      }

      if (rafRef.current != null) cancelAnimationFrame(rafRef.current)
      rafRef.current = requestAnimationFrame(step)
    }

    const ro = new ResizeObserver(() => {
      if (alive) syncHalf()
    })
    ro.observe(el)

    /* Duplo rAF: layout estável após rotação do pai (Electron). */
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (!alive) return
        syncHalf()
        startLoop()
      })
    })

    return () => {
      alive = false
      ro.disconnect()
      if (rafRef.current != null) cancelAnimationFrame(rafRef.current)
      el.style.transform = ''
    }
  }, [syncHalf])

  return (
    <div
      ref={ref}
      className="sidebar-marquee-track-h flex w-max shrink-0 flex-row flex-nowrap items-center"
    >
      <div data-marquee-half="a" className="flex shrink-0 flex-row flex-nowrap items-center gap-3">
        <TickerHalf prefix="a" />
      </div>
      <div data-marquee-half="b" className="flex shrink-0 flex-row flex-nowrap items-center gap-3">
        <TickerHalf prefix="b" />
      </div>
    </div>
  )
}

export function CollapsedSidebarMarquee() {
  const { state, isMobile } = useSidebar()

  if (isMobile || state !== 'collapsed') {
    return null
  }

  return (
    <div className="pointer-events-none relative min-h-0 min-w-0 flex-1 select-none py-1">
      <div className="sidebar-marquee-stage">
        <div className="sidebar-marquee-rotated">
          <TickerTrack />
        </div>
      </div>
    </div>
  )
}
