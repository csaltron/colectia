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

export function invitationEmail(to: string, link: string, groupName: string, schoolName: string): MailMessage {
  const where = `${groupName} · ${schoolName}`;
  return {
    to,
    subject: `Te invitaron a ${groupName} en Colectia`,
    text: `Te invitaron a ver las finanzas de ${where} en Colectia.\nAcepta aquí (vale 14 días):\n${link}`,
    html: layout(`Te invitaron a ${groupName}`, `Te invitaron a ver las finanzas de ${escape(where)} en Colectia. La invitación vale 14 días.`, {
      label: 'Aceptar invitación',
      href: link,
    }),
  };
}
