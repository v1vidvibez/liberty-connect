// Desktop Electron shell bridge.
export const isDesktop = true;

export const platformName = (): Promise<string> => Promise.resolve('windows');

export const openExternal = (_url: string): Promise<void> => Promise.resolve();
