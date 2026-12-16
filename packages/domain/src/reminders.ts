import { formatClp, sumClp, type Clp } from './money.js';

/** Aporte con saldo por cobrar, tal como lo entrega la API. */
export interface DueItem {
  concept: string;
  /** Fecha ISO (AAAA-MM-DD). */
  dueDate: string;
  pending: Clp;
}

/** Días de anticipación con que se avisa una cuota por vencer. */
export const REMINDER_DAYS_BEFORE = 3;
/** Recordatorio automático: como máximo uno por familia cada 7 días. */
export const REMINDER_MIN_DAYS_AUTO = 7;
/** Envío manual: como máximo uno por familia al día, para evitar dobles clics. */
export const REMINDER_MIN_DAYS_MANUAL = 1;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Fecha de hoy en Chile (AAAA-MM-DD), sin depender de la zona del servidor. */
export function todayInChile(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

function addDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  return new Date(d.getTime() + days * DAY_MS).toISOString().slice(0, 10);
}

/**
 * Aportes que corresponde recordar: con saldo pendiente y vencidos o por vencer
 * dentro de los próximos días. Ordenados por vencimiento.
 */
export function selectDueForReminder<T extends DueItem>(items: readonly T[], today: string, daysBefore = REMINDER_DAYS_BEFORE): T[] {
  const limit = addDays(today, daysBefore);
  return items.filter((i) => i.pending > 0 && i.dueDate.slice(0, 10) <= limit).sort((a, b) => a.dueDate.localeCompare(b.dueDate));
}

/** Respeta la cadencia mínima entre recordatorios a una misma familia. */
export function canRemindFamily(lastSentAt: Date | null | undefined, now: Date, minDays: number): boolean {
  if (!lastSentAt) return true;
  return now.getTime() - lastSentAt.getTime() >= minDays * DAY_MS - 60 * 60 * 1000; // 1 h de holgura para el cron diario
}

const shortDate = (iso: string) => {
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${d}-${m}-${y}`;
};

/** Líneas "Cuota marzo: $10.000 (vence 31-03-2027)" y total. */
export function describeDue(items: readonly DueItem[], today?: string): { lines: string[]; total: Clp } {
  const lines = items.map((i) => {
    const overdue = today !== undefined && i.dueDate.slice(0, 10) < today;
    return `${i.concept}: ${formatClp(i.pending)} (${overdue ? 'venció' : 'vence'} ${shortDate(i.dueDate)})`;
  });
  return { lines, total: sumClp(items.map((i) => i.pending)) };
}

/**
 * Mensaje de cobro para WhatsApp. Solo menciona a la familia destinataria:
 * nunca lista deudas de otras familias (Ley 19.628).
 */
export function whatsappReminderText(input: { familyName: string; groupName: string; items: readonly DueItem[]; link?: string; today?: string }): string {
  const { lines, total } = describeDue(input.items, input.today);
  return [
    `Hola, ${input.familyName}. Te escribo como tesorería de ${input.groupName}.`,
    'Según nuestros registros tienes pendiente:',
    ...lines.map((l) => `• ${l}`),
    `Total: ${formatClp(total)}.`,
    input.link ? `Puedes ver el detalle e informar tu pago en ${input.link}` : '',
    'Si ya pagaste, avísame y lo reviso. ¡Gracias!',
  ]
    .filter(Boolean)
    .join('\n');
}

/**
 * Enlace wa.me sin número: WhatsApp abre el mensaje y la persona elige el contacto.
 * Así no se guardan teléfonos (minimización de datos).
 */
export function whatsappUrl(text: string): string {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}
