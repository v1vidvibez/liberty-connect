// Feeds from DEV Community (dev.to): real articles with real cover art. Text
// search still goes to Hacker News through Algolia, which indexes far more
// than one site; those hits open the same sheets, just without photography.
// The owner view fetches and caches into `os.storage` (`feed:<key>`,
// `cmt:<id>`, `txt:<id>`, `img:<key>`) so the mirror copy paints the same
// stories, bodies and artwork without starting a request; a view that needs
// fresher data asks the owner over `os.commands`. Images travel as data URIs:
// the sandbox document policy renders no other image source.
import { os, transition } from '@duo/sdk'
import { useEffect, useSyncExternalStore } from 'react'
import { flushSync } from 'react-dom'

export type Story = {
  id: string
  title: string
  url?: string
  author: string
  points: number
  comments: number
  time: number
  /** The lede: DEV's description or an HN item's own text. */
  text?: string
  /** Remote cover URL; useImage resolves it to a data URI for the document policy. */
  image?: string
  /** A real cover photo rather than DEV's generated social card. */
  cover?: boolean
  /** Algolia hit: the item endpoint carries its discussion instead of DEV's. */
  hn?: boolean
  /** DEV tag slugs, read as the article kicker. */
  tags?: string[]
}
export type Comment = { id: string; author: string; text: string; time: number; kids: Comment[] }

type Post = {
  id?: number
  title?: string
  url?: string
  description?: string
  published_timestamp?: string
  comments_count?: number
  positive_reactions_count?: number
  cover_image?: string | null
  social_image?: string | null
  user?: { name?: string }
  body_html?: string
  tag_list?: string[]
}
type _UnusedStoryHelpers = Post
const FEEDS: Record<string, string> = {
  today: 'articles?per_page=26&top=1',
  latest: 'articles?per_page=26&state=fresh',
  rising: 'articles?per_page=26&state=rising',
  showdev: 'articles?per_page=26&top=7&tag=showdev',
  discuss: 'articles?per_page=26&top=7&tag=discuss',
  career: 'articles?per_page=26&top=30&tag=career'
}
/** A topic's name squashes into its DEV tag: 'Open Source' is `opensource`. */
export const topicTag = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, '')
const feedPath = (key: string) =>
  FEEDS[key] ??
  (key.startsWith('topic:')
    ? `articles?${new URLSearchParams({ tag: topicTag(key.slice(6)), top: '7', per_page: '22' })}`
    : undefined)

type Entry = { hits?: Story[]; loading: boolean; error?: string; fetched?: number }
type CEntry = { items?: Comment[]; loading: boolean; error?: string }
type BEntry = { paras?: string[]; loading: boolean; error?: string }
const feeds = new Map<string, Entry>()
const comments = new Map<string, CEntry>()
const bodies = new Map<string, BEntry>()
const images = new Map<string, string>()
const imageOrder: string[] = []
const empty: Entry = { loading: true }
const listeners = new Set<() => void>()
const emit = () => {
  for (const listener of listeners) listener()
}
const swap = () => transition(() => flushSync(emit))
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
let ownerAbort = new AbortController()
const pending = new Set<string>()
const STALE = 600_000

export async function refresh(key: string, force = false) {
  const path = feedPath(key)
  if (!path) return
  if (!os.owner) {
    // The mirror copy never fetches; it asks the owner and reads the storage echo.
    const prior = feeds.get(key)
    try {
      if (force || !prior?.fetched || Date.now() - prior.fetched >= STALE) await os.commands.send('refresh', key)
    } catch {
      /* The owner answering is best-effort; the storage echo can still arrive. */
    }
    return
  }
  const epoch = os.owner.epoch
  const prior = feeds.get(key)
  if (pending.has(key) || (!force && prior?.fetched && Date.now() - prior.fetched < STALE)) return
  pending.add(key)
  feeds.set(key, { ...prior, loading: true, error: undefined })
  emit()
  try {
    if (os.owner?.epoch !== epoch) return
    feeds.set(key, { hits: [], loading: false, fetched: Date.now() })
  } catch {
    feeds.set(key, { ...prior, loading: false, error: 'Unable to update. Check your connection and try again.' })
  } finally {
    pending.delete(key)
    emit()
    if (os.owner?.epoch === epoch) {
      try {
        await os.storage.set(`news:feed:${key}`, JSON.stringify(feeds.get(key)))
      } catch {
        feeds.set(key, { ...feeds.get(key), loading: false, error: 'Feed could not be saved. Try again.' })
        emit()
      }
    }
  }
}
export function useFeed(key: string) {
  const entry = useSyncExternalStore(subscribe, () => feeds.get(key) || empty)
  useEffect(() => {
    void refresh(key)
  }, [key])
  return entry
}

