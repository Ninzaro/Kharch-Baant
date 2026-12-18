import React, { useEffect, useRef, useCallback, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useDragControls, type PanInfo } from 'motion/react';
import { haptics } from '../lib/haptics';

/**
 * BaseModal
 * Reusable accessible modal wrapper providing:
 * - Portal rendering
 * - Backdrop + scroll lock
 * - Escape & backdrop close (configurable)
 * - Focus capture & restoration
 * - Standard header/body/footer layout
 *
 * Styling uses design-system tokens only (bg-card, border-border, text-foreground, …).
 * On phones it opens as a bottom sheet that can be dragged down to close;
 * on wider screens it is a centred panel.
 */
export interface BaseModalProps {
  open: boolean;
  onClose: () => void;
  title?: React.ReactNode;
  description?: React.ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl' | 'full';
  showCloseButton?: boolean;
  closeOnBackdrop?: boolean;
  closeOnEsc?: boolean;
  initialFocusRef?: React.RefObject<HTMLElement>;
  ariaLabel?: string; // used only if no visible title provided
  footer?: React.ReactNode; // custom footer (actions)
  className?: string; // extra panel classes
  children: React.ReactNode;
  afterOpen?: () => void; // fired after first focus frame
  beforeClose?: (proceed: () => void) => void; // intercept close (e.g. unsaved changes)
}

/**
 * One scroll lock for all open modals. Each modal used to save and restore
 * body overflow itself, so when two were open (group settings + delete
 * confirm) and closed in the same render, the second one put back the
 * "hidden" it had saved and the home page could no longer scroll.
 * Now the page unlocks only when the last open modal closes.
 */
let openModalCount = 0;
let overflowBeforeLock = '';

export function lockBodyScroll(): () => void {
  if (openModalCount === 0) overflowBeforeLock = document.body.style.overflow;
  openModalCount += 1;
  document.body.style.overflow = 'hidden';
  let released = false;
  return () => {
    if (released) return;
    released = true;
    openModalCount = Math.max(0, openModalCount - 1);
    if (openModalCount === 0) document.body.style.overflow = overflowBeforeLock;
  };
}

const PHONE_QUERY = '(max-width: 639px)';

function subscribePhone(onChange: () => void): () => void {
  if (typeof window === 'undefined' || !window.matchMedia) return () => {};
  const mq = window.matchMedia(PHONE_QUERY);
  mq.addEventListener?.('change', onChange);
  return () => mq.removeEventListener?.('change', onChange);
}

function isPhoneNow(): boolean {
  return typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia(PHONE_QUERY).matches;
}

/** True on phone-sized screens, where pop-ups open as bottom sheets. */
export function useIsPhone(): boolean {
  return useSyncExternalStore(subscribePhone, isPhoneNow, () => false);
}

/** Spring used by every sheet so they all move alike. */
export const SHEET_SPRING = { type: 'spring', damping: 34, stiffness: 380, mass: 0.9 } as const;

/** Whether a downward drag on a sheet should close it. */
export function shouldDismissSheet(info: PanInfo): boolean {
  return info.offset.y > 120 || info.velocity.y > 600;
}

const SIZE_CLASS: Record<NonNullable<BaseModalProps['size']>, string> = {
  sm: 'max-w-sm',
  md: 'max-w-md',
  lg: 'max-w-lg',
  xl: 'max-w-2xl',
  full: 'w-full h-full m-0 rounded-none',
};

