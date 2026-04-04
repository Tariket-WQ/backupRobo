import * as React from 'react'
import { SidebarInset, SidebarProvider } from '@/components/ui/sidebar'
import { BottomConsole } from './BottomConsole'
import { LauncherTabs } from './LauncherTabs'
import { LauncherSidebar } from './Sidebar'

type LauncherShellProps = {
  shellRef: React.Ref<HTMLDivElement>
  sidebarRef: React.Ref<HTMLDivElement>
  tabsRef: React.Ref<HTMLElement>
  overlayRef: React.Ref<HTMLElement>
  activeTab: string
  setActiveTab: (id: string) => void
  onSidebarAction: (id: string) => void
  isGameTab: boolean
  gameSection: React.ReactNode
  overlaySection: React.ReactNode
  lastResult: string
}

export function LauncherShell({
  shellRef,
  sidebarRef,
  tabsRef,
  overlayRef,
  activeTab,
  setActiveTab,
  onSidebarAction,
  isGameTab,
  gameSection,
  overlaySection,
  lastResult,
}: LauncherShellProps) {
  return (
    <SidebarProvider
      ref={shellRef}
      defaultOpen
      className="h-screen min-h-0 w-full overflow-hidden"
      style={
        {
          '--sidebar-width': '9.25rem',
          '--sidebar-width-icon': '3.25rem',
        } as React.CSSProperties
      }
    >
      <LauncherSidebar ref={sidebarRef} onSidebarAction={onSidebarAction} />
      <SidebarInset className="grid h-full min-h-0 min-w-0 grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden bg-background text-foreground">
        <LauncherTabs ref={tabsRef} activeTab={activeTab} setActiveTab={setActiveTab} />
        <div className="min-h-0 min-w-0 overflow-hidden">
          {isGameTab ? gameSection : overlaySection}
        </div>
        <BottomConsole lastResult={lastResult} />
      </SidebarInset>
    </SidebarProvider>
  )
}
