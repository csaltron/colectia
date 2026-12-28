'use client';

import { useEffect, useRef, useState } from 'react';

const ALIGN = { left: 'left-0', right: 'right-0', responsive: 'left-0 sm:left-auto sm:right-0' };

/**
 * Menú desplegable accesible: se cierra con clic afuera, con Escape o al elegir una opción.
 * `trigger` recibe el estado y devuelve el contenido del botón.
 */
export function Menu({
  label,
  buttonClass,
  trigger,
  align = 'right',
  width = 'w-64',
  children,
}: {
  label: string;
  buttonClass: string;
  trigger: (open: boolean) => React.ReactNode;
  /** `responsive`: a la izquierda en móvil, a la derecha desde `sm`. */
  align?: keyof typeof ALIGN;
  width?: string;
  children: (close: () => void) => React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const outside = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', outside);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', outside);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button type="button" aria-label={label} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)} className={buttonClass}>
        {trigger(open)}
      </button>
      {open && (
        <div
          role="menu"
          className={`absolute ${ALIGN[align]} mt-2 ${width} rounded-lg border border-outline-variant/60 bg-surface-container-lowest shadow-card p-gutter-sm z-30 flex flex-col gap-1`}
        >
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}

export const menuItem = 'text-left px-2 py-2 rounded-md text-body-md text-on-surface hover:bg-surface-container-low';

/** Opción con título y una línea de ayuda. */
export function MenuOption({ title, hint, onSelect }: { title: string; hint?: string; onSelect: () => void }) {
  return (
    <button role="menuitem" type="button" onClick={onSelect} className={`${menuItem} flex flex-col`}>
      <span className="text-label-lg">{title}</span>
      {hint && <span className="text-label-sm font-normal text-on-surface-variant">{hint}</span>}
    </button>
  );
}
