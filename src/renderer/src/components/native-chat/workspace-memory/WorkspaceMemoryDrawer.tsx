import { useState } from 'react'
import { AlertTriangle, Brain, Loader2, RefreshCw, Sparkles, Trash2 } from 'lucide-react'
import { countWorkspaceMemoryLines } from '../../../../../shared/workspace-memory/workspace-memory-diff'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle
} from '@/components/ui/sheet'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { useTranslate } from '@/i18n/use-translate'
import { useWorkspaceMemoryDrawerController } from './use-workspace-memory-drawer-controller'
import {
  closeWorkspaceMemoryDrawer,
  useWorkspaceMemoryDrawerRequest
} from './workspace-memory-drawer-state'

export function WorkspaceMemoryDrawerHost(): React.JSX.Element | null {
  const request = useWorkspaceMemoryDrawerRequest()
  const t = useTranslate()
  const controller = useWorkspaceMemoryDrawerController(request)
  const [pendingConfirm, setPendingConfirm] = useState<'clear' | 'distill' | null>(null)

  if (!request || !controller.resolved) {
    return null
  }

  const { snapshot, draft, setDraft, dirty, loading, saving, isBusyDistilling } = controller
  const draftLineCount = countWorkspaceMemoryLines(draft)
  const willSyncNextTurn = Boolean(
    snapshot?.session?.willSyncNextTurn || snapshot?.session?.forceSyncNextTurn
  )

  const handleCloseDrawer = (): void => {
    setPendingConfirm(null)
    closeWorkspaceMemoryDrawer()
  }

  const handleConfirmAction = (): void => {
    const action = pendingConfirm
    setPendingConfirm(null)
    if (action === 'clear') {
      void controller.handleClear()
    } else if (action === 'distill') {
      controller.handleDistillNow()
    }
  }

  return (
    <>
      <Sheet open onOpenChange={(open) => (!open ? handleCloseDrawer() : undefined)}>
        <SheetContent side="right" className="flex flex-col sm:max-w-[520px]">
          <div className="border-b border-border/60">
            <SheetHeader>
              <SheetTitle>
                <span className="inline-flex items-center gap-2 text-sm">
                  <Brain className="size-4 text-muted-foreground" />
                  <span>
                    {t('components.native-chat.workspaceMemory.drawerTitle', 'Workspace memory')}
                  </span>
                </span>
              </SheetTitle>
              <SheetDescription>
                {t(
                  'components.native-chat.workspaceMemory.drawerDescription',
                  'Shared across chats in this workspace and deleted automatically when the workspace is removed.'
                )}
              </SheetDescription>
            </SheetHeader>
          </div>

          <div className="scrollbar-sleek flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
            {snapshot && !snapshot.active ? (
              <div className="flex items-start gap-2 rounded-md border border-status-warning-border bg-status-warning-background px-3 py-2 text-xs text-status-warning-foreground">
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                <span>
                  {!snapshot.enabled
                    ? t(
                        'components.native-chat.workspaceMemory.disabledBanner',
                        'Workspace memory is turned off in Settings -> Chat.'
                      )
                    : t(
                        'components.native-chat.workspaceMemory.noExtractorBanner',
                        'No extraction model is selected in Settings -> Chat. Workspace memory stays inactive until one is chosen.'
                      )}
                </span>
              </div>
            ) : null}

            {isBusyDistilling ? (
              <div className="flex items-center gap-2 rounded-md border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
                <Loader2 className="size-3.5 shrink-0 animate-spin" />
                <span>
                  {t(
                    'components.native-chat.workspaceMemory.distillingBanner',
                    'Distilling workspace memory in the background. You can close this panel and keep working.'
                  )}
                </span>
              </div>
            ) : null}

            {!isBusyDistilling && snapshot?.lastDistillError ? (
              <div className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                {snapshot.lastDistillError}
              </div>
            ) : null}

            {!isBusyDistilling && snapshot?.session?.hasPendingUpdate ? (
              <div className="flex items-center justify-between gap-2 rounded-md border border-border bg-muted/40 px-3 py-2 text-xs">
                <span className="text-muted-foreground">
                  {willSyncNextTurn
                    ? t(
                        'components.native-chat.workspaceMemory.pendingSyncQueued',
                        'Workspace memory updated. Latest diff will attach automatically to your next message.'
                      )
                    : t(
                        'components.native-chat.workspaceMemory.pendingUpdateAvailable',
                        'Workspace memory updated since this chat last synced it.'
                      )}
                </span>
                {!willSyncNextTurn ? (
                  <Button
                    type="button"
                    size="xs"
                    variant="secondary"
                    onClick={() => void controller.handleQueueSync()}
                  >
                    {t('components.native-chat.workspaceMemory.syncNextTurn', 'Sync next turn')}
                  </Button>
                ) : null}
              </div>
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs text-muted-foreground tabular-nums">
                {t(
                  'components.native-chat.workspaceMemory.lineCount',
                  '{{count}} / {{max}} lines',
                  {
                    count: draftLineCount,
                    max: snapshot?.maxLines ?? 80
                  }
                )}
              </span>
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  disabled={loading || isBusyDistilling || !snapshot?.active}
                  onClick={() => setPendingConfirm('distill')}
                >
                  {isBusyDistilling ? (
                    <Loader2 className="mr-1 size-3 animate-spin" />
                  ) : (
                    <Sparkles className="mr-1 size-3" />
                  )}
                  {isBusyDistilling
                    ? t('components.native-chat.workspaceMemory.distilling', 'Distilling…')
                    : t('components.native-chat.workspaceMemory.distillNow', 'Distill now')}
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  disabled={loading}
                  onClick={() => void controller.refresh()}
                  aria-label={t('components.native-chat.workspaceMemory.refresh', 'Refresh')}
                >
                  <RefreshCw className={loading ? 'size-3 animate-spin' : 'size-3'} />
                </Button>
              </div>
            </div>

            <Textarea
              variant="code"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              placeholder={t(
                'components.native-chat.workspaceMemory.editorPlaceholder',
                '## Architecture & Stack\n- ...\n\n## Decisions & Changes\n- ...'
              )}
              className="min-h-[280px] flex-1 resize-none"
            />

            {snapshot?.session ? (
              <div className="flex items-center justify-between rounded-md border border-border/60 px-3 py-2">
                <div className="space-y-0.5">
                  <div className="text-xs font-medium">
                    {t(
                      'components.native-chat.workspaceMemory.bypassSessionLabel',
                      'Disable memory for this chat'
                    )}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {t(
                      'components.native-chat.workspaceMemory.bypassSessionDescription',
                      'Skip injecting and distilling workspace memory in this session.'
                    )}
                  </div>
                </div>
                <Switch
                  checked={snapshot.session.bypassed}
                  onCheckedChange={(checked) => void controller.handleToggleBypass(checked)}
                />
              </div>
            ) : null}
          </div>

          <div className="flex items-center justify-between border-t border-border/60 px-4 py-3">
            <Button
              type="button"
              size="sm"
              variant="ghost-destructive"
              disabled={saving || isBusyDistilling || (!draft.trim() && !snapshot?.content)}
              onClick={() => setPendingConfirm('clear')}
            >
              <Trash2 className="mr-1.5 size-3.5" />
              {t('components.native-chat.workspaceMemory.clear', 'Clear')}
            </Button>
            <div className="flex items-center gap-2">
              <Button type="button" size="sm" variant="outline" onClick={handleCloseDrawer}>
                {t('auto.components.ui.sheet.1189e9fe0a', 'Close')}
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={!dirty || saving || isBusyDistilling}
                onClick={() => void controller.handleSave()}
              >
                {saving ? <Loader2 className="mr-1.5 size-3.5 animate-spin" /> : null}
                {t('components.native-chat.workspaceMemory.save', 'Save')}
              </Button>
            </div>
          </div>
        </SheetContent>
      </Sheet>

      <Dialog
        open={pendingConfirm !== null}
        onOpenChange={(open) => (!open ? setPendingConfirm(null) : undefined)}
      >
        <DialogContent size="confirm">
          <DialogHeader>
            <DialogTitle>
              {pendingConfirm === 'clear'
                ? t(
                    'components.native-chat.workspaceMemory.confirmClearTitle',
                    'Clear workspace memory?'
                  )
                : t(
                    'components.native-chat.workspaceMemory.confirmDistillTitle',
                    'Distill workspace memory now?'
                  )}
            </DialogTitle>
            <DialogDescription>
              {pendingConfirm === 'clear'
                ? t(
                    'components.native-chat.workspaceMemory.confirmClearDescription',
                    'This clears MEMORY.md for this workspace and resets session cursors so the next distillation rebuilds from recent chats.'
                  )
                : t(
                    'components.native-chat.workspaceMemory.confirmDistillDescription',
                    'Runs your extraction model in the background over un-extracted turns from recent chats in this workspace and updates MEMORY.md. You can close this panel while it runs.'
                  )}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setPendingConfirm(null)}>
              {t('common.cancel', 'Cancel')}
            </Button>
            <Button
              type="button"
              variant={pendingConfirm === 'clear' ? 'destructive' : 'default'}
              onClick={handleConfirmAction}
            >
              {pendingConfirm === 'clear'
                ? t('components.native-chat.workspaceMemory.clear', 'Clear')
                : t('components.native-chat.workspaceMemory.distillNow', 'Distill now')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
