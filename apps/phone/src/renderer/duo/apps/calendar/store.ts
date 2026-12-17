import { runPhoneAction } from '../../../lc/bridgeStore.ts'
import { os } from '@duo/sdk'
import { useJSON, useKV } from '@duo/sdk/react.ts'
import { type Cal, DEFAULT_CALENDARS, type Event, VIEWS, type View } from './data.ts'
import { ymd } from './dates.ts'
import { seedEvents } from './seed.ts'

/** The calendar list and which ones are hidden; both displays share one copy. */
export function useCalendars() {
  const list = useJSON<Cal[]>(os.storage, 'cal:calendars', DEFAULT_CALENDARS)
  const off = useJSON<string[]>(os.storage, 'cal:hidden', [])
  const calendars = list.value
  const hidden = new Set(off.value)
  return {
    calendars,
    hidden,
    toggle: (id: string) => {
      if (hidden.has(id)) hidden.delete(id)
      else hidden.add(id)
      off.set([...hidden])
    },
    add: (cal: Cal) => list.set([...calendars, cal])
  }
}

// ponytail: one JSON key holds every event, good to ~1500 of them under the 256 KB value cap; shard by month past that.
export function useEvents() {
  // Nothing written yet means a fresh install, not an empty calendar: seed it.
  const kv = useJSON<Event[]>(os.storage, 'cal:events', seedEvents(new Date()))
  const events = kv.value
  return {
    events,
    save: (e: Event) => {
      kv.set([...events.filter((x) => x.id !== e.id), e])
      void runPhoneAction((api) =>
        api.addCalendarEvent({ title: e.title, dateIso: e.start.slice(0, 10), notes: e.notes || '' })
      ).catch(() => {})
    },
    remove: (id: string) => {
      kv.set(events.filter((x) => x.id !== id))
      void runPhoneAction((api) => api.deleteCalendarEvent(id)).catch(() => {})
    }
  }
}

/** Which view and day each display shows; session-scoped so a pick on one side follows on the other. */
export function useSelection() {
  const v = useKV(os.session, 'cal:view')
  const d = useKV(os.session, 'cal:date')
  const side = useKV(os.session, 'cal:sidebar')
  const view = (VIEWS as readonly string[]).includes(v.value ?? '') ? (v.value as View) : 'Month'
  const date = d.value ? new Date(`${d.value}T00:00`) : new Date()
  return {
    view,
    setView: (x: View) => v.set(x),
    date,
    setDate: (x: Date) => d.set(ymd(x)),
    sidebar: side.value !== '0',
    setSidebar: (on: boolean) => side.set(on ? '1' : '0')
  }
}
