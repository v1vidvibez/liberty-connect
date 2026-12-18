import { getActivePhoneApi } from './bridgeStore.ts';

/**
 * Enables dragging the frameless Electron window from an outer edge/bezel element.
 */
export function attachWindowDrag(
  target: HTMLElement,
  options?: { onlyDirectTarget?: boolean },
): void {
  const onlyDirect = Boolean(options?.onlyDirectTarget);

  target.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    if (onlyDirect && e.target !== target) return;

    const startX = e.clientX;
    const startY = e.clientY;
    let dragging = false;

    const onMove = (m: PointerEvent) => {
      if (!dragging) {
        if (Math.hypot(m.clientX - startX, m.clientY - startY) < 3) return;
        dragging = true;
        try {
          target.setPointerCapture(e.pointerId);
        } catch {
          // Synthetic events or unsupported capture
        }
        document.body.style.cursor = 'grabbing';
        getActivePhoneApi()?.windowDragStart();
      }
      getActivePhoneApi()?.windowDragMove();
    };

    const onEnd = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onEnd);
      window.removeEventListener('pointercancel', onEnd);
      if (!dragging) return;
      try {
        target.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore if capture already released
      }
      document.body.style.cursor = '';
      getActivePhoneApi()?.windowDragEnd();
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onEnd);
    window.addEventListener('pointercancel', onEnd);
  });
}
