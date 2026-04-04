import * as React from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { ScrollArea } from '@/components/ui/scroll-area'

type Contact = { id: string; name: string }
type Stats = { updates: number; lastUpdateAt: string }

type RadarProps = {
  contacts: Contact[]
  stats: Stats
}

export default function Radar({ contacts, stats }: RadarProps) {
  const activeContacts = [...contacts].sort((a, b) => (a.name || '').localeCompare(b.name || ''))

  return (
    <Card className="border-border bg-card shadow-md">
      <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <p className="text-xs font-medium uppercase tracking-widest text-primary">Radar</p>
          <CardTitle className="font-serif text-xl">Entities</CardTitle>
        </div>
        <div className="text-right text-xs text-muted-foreground">
          <div>{activeContacts.length} entities</div>
          <div className="mt-1">Last sync {stats.lastUpdateAt || '--:--:--'}</div>
        </div>
      </CardHeader>
      <CardContent>
        <ScrollArea className="h-[min(400px,50vh)] rounded-md border border-border">
          <div className="min-w-[320px] p-2">
            <div className="grid grid-cols-[1fr_180px] gap-4 border-b border-border bg-muted/50 px-3 py-2 text-[11px] font-bold uppercase tracking-wide text-primary">
              <span>Display Name</span>
              <span>Object ID</span>
            </div>
            {activeContacts.length === 0 ? (
              <p className="p-4 text-sm text-muted-foreground">Waiting for `entity_snapshot` events...</p>
            ) : (
              activeContacts.map((entity) => (
                <div
                  key={entity.id}
                  className="grid grid-cols-1 gap-2 border-b border-border/60 px-3 py-2.5 text-sm last:border-0 sm:grid-cols-[1fr_180px] sm:items-center sm:gap-4"
                >
                  <span className="text-foreground">{entity.name || '(no name)'}</span>
                  <span className="font-mono text-muted-foreground sm:text-right">{entity.id}</span>
                </div>
              ))
            )}
          </div>
        </ScrollArea>
      </CardContent>
    </Card>
  )
}
