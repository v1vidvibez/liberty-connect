// The address book's shape and the sample book it starts with. Phone's recents
// read the same names, so a person seen there can be found here.

export type Contact = {
  id: string
  first: string
  last: string
  company: string
  phone: string
  email: string
  notes: string
  favorite: boolean
  blocked: boolean
  /** The lists this person is in, by list id. */
  lists: string[]
}

export type ContactList = { id: string; name: string }

export type Book = {
  contacts: Contact[]
  lists: ContactList[]
  /** The card the owner keeps at the top of the book, by contact id. */
  me: string
}

const person = (
  id: string,
  first: string,
  last: string,
  phone: string,
  company = '',
  extra: Partial<Contact> = {}
): Contact => ({
  id,
  first,
  last,
  company,
  phone,
  email: extra.email ?? `${(first || company).split(' ')[0]!.toLowerCase()}@icloud.com`,
  notes: extra.notes ?? '',
  favorite: extra.favorite ?? false,
  blocked: false,
  lists: extra.lists ?? []
})

export const SEED: Book = {
  me: 'me',
  lists: [
    { id: 'agencies', name: 'County Agencies' },
    { id: 'crew', name: 'Unit Roster' }
  ],
  contacts: [
    person('me', 'Local', 'Player', '(555) 204-0001', 'Liberty Connect', { email: 'local@libertyconnect.local' }),
    person('dispatch-911', '911 Emergency', 'Dispatch', '911', 'Liberty County Dispatch', {
      favorite: true,
      lists: ['agencies']
    }),
    person('lcso', 'Liberty County', 'Sheriff', '(555) 204-0100', 'Law Enforcement', {
      favorite: true,
      lists: ['agencies']
    }),
    person('lcfd', 'Liberty County', 'Fire & Rescue', '(555) 204-0112', 'Fire & EMS', {
      favorite: true,
      lists: ['agencies']
    }),
    person('dot', 'County', 'DOT', '(555) 204-0150', 'Department of Transportation', {
      lists: ['agencies']
    })
  ]
}

/** How the book names a person: first and last, or the company when both are blank. */
export const fullName = (c: Pick<Contact, 'first' | 'last' | 'company'>) =>
  [c.first, c.last].filter(Boolean).join(' ').trim() || c.company || 'No Name'

/** The A-Z list sorts on the last name, as Contacts does by default; one-word names sort on themselves. */
export const sortKey = (c: Contact) => (c.last || c.first || c.company || '').normalize('NFD')

/** The letter a name files under; anything outside A-Z goes to '#'. */
export function letterOf(c: Contact) {
  const ch =
    sortKey(c)
      .replace(/[\u0300-\u036f]/g, '')[0]
      ?.toUpperCase() ?? '#'
  return /[A-Z]/.test(ch) ? ch : '#'
}

export const initials = (c: Pick<Contact, 'first' | 'last' | 'company'>) =>
  (
    [c.first, c.last]
      .filter(Boolean)
      .map((w) => w[0])
      .join('') || c.company.slice(0, 1)
  ).toUpperCase()

export const byName = (a: Contact, b: Contact) => sortKey(a).localeCompare(sortKey(b)) || a.first.localeCompare(b.first)

export const matches = (c: Contact, needle: string) =>
  !needle || [fullName(c), c.company, c.phone, c.email].some((s) => s.toLowerCase().includes(needle))
