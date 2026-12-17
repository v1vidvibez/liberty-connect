import {
  useEffect,
  type ButtonHTMLAttributes,
  type HTMLAttributes,
  type ReactNode,
} from 'react';
import { LcIcon } from './icons.js';

export type LcThemeMode = 'dark' | 'light';
export type LcTextScale = 'small' | 'default' | 'large' | 'xl';

export interface LcButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'danger';
  children: ReactNode;
}

export function LcButton({
  variant = 'primary',
  className = '',
  type = 'button',
  children,
  ...rest
}: LcButtonProps) {
  return (
    <button
      type={type}
      className={`lc-kit-btn lc-kit-btn-${variant} ${className}`.trim()}
      {...rest}
    >
      {children}
    </button>
  );
}

export interface LcBadgeProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: 'neutral' | 'ok' | 'warn' | 'danger';
  children: ReactNode;
}

export function LcBadge({
  tone = 'neutral',
  className = '',
  children,
  ...rest
}: LcBadgeProps) {
  const toneClass = tone === 'neutral' ? '' : `lc-kit-badge-${tone}`;
  return (
    <span className={`lc-kit-badge ${toneClass} ${className}`.trim()} {...rest}>
      {children}
    </span>
  );
}

export interface LcCardProps extends HTMLAttributes<HTMLElement> {
  children: ReactNode;
}

export function LcCard({ children, className = '', ...rest }: LcCardProps) {
  return (
    <section className={`lc-kit-card ${className}`.trim()} {...rest}>
      {children}
    </section>
  );
}

export function LcEmptyState({
  title,
  subtitle,
}: {
  title: string;
  subtitle?: string;
}) {
  return (
    <div className="lc-kit-empty">
      <strong>{title}</strong>
      {subtitle && <p>{subtitle}</p>}
    </div>
  );
}

export function LcSheet({
  open,
  title,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="lc-kit-sheet-backdrop" role="dialog" aria-modal="true" aria-label={title}>
      <div className="lc-kit-sheet">
        <div className="lc-kit-sheet-header">
          <strong>{title}</strong>
          <LcButton variant="secondary" aria-label={`Close ${title}`} onClick={onClose}>
            <LcIcon name="close" size={16} />
          </LcButton>
        </div>
        {children}
      </div>
    </div>
  );
}

export interface LcToastItem {
  id: string;
  title: string;
  body?: string;
}

export function LcToastStack({
  toasts,
  onDismiss,
}: {
  toasts: readonly LcToastItem[];
  onDismiss: (id: string) => void;
}) {
  if (toasts.length === 0) return null;
  return (
    <div className="lc-kit-toast-stack" aria-live="polite" aria-label="Notifications">
      {toasts.map((t) => (
        <div key={t.id} className="lc-kit-toast">
          <div>
            <strong>{t.title}</strong>
            {t.body && <div>{t.body}</div>}
          </div>
          <LcButton variant="secondary" aria-label="Dismiss notification" onClick={() => onDismiss(t.id)}>
            <LcIcon name="close" size={14} />
          </LcButton>
        </div>
      ))}
    </div>
  );
}
