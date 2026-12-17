import { STORES, transaction } from './database.ts';

const DEVICE_KEY = /^(?:os|duo|lc\.duo)\./;

/** Wipes the device and reloads. Both displays share this page, so one reload resets the pair. */
export async function erase() {
  await transaction([...STORES], 'readwrite', async (tx) => {
    for (const name of STORES) tx.objectStore(name).clear();
  });
  for (const key of Object.keys(localStorage)) {
    if (DEVICE_KEY.test(key)) localStorage.removeItem(key);
  }
  location.reload();
}
