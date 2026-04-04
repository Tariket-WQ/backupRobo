import * as React from 'react'
import {
  Sidebar,
  SidebarContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarSeparator,
  SidebarTrigger,
} from '@/components/ui/sidebar'
import { SIDEBAR_ACTIONS } from '@/constants/launcherUi'
import { CollapsedSidebarMarquee } from './CollapsedSidebarMarquee'

const LETTER_SLOTS = ['A', 'B', 'C', 'D', 'E', 'F', 'G']

type SidebarProps = {
  onSidebarAction: (id: string) => void
}

export const LauncherSidebar = React.forwardRef<HTMLDivElement, SidebarProps>(
  function LauncherSidebar({ onSidebarAction }, ref) {
    return (
      <Sidebar
        ref={ref}
        collapsible="icon"
        className="border-r-0 shadow-none [&_[data-sidebar=sidebar]]:min-h-0 [&_[data-sidebar=sidebar]]:border-r [&_[data-sidebar=sidebar]]:border-sidebar-border/50"
      >
        <SidebarHeader className="gap-2 border-b border-sidebar-border/50 p-2 group-data-[collapsible=icon]:border-b-0 group-data-[collapsible=icon]:pb-1">
          <div className="flex flex-col items-center gap-2 group-data-[collapsible=icon]:gap-1.5">
            <img
              src={`${import.meta.env.BASE_URL}logokrakenlauncher.png`}
              alt="Kraken Launcher"
              className="h-[4.25rem] w-[4.25rem] shrink-0 object-contain object-center transition-[width,height] duration-200 group-data-[collapsible=icon]:h-8 group-data-[collapsible=icon]:w-8"
            />
            <SidebarTrigger
              variant="ghost"
              className="h-8 w-full max-w-[7.5rem] border-0 bg-transparent text-sidebar-foreground shadow-none hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-sidebar-ring group-data-[collapsible=icon]:max-w-none"
            />
          </div>
        </SidebarHeader>
        <SidebarContent className="gap-0 px-1 py-2 group-data-[collapsible=icon]:hidden">
          <SidebarMenu className="gap-1">
            {SIDEBAR_ACTIONS.map((action) => (
              <SidebarMenuItem key={action.id}>
                <SidebarMenuButton
                  size="sm"
                  tooltip={action.label}
                  className="h-auto min-h-8 appearance-none justify-center border-0 bg-sidebar-accent/35 px-1.5 py-1.5 text-center text-[10px] font-normal leading-tight text-sidebar-foreground shadow-none hover:bg-sidebar-accent hover:text-sidebar-accent-foreground active:bg-sidebar-accent"
                  onClick={() => onSidebarAction(action.id)}
                >
                  <span className="w-full whitespace-normal text-balance [word-break:break-word]">
                    {action.label}
                  </span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            ))}
          </SidebarMenu>
          <SidebarSeparator className="my-2 bg-sidebar-border/60" />
          <SidebarMenu className="gap-1.5 group-data-[collapsible=icon]:items-center">
            {LETTER_SLOTS.map((item) => (
              <SidebarMenuItem key={item} className="flex justify-center group-data-[collapsible=icon]:w-full">
                <SidebarMenuButton
                  size="sm"
                  tooltip={`${item}`}
                  className="h-9 w-9 min-w-[2.25rem] appearance-none justify-center border-0 bg-sidebar-accent/20 p-0 text-xs font-medium text-sidebar-foreground/70 shadow-none hover:bg-sidebar-accent/50 hover:text-sidebar-foreground disabled:pointer-events-none disabled:opacity-55"
                  disabled
                >
                  <span>{item}</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            ))}
          </SidebarMenu>
        </SidebarContent>
        <CollapsedSidebarMarquee />
      </Sidebar>
    )
  },
)
