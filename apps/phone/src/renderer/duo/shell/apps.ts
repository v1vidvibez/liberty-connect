import { AppStore } from '@duo/apps/appstore/index.tsx';
import { Books } from '@duo/apps/books/index.tsx';
import { Calculator } from '@duo/apps/calculator/index.tsx';
import { Calendar } from '@duo/apps/calendar/index.tsx';
import { Camera } from '@duo/apps/camera/index.tsx';
import { Clock } from '@duo/apps/clock/index.tsx';
import { Contacts } from '@duo/apps/contacts/index.tsx';
import { FaceTime } from '@duo/apps/facetime/index.tsx';
import { Files } from '@duo/apps/files/index.tsx';
import { Fitness } from '@duo/apps/fitness/index.tsx';
import { Freeform } from '@duo/apps/freeform/index.tsx';
import { Health } from '@duo/apps/health/index.tsx';
import { Home } from '@duo/apps/home/index.tsx';
import { Mail } from '@duo/apps/mail/index.tsx';
import { Maps } from '@duo/apps/maps/index.tsx';
import { Memos } from '@duo/apps/memos/index.tsx';
import { Messages } from '@duo/apps/messages/index.tsx';
import { Music } from '@duo/apps/music/index.tsx';
import { News } from '@duo/apps/news/index.tsx';
import { Notes } from '@duo/apps/notes/index.tsx';
import { Phone } from '@duo/apps/phone/index.tsx';
import { Photos } from '@duo/apps/photos/index.tsx';
import { Podcasts } from '@duo/apps/podcasts/index.tsx';
import { Preview } from '@duo/apps/preview/index.tsx';
import { Reminders } from '@duo/apps/reminders/index.tsx';
import { Safari } from '@duo/apps/safari/index.tsx';
import { Settings } from '@duo/apps/settings/index.tsx';
import { Shortcuts } from '@duo/apps/shortcuts/index.tsx';
import { Siri } from '@duo/apps/siri/index.tsx';
import { Stocks } from '@duo/apps/stocks/index.tsx';
import { Tips } from '@duo/apps/tips/index.tsx';
import { Tv } from '@duo/apps/tv/index.tsx';
import { Wallet } from '@duo/apps/wallet/index.tsx';
import { Weather } from '@duo/apps/weather/index.tsx';
import type { SettingsHost } from '@duo/sdk';
import type { App } from '@duo/uikit/app.ts';
import { createElement } from 'react';
import { claimSide, lockAll } from './device.ts';
import { openExternal } from './native.ts';
import { erase } from './runtime/erase.ts';
import { BATTERY, flip, NETWORK, subscribeToggles, toggles, togglesRevision } from './springboard/toggles.ts';

const SETTINGS_HOST: SettingsHost = {
  switches: toggles,
  subscribe: subscribeToggles,
  revision: togglesRevision,
  flip,
  network: NETWORK,
  battery: BATTERY,
  erase,
  openExternal,
  claimSide,
  lockDevice: lockAll,
};

const UTILITIES = ['Calculator', 'Voice Memos', 'Shortcuts', 'Podcasts', 'Books'];

/** Left half — the cover display, rows 3 to 6. */
export const LEFT: App[] = [
  { name: 'FaceTime', mock: true, view: FaceTime },
  { name: 'Calendar', view: Calendar },
  { name: 'Photos', light: true, view: Photos },
  { name: 'Camera', view: Camera },
  { name: 'Mail', mock: true, light: true, view: Mail },
  { name: 'Clock', view: Clock },
  { name: 'Notes', view: Notes },
  { name: 'Maps', light: true, edge: true, view: Maps },
  { name: 'TV', mock: true, view: Tv },
  { name: 'News', light: true, view: News },
  { name: 'Health', light: true, view: Health },
  { name: 'Wallet', light: true, view: Wallet },
  { name: 'Siri', mock: true, view: Siri },
  {
    name: 'Settings',
    light: true,
    edge: true,
    view: (props) => createElement(Settings, { ...props, host: SETTINGS_HOST }),
  },
];

/** Right half — only on the inner display, rows 1 to 6. */
export const RIGHT: App[] = [
  { name: 'Weather', edge: true, view: Weather },
  { name: 'Stocks', view: Stocks },
  { name: 'Home', light: true, view: Home },
  { name: 'Fitness', view: Fitness },
  { name: 'Reminders', light: true, view: Reminders },
  { name: 'Files', mock: true, light: true, view: Files },
  { name: 'Preview', mock: true, light: true, view: Preview },
  { name: 'Utilities', folder: UTILITIES, view: () => null },
  { name: 'Contacts', light: true, view: Contacts },
  { name: 'Freeform', light: true, view: Freeform },
  { name: 'Tips', light: true, view: Tips },
];

/** The vertical dock on the hinge-free edge. */
export const DOCK: App[] = [
  { name: 'Phone', view: Phone },
  { name: 'Safari', light: true, rail: true, view: Safari },
  { name: 'Messages', light: true, view: Messages },
  { name: 'Music', view: Music },
  { name: 'App Store', light: true, view: (props) => createElement(AppStore, { ...props, openExternal }) },
];

/** Everything openable by name, including Utilities and installed custom apps. */
export const APPS: App[] = [
  ...LEFT,
  ...RIGHT,
  ...DOCK,
  { name: 'Calculator', view: Calculator },
  { name: 'Voice Memos', view: Memos },
  { name: 'Shortcuts', mock: true, light: true, view: Shortcuts },
  { name: 'Podcasts', mock: true, light: true, view: Podcasts },
  { name: 'Books', light: true, view: Books },
];

/** Look an app up by name or id, case-insensitively. */
export const byName = (n: string) =>
  APPS.find((a) => a.name.toLowerCase() === n.toLowerCase() || a.id === n);
