import * as React from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Separator } from '@/components/ui/separator'
import { cn } from '@/lib/utils'

type GameNavigationOverlayProps = {
  autoNavEnabled: boolean
  currentMapId: number | null
  autoNavTarget: string
  setAutoNavTarget: (v: string) => void
  handleAutoNavigationToggle: () => void
  handleAutoNavigationStop: () => void
  autoNavPlan: { state_update?: Record<string, unknown> } | null
  navigationState: { lastCommandResult?: unknown } | null
}

function MetaRow({ label, value, mono }: { label: string; value: React.ReactNode; mono?: boolean }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5 sm:flex-row sm:items-baseline sm:gap-2">
      <span className="shrink-0 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">{label}</span>
      <span className={cn('min-w-0 truncate text-xs text-foreground', mono && 'font-mono')}>{value}</span>
    </div>
  )
}

export function GameNavigationOverlay({
  autoNavEnabled,
  currentMapId,
  autoNavTarget,
  setAutoNavTarget,
  handleAutoNavigationToggle,
  handleAutoNavigationStop,
  autoNavPlan,
  navigationState,
}: GameNavigationOverlayProps) {
  const su = autoNavPlan?.state_update
  const nextMap = su && 'nextMapId' in su ? String(su.nextMapId ?? '-') : '-'
  const nextAction = su && 'nextAction' in su ? String(su.nextAction ?? '-') : '-'
  const refVal = su && 'ref' in su ? String(su.ref ?? '-') : '-'

  const commandText = navigationState?.lastCommandResult
    ? JSON.stringify(navigationState.lastCommandResult, null, 2)
    : 'Waiting for first navigation command...'

  const planText = autoNavPlan?.state_update
    ? JSON.stringify(autoNavPlan.state_update, null, 2)
    : 'Set a target map to start route execution.'

  return (
    <section className="pointer-events-none absolute right-4 top-4 z-10 w-[min(400px,calc(100vw-148px))]">
      <Card className="pointer-events-auto border-border bg-card/95 shadow-xl backdrop-blur-md">
        <CardHeader className="space-y-3 pb-4">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1">
              <p className="text-xs font-medium uppercase tracking-widest text-primary">Navigation</p>
              <CardTitle className="font-serif text-lg leading-tight tracking-tight">Route Executor</CardTitle>
              <CardDescription className="text-xs leading-snug">
                Automated map routing — target IDs from 1 to 32.
              </CardDescription>
            </div>
            <div className="flex shrink-0 flex-col items-end gap-1.5">
              <Badge variant="outline" className="border-primary/40 text-primary">
                Nav
              </Badge>
              <Badge variant={autoNavEnabled ? 'default' : 'muted'}>{autoNavEnabled ? 'Running' : 'Idle'}</Badge>
              <Badge variant="secondary" className="font-mono normal-case">
                Map {currentMapId ?? '?'}
              </Badge>
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-4 pt-0">
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault()
              handleAutoNavigationToggle()
            }}
          >
            <div className="space-y-2">
              <Label htmlFor="nav-target-map" className="text-xs uppercase tracking-wide text-muted-foreground">
                Target map ID
              </Label>
              <Input
                id="nav-target-map"
                value={autoNavTarget}
                onChange={(e) => setAutoNavTarget(e.target.value.replace(/[^\d]/g, ''))}
                placeholder="1–32"
                className="h-10 font-mono text-sm"
                inputMode="numeric"
              />
            </div>
            <div className="flex gap-2">
              <Button type="submit" className="flex-1 font-medium">
                {autoNavEnabled ? 'Update route' : 'Start nav'}
              </Button>
              <Button type="button" variant="secondary" className="flex-1 font-medium" onClick={handleAutoNavigationStop}>
                Stop nav
              </Button>
            </div>
          </form>

          <Separator />

          <div className="grid gap-2 rounded-lg border border-border/80 bg-muted/25 p-3 sm:grid-cols-2">
            <MetaRow label="Target" value={autoNavTarget || '-'} mono />
            <MetaRow label="Next map" value={nextMap} mono />
            <MetaRow label="Action" value={nextAction} mono />
            <MetaRow label="Ref" value={refVal} mono />
          </div>

          <div className="space-y-2">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Command result</p>
            <ScrollArea className="h-[100px] rounded-md border border-border bg-muted/30">
              <pre className="p-3 font-mono text-[11px] leading-relaxed text-foreground">{commandText}</pre>
            </ScrollArea>
          </div>

          <div className="space-y-2">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Route state</p>
            <ScrollArea className="h-[100px] rounded-md border border-border bg-muted/30">
              <pre className="p-3 font-mono text-[11px] leading-relaxed text-foreground">{planText}</pre>
            </ScrollArea>
          </div>
        </CardContent>
      </Card>
    </section>
  )
}
