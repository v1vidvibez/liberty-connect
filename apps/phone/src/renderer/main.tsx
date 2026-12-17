import './duo-reset.css';
import 'virtual:stylex.css';
import { initLcBridge } from './lc/bridgeStore.ts';
import { getPhoneBridge } from './types.ts';

async function bootPhone() {
  const bridge = getPhoneBridge();
  let appId = 'phone';
  if (bridge) {
    try {
      const info = await bridge.getRuntimeInfo();
      appId = info.appId;
      if (info.headless) {
        document.documentElement.dataset.headless = '1';
      } else {
        delete document.documentElement.dataset.headless;
      }
      await initLcBridge();
    } catch (err) {
      console.error('Failed to initialize Liberty Connect phone bridge:', err);
    }
  }

  await import('@duo/boot');

  const statusEl = document.getElementById('status');
  if (statusEl) {
    statusEl.setAttribute('data-app-ready', appId);
    statusEl.textContent = 'Connected';
  }
}

void bootPhone();
