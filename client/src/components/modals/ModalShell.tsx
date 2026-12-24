import React, { useEffect, useId, useRef } from 'react';
import { X } from 'lucide-react';
const modalCloseStack: Array<{ id: string; close: () => void }> = [];

interface ModalShellProps {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  maxWidth?: string;
  drawer?: boolean;
  zIndex?: string;
}

export const ModalShell: React.FC<ModalShellProps> = ({
  title,
  onClose,
  children,
  maxWidth = 'max-w-[440px]',
  drawer = false,
  zIndex = 'z-50',
}) => {
  const modalId = useId();
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const entry = { id: modalId, close: () => closeRef.current() };
    modalCloseStack.push(entry);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const top = modalCloseStack[modalCloseStack.length - 1];
      if (top && top.id === modalId) {
        e.stopImmediatePropagation();
        top.close();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      const idx = modalCloseStack.findIndex((m) => m.id === modalId);
      if (idx >= 0) modalCloseStack.splice(idx, 1);
    };
  }, [modalId]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className={`fixed inset-0 ${zIndex} flex justify-center ${
        drawer
          ? 'bg-black/20 items-end p-0 sm:px-4'
          : 'bg-black/55 backdrop-blur-md items-end sm:items-center p-0 sm:p-4'
      }`}
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        className={`w-full ${maxWidth} ${
          drawer ? 'max-h-[55dvh] rounded-t-3xl' : 'max-h-[90dvh] rounded-t-3xl sm:rounded-3xl'
        } glass-modal flex flex-col overflow-hidden pb-[env(safe-area-inset-bottom)]`}
      >
        <div className="h-12 px-4 border-b border-black/5 dark:border-white/10 flex items-center justify-between shrink-0">
          <span className="text-[15px] font-semibold text-tg-text truncate">{title}</span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть"
            className="w-9 h-9 rounded-full flex items-center justify-center text-tg-muted hover:text-tg-text hover:bg-tg-hover transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-4 flex-1 min-h-0 overflow-y-auto space-y-3">{children}</div>
      </div>
    </div>
  );
};

/* ==================== REUSABLE CONFIRM MODAL ==================== */
export const ConfirmModal: React.FC<{
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}> = ({
  open,
  title,
  description,
  confirmLabel = 'Подтвердить',
  cancelLabel = 'Отмена',
  danger = true,
  onConfirm,
  onCancel,
}) => {
  if (!open) return null;
  return (
    <ModalShell title={title} onClose={onCancel} maxWidth="max-w-[380px]">
      <p className="text-[13.5px] text-tg-muted leading-relaxed">{description}</p>
      <div className="flex items-center justify-end gap-2 pt-2">
        <button
          type="button"
          onClick={onCancel}
          className="h-9 px-4 rounded-xl glass-btn text-[13px] font-medium text-tg-text hover:brightness-105"
        >
          {cancelLabel}
        </button>
        <button
          type="button"
          onClick={onConfirm}
          className={`h-9 px-4 rounded-xl text-[13px] font-semibold transition ${
            danger
              ? 'bg-rose-600 hover:bg-rose-500 text-white'
              : 'glass-btn-accent hover:brightness-105'
          }`}
        >
          {confirmLabel}
        </button>
      </div>
    </ModalShell>
  );
};
