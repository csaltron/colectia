import { hasLink } from '@colectia/domain';
import type { MailMessage } from './mailer.js';

const escape = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

function layout(title: string, body: string, cta: { label: string; href: string }) {
  return `<!doctype html><html lang="es"><body style="margin:0;background:#F8FAFC;font-family:Arial,sans-serif;color:#0F172A">
<div style="max-width:480px;margin:32px auto;background:#fff;border:1px solid #C5C5D3;border-radius:16px;padding:32px">
<p style="margin:0 0 24px;font-weight:700;color:#1E3A8A;font-size:18px">Colectia</p>
<h1 style="font-size:20px;margin:0 0 12px">${escape(title)}</h1>
<p style="line-height:1.5;margin:0 0 24px">${body}</p>
<a href="${escape(cta.href)}" style="display:inline-block;background:#1E3A8A;color:#fff;text-decoration:none;padding:12px 20px;border-radius:12px;font-weight:600">${escape(cta.label)}</a>
<p style="font-size:12px;color:#64748B;margin:24px 0 0">Si no esperabas este correo, puedes ignorarlo.</p>
</div></body></html>`;
}

export function loginEmail(to: string, link: string): MailMessage {
  return {
    to,
    subject: 'Tu enlace para entrar a Colectia',
    text: `Entra a Colectia con este enlace (vale 15 minutos y sirve una sola vez):\n${link}\n\nSi no lo pediste, ignora este correo.`,
    html: layout('Entra a Colectia', 'Este enlace vale 15 minutos y sirve una sola vez.', { label: 'Entrar', href: link }),
  };
}

/** Quién invita, para que la persona pueda reconocerlo. El correo está comprobado; el nombre lo escribió esa cuenta. */
export function inviterLabel(inviter: { name: string | null; email: string }): string {
  const name = inviter.name?.trim();
  return name && !hasLink(name) ? `${name} (${inviter.email})` : inviter.email;
}

/** `inviter` es null si invita el soporte de Colectia. */
export function invitationEmail(to: string, link: string, groupName: string, schoolName: string, inviter: { name: string | null; email: string } | null): MailMessage {
  const where = `${groupName} · ${schoolName}`;
  const who = inviter ? inviterLabel(inviter) : 'El equipo de Colectia';
  const detail = `${who} te invitó a ver las finanzas de ${where} en Colectia.`;
  const caution = inviter ? 'Si no conoces a esa persona, no aceptes la invitación.' : '';
  return {
    to,
    subject: `Te invitaron a ${groupName} en Colectia`,
    text: [detail, caution, `Acepta aquí (vale 14 días):\n${link}`].filter(Boolean).join('\n'),
    html: layout(`Te invitaron a ${groupName}`, escape(`${detail} La invitación vale 14 días. ${caution}`.trim()), {
      label: 'Aceptar invitación',
      href: link,
    }),
  };
}

/** Recordatorio de cuotas pendientes. Solo incluye la deuda de la familia destinataria. */
export function reminderEmail(to: string, input: { familyName: string; groupName: string; lines: string[]; total: string; link: string }): MailMessage {
  const list = input.lines.map((l) => `<li style="margin:0 0 4px">${escape(l)}</li>`).join('');
  return {
    to,
    subject: `Cuotas pendientes de ${input.familyName} en ${input.groupName}`,
    text: [
      `Hola, ${input.familyName}. Tesorería de ${input.groupName} te recuerda que tienes pendiente:`,
      ...input.lines.map((l) => `- ${l}`),
      `Total: ${input.total}`,
      '',
      `Revisa el detalle o informa tu pago con el comprobante aquí: ${input.link}`,
      'Si ya pagaste, informa el pago para que tesorería lo valide.',
    ].join('\n'),
    html: layout(
      'Tienes cuotas pendientes',
      `Tesorería de ${escape(input.groupName)} te recuerda lo pendiente de ${escape(input.familyName)}:</p><ul style="padding-left:20px;margin:0 0 12px">${list}</ul><p style="margin:0 0 24px"><strong>Total: ${escape(input.total)}</strong>. Si ya pagaste, informa el pago con tu comprobante para que tesorería lo valide.`,
      { label: 'Ver e informar pago', href: input.link },
    ),
  };
}

/** Aviso al apoderado de que su pago informado fue aprobado o rechazado. */
export function paymentReviewedEmail(
  to: string,
  input: { approved: boolean; concept: string; amount: string; groupName: string; reason?: string; link: string },
): MailMessage {
  const title = input.approved ? 'Tu pago fue aprobado' : 'Tu pago informado fue rechazado';
  const detail = input.approved
    ? `Tesorería de ${input.groupName} registró tu pago de ${input.amount} por ${input.concept}.`
    : `Tesorería de ${input.groupName} rechazó tu pago informado de ${input.amount} por ${input.concept}. Motivo: ${input.reason ?? 'sin motivo'}.`;
  return {
    to,
    subject: `${title} · ${input.groupName}`,
    text: `${detail}\n\n${input.link}`,
    html: layout(title, escape(detail), { label: 'Ver mis cuotas', href: input.link }),
  };
}

/** Constancia de que la cuenta se eliminó. Es el último correo que recibe esa dirección. */
export function accountDeletedEmail(to: string, link: string): MailMessage {
  const detail = 'Eliminamos tu nombre y tu correo. Los comprobantes de pago que enviaste se borran cuando se cierra su período; los de períodos ya cerrados se borraron. Los movimientos del curso se conservan sin tus datos.';
  return {
    to,
    subject: 'Tu cuenta de Colectia fue eliminada',
    text: `${detail}\n\nQué se elimina y qué se conserva: ${link}`,
    html: layout('Tu cuenta fue eliminada', escape(detail), { label: 'Ver el detalle', href: link }),
  };
}

/**
 * Avisos a la administración de Colectia. Llevan solo el curso: quién es y qué escribió se ven en
 * la app, para no sacar datos personales por correo.
 */
export function platformNoticeEmail(to: string, input: { title: string; detail: string; link: string }): MailMessage {
  return {
    to,
    subject: input.title,
    text: `${input.detail}\n\n${input.link}`,
    html: layout(input.title, escape(input.detail), { label: 'Ver en Colectia', href: input.link }),
  };
}

/** Respuesta a quien pidió crear un curso. */
export function moreCoursesReviewedEmail(to: string, input: { approved: boolean; link: string }): MailMessage {
  const title = input.approved ? 'Ya puedes crear tu curso' : 'No aprobamos tu solicitud';
  const detail = input.approved
    ? 'Aprobamos tu solicitud. Entra a Colectia con este mismo correo y toca «+ Crear curso».'
    : 'Revisamos tu solicitud para crear un curso y no la aprobamos. Si crees que es un error, escribe a contacto@colectia.cl.';
  return {
    to,
    subject: `${title} · Colectia`,
    text: `${detail}\n\n${input.link}`,
    html: layout(title, escape(detail), { label: 'Entrar a Colectia', href: input.link }),
  };
}
