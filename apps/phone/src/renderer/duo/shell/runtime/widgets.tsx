import { useSyncExternalStore } from 'react';
import type { WidgetSnapshot } from '../../sdk/protocol.ts';
import { Widget } from '../../uikit/widget.tsx';

const empty: WidgetSnapshot = {
  lines: [
    { role: 'label', text: 'Liberty County' },
    { role: 'value', text: '72°' },
    { role: 'caption', text: 'Clear · High 76° Low 58°' },
  ],
};

let weather: WidgetSnapshot & { updatedAt: number; epoch: number } = {
  ...empty,
  updatedAt: Date.now(),
  epoch: 1,
};
let revision = 0;
const listeners = new Set<() => void>();

export const widgetSnapshot = () => weather;
export const subscribeWidgets = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};
const notify = () => {
  revision++;
  for (const cb of listeners) cb();
};
const snapshotRevision = () => revision;

export function updateWeatherWidget(snapshot: WidgetSnapshot): void {
  weather = { ...snapshot, updatedAt: Date.now(), epoch: weather.epoch + 1 };
  notify();
}

let started = false;
export function startWidgets() {
  if (started) return;
  started = true;
  setInterval(notify, 60000);
}

export function WeatherSnapshot({ onOpen }: { onOpen: (from: HTMLElement, arg?: string) => void }) {
  useSyncExternalStore(subscribeWidgets, snapshotRevision);
  return <Widget snapshot={weather} updatedAt={weather.updatedAt} onOpen={onOpen} />;
}
