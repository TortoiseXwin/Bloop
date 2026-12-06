import { ReactNode, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { X } from 'lucide-react';
import s from './Modal.module.css';

type Size = 'sm' | 'md' | 'lg';
type Variant = 'center' | 'bottom-sheet';

interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title?: string;
  size?: Size;
  variant?: Variant;
  zIndex?: number;
  children: ReactNode;
}

export default function Modal({
  isOpen,
  onClose,
  title,
  size = 'md',
  variant = 'center',
  zIndex,
  children,
}: ModalProps) {
  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  const backdropClass = [
    s.backdrop,
    variant === 'bottom-sheet' ? s.bottomSheet : '',
  ]
    .filter(Boolean)
    .join(' ');

  const panelClass = [s.panel, s[size]].join(' ');

  return createPortal(
    <AnimatePresence>
      {isOpen && (
        <motion.div
          className={backdropClass}
          style={zIndex ? { zIndex } : undefined}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          onClick={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
        >
          <motion.div
            className={panelClass}
            initial={variant === 'bottom-sheet' ? { y: '100%' } : { scale: 0.94, opacity: 0 }}
            animate={variant === 'bottom-sheet' ? { y: 0 } : { scale: 1, opacity: 1 }}
            exit={variant === 'bottom-sheet' ? { y: '100%' } : { scale: 0.94, opacity: 0 }}
            transition={{ type: 'spring', damping: 26, stiffness: 320 }}
            role="dialog"
            aria-modal="true"
            aria-label={title}
          >
            {title && (
              <div className={s.header}>
                <h2 className={s.title}>{title}</h2>
                <button className={s.closeBtn} onClick={onClose} aria-label="Close">
                  <X size={18} />
                </button>
              </div>
            )}
            <div className={s.body}>{children}</div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
}
