import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { TABS } from '@/constants/launcherUi'

type PlaceholderPanelProps = {
  activeTab: string
}

export function PlaceholderPanel({ activeTab }: PlaceholderPanelProps) {
  const label = TABS.find((tab) => tab.id === activeTab)?.label ?? activeTab

  return (
    <Card className="min-h-[84px] border-border bg-card/80 py-2 shadow-sm">
      <CardHeader className="space-y-2">
        <p className="text-xs font-medium uppercase tracking-widest text-primary">{label}</p>
        <CardTitle className="font-serif text-xl">Panel placeholder</CardTitle>
        <CardDescription>This section is ready for the next module. The game stays framed underneath.</CardDescription>
      </CardHeader>
    </Card>
  )
}
