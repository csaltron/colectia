'use client';

import { buttonPrimary } from './ui';
import { Menu, MenuOption } from './menu';

export interface RegisterOption {
  title: string;
  hint?: string;
  onSelect: () => void;
}

/**
 * Único botón de acción de la barra superior. Con una sola opción disponible
 * (según el rol) actúa directo; con varias, despliega el menú.
 */
export function RegisterMenu({ options }: { options: RegisterOption[] }) {
  if (options.length === 0) return null;
  if (options.length === 1) {
    const [o] = options;
    return (
      <button type="button" onClick={o.onSelect} className={buttonPrimary}>
        + {o.title}
      </button>
    );
  }
  return (
    <Menu
      label="Registrar"
      align="responsive"
      buttonClass={buttonPrimary}
      trigger={(open) => (
        <>
          + Registrar
          <svg aria-hidden="true" viewBox="0 0 24 24" className={`h-4 w-4 transition-transform duration-[120ms] ${open ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="m6 9 6 6 6-6" />
          </svg>
        </>
      )}
    >
      {(close) =>
        options.map((o) => (
          <MenuOption
            key={o.title}
            title={o.title}
            hint={o.hint}
            onSelect={() => {
              close();
              o.onSelect();
            }}
          />
        ))
      }
    </Menu>
  );
}
