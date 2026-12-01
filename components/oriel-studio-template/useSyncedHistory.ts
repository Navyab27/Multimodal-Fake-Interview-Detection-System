import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react"

/**
 * A section's history list (Mock Interview History, My Preps & Roadmaps, Outreach Log) that lives in
 * localStorage for instant loads AND in Supabase (backend /api/history/{section}) so it follows the
 * signed-in account across browsers.
 *
 *  - First render: the localStorage copy (or the section's demo seeds).
 *  - On mount: fetch the server copy and merge; items only this browser has get uploaded once.
 *  - After that: every add / edit / delete is pushed to the server (debounced).
 *  - Backend or Supabase down → keeps working from localStorage only (`synced` stays false).
 *  - Demo seed items (id contains "seed") stay local and are never uploaded.
 */

const API =
  (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_API_BASE || "http://localhost:8000"

export type HistorySection = "interviews" | "roadmaps" | "outreach"

const isSeed = (id: string) => id.includes("seed")
const SYNC_DELAY_MS = 700

function readLocal<T>(key: string): T[] | null {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as T[]) : null
  } catch {
    return null
  }
}

function writeLocal(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    /* quota / private mode */
  }
}

export function useSyncedHistory<T extends { id: string }>(
  section: HistorySection,
  storageKey: string,
  options: {
    /** Shown when this browser has nothing saved yet (demo data). */
    seed?: T[]
    /** Newest-first ordering after a merge. */
    sortKey?: (item: T) => number
  } = {},
): [T[], Dispatch<SetStateAction<T[]>>, boolean] {
  const { seed = [], sortKey } = options
  const [items, setItems] = useState<T[]>(() => {
    const local = readLocal<T>(storageKey)
    return local && local.length ? local : seed
  })
  const [synced, setSynced] = useState(false)
  const serverCopy = useRef<Map<string, string> | null>(null) // id → JSON last known on the server
  const itemsRef = useRef(items)
  itemsRef.current = items

  // localStorage mirror
  useEffect(() => writeLocal(storageKey, items), [storageKey, items])

  // Initial pull + merge
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const res = await fetch(`${API}/api/history/${section}`)
        if (!res.ok) return
        const { items: remote } = (await res.json()) as { items: T[] }
        if (cancelled || !Array.isArray(remote)) return
        serverCopy.current = new Map(remote.map((r) => [r.id, JSON.stringify(r)]))
        setItems((local) => {
          const remoteIds = new Set(remote.map((r) => r.id))
          const merged = [...remote, ...local.filter((l) => !remoteIds.has(l.id))]
          return sortKey ? merged.sort((a, b) => sortKey(b) - sortKey(a)) : merged
        })
        setSynced(true)
      } catch {
        /* backend offline → local only */
      }
    })()
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [section])

  // Push changes (after the initial pull succeeded)
  useEffect(() => {
    if (!synced || !serverCopy.current) return
    const timer = setTimeout(() => {
      const known = serverCopy.current!
      const current = itemsRef.current.filter((i) => !isSeed(i.id))
      const currentIds = new Set(current.map((i) => i.id))
      for (const item of current) {
        const json = JSON.stringify(item)
        if (known.get(item.id) === json) continue
        known.set(item.id, json)
        fetch(`${API}/api/history/${section}/${encodeURIComponent(item.id)}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: json,
        })
          .then((r) => {
            if (!r.ok) known.delete(item.id) // retry on the next change
          })
          .catch(() => known.delete(item.id))
      }
      for (const id of [...known.keys()]) {
        if (currentIds.has(id)) continue
        known.delete(id)
        fetch(`${API}/api/history/${section}/${encodeURIComponent(id)}`, { method: "DELETE" }).catch(() => {})
      }
    }, SYNC_DELAY_MS)
    return () => clearTimeout(timer)
  }, [items, synced, section])

  return [items, setItems, synced]
}
