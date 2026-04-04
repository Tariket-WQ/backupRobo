import * as React from 'react'
import { cn } from '@/lib/utils'
import { TABS } from '@/constants/launcherUi'

type LauncherTabsProps = {
  activeTab: string
  setActiveTab: (id: string) => void
}

export const LauncherTabs = React.forwardRef<HTMLElement, LauncherTabsProps>(function LauncherTabs(
  { activeTab, setActiveTab },
  ref,
) {
  return (
    <header
      ref={ref}
      className="flex min-h-9 shrink-0 items-stretch gap-0 overflow-hidden border-b border-border border-t-0 bg-muted/50"
    >
      {TABS.map((tab) => (
        <button
          key={tab.id}
          type="button"
          onClick={() => setActiveTab(tab.id)}
          className={cn(
            'min-h-9 flex-1 border-r border-border px-2 text-[13px] leading-none transition-colors last:border-r-0',
            activeTab === tab.id
              ? 'bg-card/80 font-medium text-primary'
              : 'bg-transparent text-muted-foreground hover:bg-muted/70 hover:text-foreground',
          )}
        >
          {tab.label}
        </button>
      ))}
    </header>
  )
})
