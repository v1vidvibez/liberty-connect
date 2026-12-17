// Contacts' stores, on the kit's KV cells: the address book lives in
// os.storage so it survives reloads and reaches both displays' copies, and
// navigation state lives in os.session so the fold hands it over whole.

import { getPhoneSnapshot, runPhoneAction, subscribePhoneSnapshot } from '../../../lc/bridgeStore.ts'
import { cell } from '@duo/uikit/kv.ts'
import { useMemo, useSyncExternalStore } from 'react'
import { type Book, byName, type Contact, type ContactList, SEED } from './data.ts'

const bookCell = cell<Book>('storage', 'contacts.book', SEED)
const shared = new Map<string, ReturnType<typeof cell<string>>>()

function syncContactsFromSnapshot() {
  const snap = getPhoneSnapshot()
  const book = bookCell.get()
  const byId = new Map(book.contacts.map((c) => [c.id, c]))
  const [meFirst, ...meRest] = (snap.username || 'Local Player').split(' ')
  byId.set('me', {
    id: 'me',
    first: meFirst || 'Local',
    last: meRest.join(' '),
    company: snap.role || 'civilian',
    phone: snap.firebaseConnected ? 'Online' : 'Standby',
    email: '',
    notes: 'Liberty Connect Profile',
    favorite: false,
    blocked: false,
    lists: []
  })
  for (const lc of snap.contacts) {
    const label = lc.name || lc.username
    const [first, ...rest] = label.split(' ')
    byId.set(lc.id, {
      id: lc.id,
      first: first || label,
      last: rest.join(' '),
      company: lc.roleLabel || 'Liberty Connect',
      phone: lc.phoneTag || lc.username,
      email: '',
      notes: lc.notes || '',
      favorite: byId.get(lc.id)?.favorite ?? false,
      blocked: byId.get(lc.id)?.blocked ?? false,
      lists: byId.get(lc.id)?.lists ?? ['crew']
    })
  }
  for (const lp of snap.livePlayers) {
    const pid = `live-${lp.username}`
    if (!byId.has(pid)) {
      byId.set(pid, {
        id: pid,
        first: lp.username,
        last: '',
        company: lp.team || 'ER:LC Live',
        phone: lp.postal ? `Postal ${lp.postal}` : lp.username,
        email: '',
        notes: `${lp.role}${lp.street ? ` · ${lp.street}` : ''}`,
        favorite: false,
        blocked: false,
        lists: ['crew']
      })
    }
  }
  bookCell.set({ ...book, contacts: [...byId.values()] })
}
subscribePhoneSnapshot(syncContactsFromSnapshot)

export function useBook() {
  const book = useSyncExternalStore(bookCell.subscribe, bookCell.get)
  const contacts = useMemo(() => [...book.contacts].sort(byName), [book.contacts])
  const put = (patch: Partial<Book>) => bookCell.set({ ...bookCell.get(), ...patch })
  return {
    book,
    contacts,
    me: book.contacts.find((c) => c.id === book.me),
    save(c: Contact) {
      const exists = book.contacts.some((v) => v.id === c.id)
      put({ contacts: exists ? book.contacts.map((v) => (v.id === c.id ? c : v)) : [...book.contacts, c] })
      if (c.id !== 'me') {
        const displayName = `${c.first} ${c.last}`.trim() || c.company || 'Contact'
        void runPhoneAction((api) =>
          api.upsertContact({
            id: c.id,
            name: displayName,
            username: displayName,
            roleLabel: c.company || 'civilian',
            phoneTag: c.phone || '',
            notes: c.notes || ''
          })
        ).catch(() => {})
      }
    },
    remove(id: string) {
      put({ contacts: book.contacts.filter((c) => c.id !== id) })
      if (id !== 'me') {
        void runPhoneAction((api) => api.deleteContact(id)).catch(() => {})
      }
    },
    toggle(id: string, key: 'favorite' | 'blocked') {
      put({ contacts: book.contacts.map((c) => (c.id === id ? { ...c, [key]: !c[key] } : c)) })
    },
    /** A new list, with `member` already in it: one write, so neither change overwrites the other. */
    addList(name: string, member?: string) {
      const list: ContactList = { id: Date.now().toString(36), name }
      put({
        lists: [...book.lists, list],
        contacts: member
          ? book.contacts.map((c) => (c.id === member ? { ...c, lists: [...c.lists, list.id] } : c))
          : book.contacts
      })
      return list
    },
    removeList(id: string) {
      put({
        lists: book.lists.filter((l) => l.id !== id),
        contacts: book.contacts.map((c) => ({ ...c, lists: c.lists.filter((l) => l !== id) }))
      })
    }
  }
}

export const blank = (): Contact => ({
  id: Date.now().toString(36),
  first: '',
  last: '',
  company: '',
  phone: '',
  email: '',
  notes: '',
  favorite: false,
  blocked: false,
  lists: []
})

/** Navigation state both displays share for the session; it is not persisted. */
export function useShared(key: string) {
  let c = shared.get(key)
  if (!c) {
    c = cell<string>('session', `contacts.${key}`, '')
    shared.set(key, c)
  }
  const value = useSyncExternalStore(c.subscribe, c.get)
  return [value, c.set] as const
}
