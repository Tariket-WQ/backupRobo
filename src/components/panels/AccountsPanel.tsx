import * as React from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Separator } from '@/components/ui/separator'
import { cn } from '@/lib/utils'

export type SavedAccount = { id: string; username: string; password: string }

type AccountsPanelProps = {
  currentUrl: string
  accountsBusy: string
  savedAccounts: SavedAccount[]
  selectedAccountId: string | null
  setSelectedAccountId: (id: string) => void
  accountFormUser: string
  setAccountFormUser: (v: string) => void
  accountFormPass: string
  setAccountFormPass: (v: string) => void
  onAddAccount: (e: React.FormEvent) => void
  onDeleteAccount: (id: string) => void
  onLoginPlay: () => void
}

export function AccountsPanel({
  currentUrl,
  accountsBusy,
  savedAccounts,
  selectedAccountId,
  setSelectedAccountId,
  accountFormUser,
  setAccountFormUser,
  accountFormPass,
  setAccountFormPass,
  onAddAccount,
  onDeleteAccount,
  onLoginPlay,
}: AccountsPanelProps) {
  return (
    <Card className="border-border bg-card shadow-md">
      <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <p className="text-xs font-medium uppercase tracking-widest text-primary">Accounts</p>
          <CardTitle className="font-serif text-xl">Saved logins</CardTitle>
          <CardDescription>
            Saved as <code className="rounded bg-muted px-1 py-0.5 text-[11px]">launcher-accounts.ini</code>{' '}
            (AES-256-GCM; salt in{' '}
            <code className="rounded bg-muted px-1 py-0.5 text-[11px]">launcher-accounts.salt</code>).
          </CardDescription>
        </div>
        <div className="text-right text-xs text-muted-foreground">
          <div>{accountsBusy ? 'Running…' : 'Idle'}</div>
          <div className="mt-1 max-w-[280px] truncate font-mono">{currentUrl}</div>
        </div>
      </CardHeader>
      <CardContent className="grid gap-6 lg:grid-cols-[1fr_minmax(260px,340px)]">
        <div className="space-y-3">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span className="font-medium text-foreground">Saved accounts</span>
            <span>{savedAccounts.length} total</span>
          </div>
          <div className="max-h-[280px] space-y-2 overflow-y-auto rounded-md border border-border bg-secondary/20 p-2">
            {savedAccounts.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">No accounts yet. Add one on the right.</p>
            ) : (
              savedAccounts.map((a) => (
                <div
                  key={a.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => setSelectedAccountId(a.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      setSelectedAccountId(a.id)
                    }
                  }}
                  className={cn(
                    'flex items-center justify-between gap-2 rounded-md border p-2.5 text-left transition-colors',
                    selectedAccountId === a.id
                      ? 'border-primary/30 bg-primary/[0.08] shadow-sm'
                      : 'border-border bg-card hover:bg-muted/30',
                  )}
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium text-foreground">{a.username}</div>
                    <div className="font-mono text-[11px] text-muted-foreground">
                      {a.password ? '••••••••' : '(no password)'}
                    </div>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="shrink-0 text-xs"
                    onClick={(e) => {
                      e.stopPropagation()
                      onDeleteAccount(a.id)
                    }}
                  >
                    Remove
                  </Button>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="space-y-4">
          <form onSubmit={onAddAccount} className="space-y-3 rounded-lg border border-border bg-secondary/15 p-4">
            <p className="text-sm font-medium text-foreground">Add account</p>
            <div className="space-y-2">
              <Label htmlFor="acc-user">Username</Label>
              <Input
                id="acc-user"
                value={accountFormUser}
                onChange={(e) => setAccountFormUser(e.target.value)}
                placeholder="Username"
                autoComplete="off"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="acc-pass">Password</Label>
              <Input
                id="acc-pass"
                type="password"
                value={accountFormPass}
                onChange={(e) => setAccountFormPass(e.target.value)}
                placeholder="Password"
                autoComplete="off"
              />
            </div>
            <Button type="submit" className="w-full" disabled={!accountFormUser.trim()}>
              Save account
            </Button>
          </form>

          <Separator />

          <div className="space-y-2">
            <Button
              type="button"
              className="h-auto min-h-11 w-full flex-col gap-1 py-3"
              disabled={!selectedAccountId || Boolean(accountsBusy)}
              onClick={onLoginPlay}
            >
              <span>{accountsBusy === 'login' ? 'Login / Play…' : 'Log in + Play'}</span>
              <span className="text-[11px] font-normal text-primary-foreground/80">
                Submit login, then auto-click Play when the lobby appears
              </span>
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  )
}
