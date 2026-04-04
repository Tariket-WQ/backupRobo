import * as React from 'react'
import { ACTION_GROUPS } from '@/constants/launcherUi'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Separator } from '@/components/ui/separator'
import { cn } from '@/lib/utils'

type ActionDef = {
  id: string
  label: string
  method: string
  args: unknown[]
  repeatMs?: number
}

type ConsoleEntry = {
  id: string
  level: number
  message: string
  ts: string
  isFlashSignal: boolean
}

type BotPanelProps = {
  status: string
  currentUrl: string
  busyAction: string
  activeRepeats: Record<string, boolean>
  executeAction: (action: ActionDef) => void
  formatArgs: (args: unknown[]) => string
  customMethod: string
  setCustomMethod: (v: string) => void
  customArgs: string
  setCustomArgs: (v: string) => void
  handleCustomSubmit: (e: React.FormEvent) => void
  visibleConsoleEntries: ConsoleEntry[]
  consoleFilter: string
  setConsoleFilter: (v: string) => void
  clearConsoleEntries: () => void
}

export function BotPanel({
  status,
  currentUrl,
  busyAction,
  activeRepeats,
  executeAction,
  formatArgs,
  customMethod,
  setCustomMethod,
  customArgs,
  setCustomArgs,
  handleCustomSubmit,
  visibleConsoleEntries,
  consoleFilter,
  setConsoleFilter,
  clearConsoleEntries,
}: BotPanelProps) {
  const flashSignalCount = visibleConsoleEntries.filter((e) => e.isFlashSignal).length

  return (
    <Card className="border-border bg-card shadow-md">
      <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <p className="text-xs font-medium uppercase tracking-widest text-primary">Bot Panel</p>
          <CardTitle className="font-serif text-xl">Internal action shortcuts</CardTitle>
        </div>
        <div className="text-right text-xs text-muted-foreground">
          <div>{status}</div>
          <div className="mt-1 max-w-md truncate font-mono">{currentUrl}</div>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-3 lg:grid-cols-3">
          {ACTION_GROUPS.map((group) => (
            <Card key={group.title} className="border-border bg-secondary/20">
              <CardHeader className="space-y-1 p-3 pb-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-foreground">{group.title}</span>
                  <span className="text-muted-foreground">{group.actions.length} actions</span>
                </div>
              </CardHeader>
              <CardContent className="grid gap-2 p-3 pt-0">
                {group.actions.map((action) => (
                  <Button
                    key={action.id}
                    type="button"
                    variant="secondary"
                    disabled={busyAction === action.id}
                    className="h-auto min-h-10 flex-col items-stretch gap-0.5 py-2 text-left font-normal"
                    onClick={() => executeAction(action as ActionDef)}
                  >
                    <span className="text-sm">{activeRepeats[action.id] ? `${action.label} ON` : action.label}</span>
                    <span className="text-[11px] text-muted-foreground">
                      {action.method}
                      {formatArgs(action.args)}
                    </span>
                  </Button>
                ))}
              </CardContent>
            </Card>
          ))}
        </div>

        <form onSubmit={handleCustomSubmit} className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
          <Input value={customMethod} onChange={(e) => setCustomMethod(e.target.value)} placeholder="Method" />
          <Input
            value={customArgs}
            onChange={(e) => setCustomArgs(e.target.value)}
            placeholder="Args: [1] or 1, true"
          />
          <Button type="submit" className="sm:min-w-[120px]">
            Execute
          </Button>
        </form>

        <Separator />

        <Card className="border-border bg-secondary/15">
          <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <p className="text-xs font-medium uppercase tracking-widest text-primary">Flash / Browser Logs</p>
              <CardTitle className="font-serif text-lg">Live console list</CardTitle>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <span>{visibleConsoleEntries.length} visibles</span>
              <span>{flashSignalCount} tipo `ipsc:`</span>
              <Button type="button" variant="outline" size="sm" onClick={clearConsoleEntries}>
                Clear
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-2">
            <Input
              value={consoleFilter}
              onChange={(e) => setConsoleFilter(e.target.value)}
              placeholder="Filter logs by text, event, player name, map id..."
            />
            <ScrollArea className="h-[260px] rounded-md border border-border">
              <div className="p-2">
                {visibleConsoleEntries.length === 0 ? (
                  <p className="p-4 text-sm text-muted-foreground">
                    {consoleFilter
                      ? 'No log entries match the current filter.'
                      : 'Waiting for browser console messages from the page or the SWF...'}
                  </p>
                ) : (
                  visibleConsoleEntries.map((entry) => (
                    <article
                      key={entry.id}
                      className={cn(
                        'border-b border-border/60 py-2 text-sm last:border-0',
                        entry.isFlashSignal && 'rounded bg-primary/15 px-2',
                      )}
                    >
                      <div className="mb-1 flex flex-wrap gap-2 text-[10px] uppercase text-muted-foreground">
                        <span>{entry.ts}</span>
                        <span>level {entry.level}</span>
                        <span>{entry.isFlashSignal ? 'SWF signal' : 'browser log'}</span>
                      </div>
                      <code className="block break-all font-mono text-xs text-foreground">{entry.message}</code>
                    </article>
                  ))
                )}
              </div>
            </ScrollArea>
          </CardContent>
        </Card>
      </CardContent>
    </Card>
  )
}
