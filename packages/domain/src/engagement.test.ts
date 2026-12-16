import { describe, expect, it } from 'vitest';
import {
  can,
  canRemindFamily,
  parseCsv,
  parseFamilyImport,
  Permission,
  reportPaymentSchema,
  reviewPaymentReportSchema,
  selectDueForReminder,
  todayInChile,
  whatsappReminderText,
  whatsappUrl,
} from './index.js';

describe('recordatorios', () => {
  const items = [
    { id: 'a', concept: 'Cuota abril', dueDate: '2027-04-30', pending: 10_000 },
    { id: 'b', concept: 'Cuota marzo', dueDate: '2027-03-31', pending: 6_000 },
    { id: 'c', concept: 'Cuota pagada', dueDate: '2027-03-31', pending: 0 },
    { id: 'd', concept: 'Cuota mayo', dueDate: '2027-05-31', pending: 10_000 },
  ];

  it('elige vencidas y por vencer en 3 días, con saldo pendiente', () => {
    expect(selectDueForReminder(items, '2027-04-27').map((i) => i.id)).toEqual(['b', 'a']);
    expect(selectDueForReminder(items, '2027-04-26').map((i) => i.id)).toEqual(['b']);
    expect(selectDueForReminder(items, '2027-03-01')).toEqual([]);
  });

  it('respeta la cadencia mínima por familia', () => {
    const now = new Date('2027-04-10T12:00:00Z');
    expect(canRemindFamily(null, now, 7)).toBe(true);
    expect(canRemindFamily(new Date('2027-04-05T12:00:00Z'), now, 7)).toBe(false);
    expect(canRemindFamily(new Date('2027-04-03T12:30:00Z'), now, 7)).toBe(true); // holgura de 1 h
    expect(canRemindFamily(new Date('2027-04-09T11:00:00Z'), now, 1)).toBe(true);
  });

  it('calcula el día en Chile, no en UTC', () => {
    // 02:00 UTC del 1 de abril = 22:00 o 23:00 del 31 de marzo en Santiago.
    expect(todayInChile(new Date('2027-04-01T02:00:00Z'))).toBe('2027-03-31');
  });
});

describe('WhatsApp', () => {
  it('arma un mensaje solo con la deuda de la familia y un enlace wa.me sin número', () => {
    const text = whatsappReminderText({
      familyName: 'Familia Pérez',
      groupName: '3° Básico A',
      items: [{ concept: 'Cuota marzo', dueDate: '2027-03-31', pending: 6_000 }],
      link: 'https://colectia.cl/g/1/p/2',
      today: '2027-04-02',
    });
    expect(text).toContain('Familia Pérez');
    expect(text).toContain('Cuota marzo: $6.000 (venció 31-03-2027)');
    expect(text).toContain('Total: $6.000.');
    const url = whatsappUrl(text);
    expect(url.startsWith('https://wa.me/?text=')).toBe(true);
    expect(decodeURIComponent(url.slice('https://wa.me/?text='.length))).toBe(text);
  });
});

describe('importar familias', () => {
  it('usa encabezados, normaliza correos y reporta errores por línea', () => {
    const res = parseFamilyImport([
      ['Correo apoderado', 'Familia'],
      ['ANA@correo.cl', 'Familia  Pérez'],
      ['', 'Familia Soto'],
      ['malo', 'Familia Rojas'],
      ['', 'familia perez'],
      ['', ''],
      ['', 'X'],
    ]);
    expect(res.rows).toEqual([
      { line: 2, displayName: 'Familia Pérez', email: 'ana@correo.cl' },
      { line: 3, displayName: 'Familia Soto', email: undefined },
    ]);
    expect(res.errors.map((e) => e.line)).toEqual([4, 5, 7]);
  });

  it('sin encabezado toma la columna A como nombre y la B como correo', () => {
    const res = parseFamilyImport([['Familia Díaz', 'd@x.cl']]);
    expect(res.rows).toEqual([{ line: 1, displayName: 'Familia Díaz', email: 'd@x.cl' }]);
  });

  it('lee CSV con punto y coma (Excel en español) y comillas', () => {
    expect(parseCsv('﻿Familia;Correo\r\n"Familia ""Tito"" Paz";t@x.cl\nFamilia Uno;\n')).toEqual([
      ['Familia', 'Correo'],
      ['Familia "Tito" Paz', 't@x.cl'],
      ['Familia Uno', ''],
    ]);
    expect(parseCsv('a,b\n1,2')).toEqual([['a', 'b'], ['1', '2']]);
  });
});

describe('pagos informados', () => {
  it('solo el apoderado (y el administrador) informa pagos', () => {
    expect(can(['GUARDIAN'], Permission.PAYMENTS_REPORT)).toBe(true);
    expect(can(['BOARD'], Permission.PAYMENTS_REPORT)).toBe(false);
  });

  it('valida monto entero desde multipart y exige motivo al rechazar', () => {
    expect(reportPaymentSchema.parse({ contributionId: 'c', amount: '6000', paidOn: '2027-03-05' }).amount).toBe(6000);
    expect(reportPaymentSchema.safeParse({ contributionId: 'c', amount: '60.5', paidOn: '2027-03-05' }).success).toBe(false);
    expect(reviewPaymentReportSchema.safeParse({ decision: 'REJECT', reason: '' }).success).toBe(false);
    expect(reviewPaymentReportSchema.safeParse({ decision: 'APPROVE' }).success).toBe(true);
  });
});