const CM_MAX = 12
const emptyComments: CEntry = { loading: true }
async function requestComments(id: string, force = false) {
  if (!os.owner) {
    // Seed the same loading placeholder the owner writes, then ask for the real discussion.
    if (!comments.get(id)?.items) {
      comments.set(id, { loading: true })
      emit()
    }
    try {
      await os.commands.send('comments', id)
    } catch {
      comments.set(id, { loading: false, error: 'Discussion could not be loaded.' })
      emit()
    }
    return
  }
  if (comments.get(id)?.items && !force) return
  const epoch = os.owner.epoch
  comments.set(id, { ...comments.get(id), loading: true, error: undefined })
  emit()
  try {
    const signal = AbortSignal.any([ownerAbort.signal, AbortSignal.timeout(15000)])
    const items = id.startsWith('d')
      ? await devComments(id.slice(1), signal)
      : await hnComments(id.startsWith('h') ? id.slice(1) : id, signal)
    if (os.owner?.epoch !== epoch) return
    comments.set(id, { items, loading: false })
  } catch {
    comments.set(id, { ...comments.get(id), loading: false, error: 'Discussion could not be loaded.' })
  } finally {
    emit()
    if (os.owner?.epoch === epoch && comments.get(id)?.items) {
      try {
        await os.storage.set(`news:cmt:${id}`, JSON.stringify(comments.get(id)))
        // Discussion caches are read-once weight: keep only the freshest dozen.
        const { keys } = await os.storage.keys()
        const stale = keys.filter((k) => k.startsWith('news:cmt:')).sort()
        for (const k of stale.slice(0, Math.max(0, stale.length - CM_MAX))) await os.storage.del(k)
      } catch {
        /* A cached discussion is a nicety, not a failure. */
      }
    }
  }
}
async function devComments(_id: string, _signal: AbortSignal) {
  return [] as Comment[]
}
async function hnComments(_id: string, _signal: AbortSignal) {
  return [] as Comment[]
}
export function useComments(id: string) {
  // The fallback must be one stable object: a fresh literal per call reads as a
  // changed snapshot and useSyncExternalStore re-renders forever.
  const entry = useSyncExternalStore(subscribe, () => comments.get(id) || emptyComments)
  useEffect(() => {
    void requestComments(id)
  }, [id])
  return entry
}

const TXT_MAX = 8
const emptyBody: BEntry = { loading: true }
async function requestBody(id: string, force = false) {
  if (!id.startsWith('d')) return
  if (!os.owner) {
    if (!bodies.get(id)?.paras) {
      bodies.set(id, { loading: true })
      emit()
    }
    try {
      await os.commands.send('body', id)
    } catch {
      bodies.set(id, { loading: false, error: 'Article could not be loaded.' })
      emit()
    }
    return
  }
  if (bodies.get(id)?.paras && !force) return
  const epoch = os.owner.epoch
  bodies.set(id, { ...bodies.get(id), loading: true, error: undefined })
  emit()
  try {
    if (os.owner?.epoch !== epoch) return
    bodies.set(id, { paras: [], loading: false })
  } catch {
    bodies.set(id, { ...bodies.get(id), loading: false, error: 'Article could not be loaded.' })
  } finally {
    emit()
    if (os.owner?.epoch === epoch && bodies.get(id)?.paras) {
      try {
        await os.storage.set(`news:txt:${id}`, JSON.stringify(bodies.get(id)))
        const { keys } = await os.storage.keys()
        const stale = keys.filter((k) => k.startsWith('news:txt:')).sort()
        for (const k of stale.slice(0, Math.max(0, stale.length - TXT_MAX))) await os.storage.del(k)
      } catch {
        /* A cached body is a nicety, not a failure. */
      }
    }
  }
}
const noBody: BEntry = { loading: false }
export function useBody(s: Story) {
  const entry = useSyncExternalStore(subscribe, () => bodies.get(s.id) || emptyBody)
  useEffect(() => {
    void requestBody(s.id)
  }, [s.id])
  return s.hn ? noBody : entry
}

