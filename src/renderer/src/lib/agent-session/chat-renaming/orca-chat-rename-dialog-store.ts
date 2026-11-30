import type { OrcaChatRenameTarget } from './orca-chat-rename'

export type OrcaChatRenameRequest = {
  target: OrcaChatRenameTarget
  onRenamed?: (name: string) => void
}

let currentRequest: OrcaChatRenameRequest | null = null
const listeners = new Set<() => void>()

function emit(): void {
  listeners.forEach((listener) => listener())
}

export function subscribeOrcaChatRenameRequest(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function getOrcaChatRenameRequest(): OrcaChatRenameRequest | null {
  return currentRequest
}

export function requestOrcaChatRename(
  target: OrcaChatRenameTarget,
  options?: { onRenamed?: (name: string) => void }
): void {
  currentRequest = { target, onRenamed: options?.onRenamed }
  emit()
}

export function clearOrcaChatRenameRequest(): void {
  if (currentRequest === null) {
    return
  }
  currentRequest = null
  emit()
}