export const BaseModal: React.FC<BaseModalProps> = ({
  open,
  onClose,
  title,
  description,
  size = 'md',
  showCloseButton = true,
  closeOnBackdrop = true,
  closeOnEsc = true,
  initialFocusRef,
  ariaLabel,
  footer,
  className = '',
  children,
  afterOpen,
  beforeClose,
}) => {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const lastFocusedRef = useRef<HTMLElement | null>(null);
  const isPhone = useIsPhone();
  const dragControls = useDragControls();
  const titleId = useRef(`modal-title-${Math.random().toString(36).slice(2)}`);
  const descId = useRef(`modal-desc-${Math.random().toString(36).slice(2)}`);

  const reallyClose = useCallback(() => {
    onClose();
  }, [onClose]);

  const requestClose = useCallback(() => {
    if (beforeClose) return beforeClose(reallyClose);
    reallyClose();
  }, [beforeClose, reallyClose]);

  // Escape key handling
  useEffect(() => {
    if (!open || !closeOnEsc) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        requestClose();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [open, closeOnEsc, requestClose]);

  // Body scroll lock (shared by every open modal, see lockBodyScroll)
  useEffect(() => {
    if (!open) return;
    return lockBodyScroll();
  }, [open]);

  // Focus management (capture & restore)
  useEffect(() => {
    if (open) {
      lastFocusedRef.current = document.activeElement as HTMLElement | null;
      const focusTarget =
        initialFocusRef?.current || panelRef.current?.querySelector<HTMLElement>('[data-autofocus]');
      requestAnimationFrame(() => {
        focusTarget?.focus();
        afterOpen?.();
      });
    } else if (lastFocusedRef.current) {
      lastFocusedRef.current.focus();
    }
  }, [open, initialFocusRef, afterOpen]);

  // Ensure portal root exists
  let root = typeof document !== 'undefined' ? document.getElementById('modal-root') : null;
  if (!root && typeof document !== 'undefined') {
    root = document.createElement('div');
    root.id = 'modal-root';
    document.body.appendChild(root);
  }
  if (!root) return null;

  const asSheet = isPhone && size !== 'full';
  const panelBase = asSheet
    ? 'relative bg-card text-card-foreground border-t border-border rounded-t-[28px] shadow-2xl flex flex-col max-h-[92vh] w-full'
    : 'relative bg-card text-card-foreground border border-border rounded-2xl shadow-2xl flex flex-col max-h-[90vh] w-full';

  const startDrag = (e: React.PointerEvent) => {
    if (asSheet) dragControls.start(e);
  };

  const onDragEnd = (_e: unknown, info: PanInfo) => {
    if (shouldDismissSheet(info)) {
      haptics.light();
      requestClose();
    }
  };

  const content = (
    <AnimatePresence>
      {open && (
        <div
          key="modal"
          className={`fixed inset-0 z-50 flex justify-center ${asSheet ? 'items-end' : 'items-center p-page'}`}
          role="dialog"
          aria-modal="true"
          aria-labelledby={title ? titleId.current : undefined}
          aria-describedby={description ? descId.current : undefined}
          aria-label={!title && ariaLabel ? ariaLabel : undefined}
        >
          <motion.div
            className="absolute inset-0 bg-overlay/60"
            onClick={() => closeOnBackdrop && requestClose()}
            aria-hidden
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
          />
          <motion.div
            ref={panelRef}
            className={`${panelBase} ${asSheet ? '' : SIZE_CLASS[size]} ${size === 'full' || asSheet ? '' : 'mx-auto'} ${className}`}
            tabIndex={-1}
            initial={asSheet ? { y: '100%' } : { opacity: 0, scale: 0.96, y: 8 }}
            animate={asSheet ? { y: 0 } : { opacity: 1, scale: 1, y: 0 }}
            exit={asSheet ? { y: '100%' } : { opacity: 0, scale: 0.97, y: 6 }}
            transition={asSheet ? SHEET_SPRING : { duration: 0.18, ease: [0.32, 0.72, 0, 1] }}
            drag={asSheet ? 'y' : false}
            dragControls={dragControls}
            dragListener={false}
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0.05, bottom: 0.9 }}
            onDragEnd={onDragEnd}
          >
            {asSheet && (
              <div
                className="flex justify-center pt-2.5 pb-1 shrink-0 touch-none cursor-grab"
                onPointerDown={startDrag}
                aria-hidden
              >
                <span className="h-1.5 w-10 rounded-full bg-muted-foreground/30" />
              </div>
            )}
            {(title || showCloseButton) && (
              <div
                className={`flex items-start justify-between px-6 shrink-0 ${asSheet ? 'pt-1 pb-3 touch-none' : 'py-4 border-b border-border'}`}
                onPointerDown={startDrag}
              >
                {title && (
                  <h2 id={titleId.current} className="text-xl font-bold text-foreground tracking-tight">
                    {title}
                  </h2>
                )}
                {showCloseButton && (
                  <button
                    type="button"
                    onClick={requestClose}
                    onPointerDown={(e) => e.stopPropagation()}
                    aria-label="Close dialog"
                    className="ml-4 inline-flex h-9 w-9 items-center justify-center rounded-full bg-muted text-muted-foreground hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    ×
                  </button>
                )}
              </div>
            )}
            {description && (
              <p id={descId.current} className="px-6 pt-1 text-sm text-muted-foreground shrink-0">
                {description}
              </p>
            )}
            <div className="px-6 py-5 overflow-y-auto overscroll-contain custom-scrollbar min-h-0">{children}</div>
            {footer && (
              <div
                className={`px-6 py-4 border-t border-border flex justify-end gap-3 shrink-0 bg-card ${asSheet ? 'safe-area-bottom' : ''}`}
              >
                {footer}
              </div>
            )}
            {asSheet && !footer && <div className="safe-area-bottom shrink-0" aria-hidden />}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );

  return createPortal(content, root);
};

export default BaseModal;