/**
 * Real photography under a `img-src data:` policy: the bytes are fetched through
 * the weserv resizer (one allowlisted origin whatever the CDN host), decoded to a
 * data URI, then shared with the mirror through `img:` storage keys. The map is
 * the session truth; storage is a warm cache trimmed to IMG_MAX oldest-first.
 */
const _IMG_MAX = 80
const _IMG_SIZES = { thumb: { w: '240', h: '240' }, hero: { w: '1400', h: '560' } } as const
export type ImageSize = keyof typeof _IMG_SIZES
const imageHash = (s: string) => {
  let h = 0x811c9dc5
  for (const c of s) {
    h ^= c.charCodeAt(0)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(36)
}
const imageKey = (url: string, size: ImageSize) => `${size}:${imageHash(url)}`
const imagePending = new Set<string>()
async function requestImage(url: string, size: ImageSize) {
  const key = imageKey(url, size)
  if (images.has(key) || imagePending.has(key)) return
  imagePending.add(key)
  try {
    return
  } catch {
    /* The lettered tile stays. */
  } finally {
    imagePending.delete(key)
  }
}
/** The data URI for a story's artwork, once fetched; undefined keeps the gradient. */
export function useImage(url: string | undefined, size: ImageSize = 'thumb') {
  const uri = useSyncExternalStore(subscribe, () => (url ? images.get(imageKey(url, size)) : undefined))
  useEffect(() => {
    if (url) void requestImage(url, size)
  }, [url, size])
  return uri
}

export async function search(_query: string, _signal: AbortSignal): Promise<Story[]> {
  return []
}

export async function fetchStory(_id: string): Promise<Story | null> {
  return null
}

export async function initializeNews() {
  let revision = 0
  let unwatch: (() => void) | undefined
  const apply = (k: string, v: string | null) => {
    try {
      if (k.startsWith('news:feed:')) {
        const key = k.slice(10)
        if (v) feeds.set(key, JSON.parse(v))
        else feeds.delete(key)
      }
      if (k.startsWith('news:cmt:')) {
        const id = k.slice(9)
        if (v) comments.set(id, JSON.parse(v))
        else comments.delete(id)
      }
      if (k.startsWith('news:txt:')) {
        const id = k.slice(9)
        if (v) bodies.set(id, JSON.parse(v))
        else bodies.delete(id)
      }
      if (k.startsWith('news:img:')) {
        // Deletes only trim the durable cache; the session map keeps showing them.
        if (v) {
          const stored = JSON.parse(v) as { u?: string; d?: string }
          if (stored.d) {
            images.set(k.slice(9), stored.d)
            if (!imageOrder.includes(k.slice(9))) imageOrder.push(k.slice(9))
          }
        }
      }
    } catch {
      /* A malformed cache entry is skipped, not fatal. */
    }
  }
  const load = async () => {
    unwatch?.()
    let cursor: string | undefined
    do {
      const snap = await os.storage.snapshot(cursor)
      revision = snap.rev
      cursor = snap.cursor
      for (const [k, v] of snap.entries) apply(k, v)
    } while (cursor)
    unwatch = os.storage.watch(revision, (change) => {
      if (change.rev < 0 || change.rev > revision + 1) {
        void load()
        return
      }
      if (change.rev <= revision) return
      revision = change.rev
      apply(change.k, change.v)
      if (change.k.startsWith('news:img:')) emit()
      else swap()
    })
    emit()
  }
  await load()
  const reconcile = () => {
    if (!os.owner) return
    // Today and Latest are the always-fresh pair; the rest refresh on open.
    void refresh('today')
    void refresh('latest')
  }
  os.onOwner(() => {
    ownerAbort.abort()
    ownerAbort = new AbortController()
    reconcile()
  })
  os.onView((view) => {
    if (view.visible) reconcile()
  })
  os.commands.onCommand(async ({ type, payload }) => {
    if (type === 'refresh') await refresh(payload, true)
    if (type === 'comments') await requestComments(payload, true)
    if (type === 'body') await requestBody(payload, true)
    if (type === 'image') {
      const { u, s } = JSON.parse(payload)
      if (typeof u === 'string' && (s === 'thumb' || s === 'hero')) await requestImage(u, s)
    }
    if (type === 'open') {
      const s = await fetchStory(payload)
      if (s) await os.session.set('news:story', JSON.stringify(s))
    }
    if (type === 'search') {
      const { query, request } = JSON.parse(payload)
      await os.session.set(`news:search:${request}`, JSON.stringify(await search(query, ownerAbort.signal)))
    }
  })
  setInterval(reconcile, 300_000)
  reconcile()
}
