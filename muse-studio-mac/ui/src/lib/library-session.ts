import type { MediaItem } from "./api"
import { canonicalMediaUrl } from "./studio-session"

export type LibrarySnapshot<T> = { data?: T; error?: string; refreshing: boolean }

// One in-flight read and one stable snapshot for all consumers in this app session.
// A successful save supersedes any read that started before it.
export function createLibraryResource<T>(read: () => Promise<T>, reconcile = (_previous: T | undefined, next: T): T => next) {
  let snapshot: LibrarySnapshot<T> = { refreshing: false }
  let pending: Promise<T> | undefined
  let revision = 0
  const listeners = new Set<() => void>()
  const emit = (next: LibrarySnapshot<T>) => {
    snapshot = next
    listeners.forEach(listener => listener())
  }
  return {
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener) } },
    publish(data: T) {
      revision++
      emit({ data, refreshing: Boolean(pending) })
    },
    refresh(): Promise<T> {
      if (pending) return pending
      const started = revision
      emit({ ...snapshot, error: undefined, refreshing: true })
      pending = Promise.resolve().then(read).then(next => {
        if (revision === started) emit({ data: reconcile(snapshot.data, next), refreshing: true })
        return snapshot.data as T
      }).catch(error => {
        if (revision === started) emit({ ...snapshot, error: error instanceof Error ? error.message : String(error) })
        throw error
      }).finally(() => {
        pending = undefined
        emit({ ...snapshot, refreshing: false })
      })
      return pending
    },
  }
}

function retainUrl(previous: string | undefined, next: string | undefined, now: number) {
  if (!previous || !next || canonicalMediaUrl(previous) !== canonicalMediaUrl(next)) return next
  try {
    const expires = new URL(previous, "http://localhost").searchParams.get("expires")
    if (expires !== null && (!Number.isFinite(Number(expires)) || Number(expires) <= now + 300)) return next
  } catch { return next }
  return previous
}

// Polling rotates signatures, but must not invalidate already decoded thumbnails.
export function reconcileMediaItems(previous: MediaItem[] | undefined, next: MediaItem[], now = Date.now() / 1000, renew = new Set<string>()) {
  if (!previous) return next
  const byName = new Map(previous.map(item => [item.name, item]))
  const items = next.map(item => {
    const old = byName.get(item.name)
    if (!old || old.modified !== item.modified || old.size !== item.size || renew.has(item.name)) return item
    const merged = { ...item, url: retainUrl(old.url, item.url, now)!, thumbnail_url: retainUrl(old.thumbnail_url, item.thumbnail_url, now) }
    const keys = new Set([...Object.keys(old), ...Object.keys(merged)])
    return Array.from(keys).every(key => old[key as keyof MediaItem] === merged[key as keyof MediaItem]) ? old : merged
  })
  return items.length === previous.length && items.every((item, index) => item === previous[index]) ? previous : items
}
