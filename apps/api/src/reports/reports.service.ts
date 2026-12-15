import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { buildReport, formatClp, SurplusDestinationLabel, type Report, type ReportMovement, type SurplusDestination } from '@colectia/domain';
import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import { PrismaService } from '../prisma/prisma.service.js';

const iso = (d: Date) => d.toISOString().slice(0, 10);
const shortDate = (s: string) => {
  const [y, m, d] = s.split('-');
  return `${d}-${m}-${y}`;
};

export interface ReportContext {
  report: Report;
  groupName: string;
  schoolName: string;
  year: number;
  generatedAt: Date;
  closure: { finalBalance: number; notes: string | null; createdAt: Date; allocations: { destination: SurplusDestination; amount: number; note: string | null }[] } | null;
}

@Injectable()
export class ReportsService {
  constructor(private readonly prisma: PrismaService) {}

  async build(groupId: string, periodId: string, from?: string, to?: string): Promise<ReportContext> {
    const period = await this.prisma.period.findFirst({ where: { id: periodId, groupId }, include: { group: { include: { school: true } }, closure: { include: { allocations: true } } } });
    if (!period) throw new NotFoundException('Período no encontrado.');
    const f = from ?? `${period.year}-01-01`;
    const t = to ?? `${period.year}-12-31`;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(f) || !/^\d{4}-\d{2}-\d{2}$/.test(t) || f > t) throw new BadRequestException('Rango de fechas inválido.');

    const movements = await this.prisma.movement.findMany({
      where: { periodId },
      include: { category: { select: { name: true } }, contribution: { select: { concept: true } }, _count: { select: { receipts: true } } },
    });
    const rows: ReportMovement[] = movements.map((m) => ({
      id: m.id,
      type: m.type,
      amount: m.amount,
      status: m.status,
      occurredOn: iso(m.occurredOn),
      description: m.description,
      category: m.category?.name ?? 'Cuotas y aportes',
      receipts: m._count.receipts,
      voidReason: m.voidReason,
    }));
    return {
      report: buildReport(period.openingBalance, rows, f, t),
      groupName: period.group.name,
      schoolName: period.group.school.name,
      year: period.year,
      generatedAt: new Date(),
      closure: period.closure,
    };
  }

  /** Rendición en PDF (A4). Usa Helvetica: cubre tildes y ñ. */
  pdf(ctx: ReportContext): Promise<Buffer> {
    const { report: r } = ctx;
    const doc = new PDFDocument({ size: 'A4', margin: 48, info: { Title: `Rendición ${ctx.groupName} ${shortDate(r.from)} a ${shortDate(r.to)}`, Author: 'Colectia' } });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    const done = new Promise<Buffer>((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));

    const INDIGO = '#1E3A8A';
    const GREEN = '#006C4A';
    const RED = '#BA1A1A';
    const MUTED = '#444651';
    const left = doc.page.margins.left;
    const width = doc.page.width - left - doc.page.margins.right;

    doc.fillColor(INDIGO).font('Helvetica-Bold').fontSize(18).text('Rendición de cuentas');
    doc.fillColor('#1A1B21').font('Helvetica').fontSize(11).text(`${ctx.groupName} · ${ctx.schoolName}`);
    doc.fillColor(MUTED).fontSize(9).text(`Período informado: ${shortDate(r.from)} al ${shortDate(r.to)} · Generado el ${shortDate(iso(ctx.generatedAt))} con Colectia`);
    doc.moveDown(1);

    const summary: [string, number, string][] = [
      ['Saldo inicial', r.initialBalance, '#1A1B21'],
      ['Ingresos', r.totalIncome, GREEN],
      ['Egresos', r.totalExpense, RED],
      ['Saldo final', r.finalBalance, r.finalBalance < 0 ? RED : INDIGO],
    ];
    const boxW = width / 4;
    const y0 = doc.y;
    summary.forEach(([label, value, color], i) => {
      const x = left + i * boxW;
      doc.roundedRect(x + 2, y0, boxW - 4, 48, 6).strokeColor('#C5C5D3').lineWidth(0.8).stroke();
      doc.fillColor(MUTED).font('Helvetica').fontSize(8).text(label, x + 10, y0 + 8, { width: boxW - 20 });
      doc.fillColor(color).font('Helvetica-Bold').fontSize(13).text(formatClp(value), x + 10, y0 + 22, { width: boxW - 20 });
    });
    doc.x = left;
    doc.y = y0 + 64;

    const section = (title: string) => {
      if (doc.y > doc.page.height - 120) doc.addPage();
      doc.moveDown(0.6).fillColor(INDIGO).font('Helvetica-Bold').fontSize(12).text(title, left, doc.y);
      doc.moveDown(0.3);
    };
    const table = (cols: { label: string; w: number; align?: 'left' | 'right' }[], data: { cells: string[]; color?: string }[]) => {
      const drawRow = (cells: string[], opts: { bold?: boolean; color?: string; fill?: string }) => {
        const heights = cells.map((c, i) => doc.font(opts.bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(8.5).heightOfString(c, { width: cols[i].w * width - 8 }));
        const h = Math.max(...heights) + 8;
        if (doc.y + h > doc.page.height - doc.page.margins.bottom) doc.addPage();
        const y = doc.y;
        if (opts.fill) doc.rect(left, y, width, h).fill(opts.fill);
        let x = left;
        cells.forEach((c, i) => {
          doc.fillColor(opts.color ?? '#1A1B21').font(opts.bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(8.5)
            .text(c, x + 4, y + 4, { width: cols[i].w * width - 8, align: cols[i].align ?? 'left' });
          x += cols[i].w * width;
        });
        doc.moveTo(left, y + h).lineTo(left + width, y + h).strokeColor('#E3E1E9').lineWidth(0.5).stroke();
        doc.y = y + h;
      };
      drawRow(cols.map((c) => c.label), { bold: true, color: MUTED, fill: '#F4F3FA' });
      data.forEach((row) => drawRow(row.cells, { color: row.color }));
    };

    section('Resumen por categoría');
    table(
      [{ label: 'Tipo', w: 0.2 }, { label: 'Categoría', w: 0.5 }, { label: 'Total', w: 0.3, align: 'right' }],
      r.byCategory.length
        ? r.byCategory.map((c) => ({ cells: [c.type === 'INCOME' ? 'Ingreso' : 'Egreso', c.category, formatClp(c.total)] }))
        : [{ cells: ['—', 'Sin movimientos en el período', ''] }],
    );

    section('Detalle de movimientos');
    table(
      [
        { label: 'Fecha', w: 0.13 },
        { label: 'Descripción', w: 0.37 },
        { label: 'Categoría', w: 0.22 },
        { label: 'Respaldo', w: 0.1 },
        { label: 'Monto', w: 0.18, align: 'right' },
      ],
      r.rows.map((m) => ({
        cells: [shortDate(m.occurredOn), m.description, m.category, m.receipts ? `Sí (${m.receipts})` : 'No', `${m.type === 'INCOME' ? '+' : '-'}${formatClp(m.amount)}`],
      })),
    );
    if (r.withoutReceipt > 0) {
      doc.moveDown(0.4).fillColor('#95491C').font('Helvetica').fontSize(8.5)
        .text(`${r.withoutReceipt} egreso(s) sin comprobante adjunto.`, left, doc.y);
    }

    if (r.voided.length) {
      section('Movimientos anulados');
      table(
        [{ label: 'Fecha', w: 0.13 }, { label: 'Descripción', w: 0.37 }, { label: 'Motivo', w: 0.32 }, { label: 'Monto', w: 0.18, align: 'right' }],
        r.voided.map((m) => ({ cells: [shortDate(m.occurredOn), m.description, m.voidReason ?? '', formatClp(m.amount)], color: MUTED })),
      );
    }

    if (ctx.closure) {
      section('Cierre del período y destino de excedentes');
      doc.fillColor('#1A1B21').font('Helvetica').fontSize(9)
        .text(`Período cerrado el ${shortDate(iso(ctx.closure.createdAt))} con saldo final ${formatClp(ctx.closure.finalBalance)}.`, left, doc.y);
      doc.moveDown(0.4);
      if (ctx.closure.allocations.length) {
        table(
          [{ label: 'Destino', w: 0.4 }, { label: 'Detalle', w: 0.4 }, { label: 'Monto', w: 0.2, align: 'right' }],
          ctx.closure.allocations.map((a) => ({ cells: [SurplusDestinationLabel[a.destination], a.note ?? '', formatClp(a.amount)] })),
        );
      }
      if (ctx.closure.notes) doc.moveDown(0.4).fillColor(MUTED).fontSize(8.5).text(ctx.closure.notes, left, doc.y);
    }

    doc.end();
    return done;
  }

  async xlsx(ctx: ReportContext): Promise<Buffer> {
    const { report: r } = ctx;
    const wb = new ExcelJS.Workbook();
    wb.creator = 'Colectia';
    const clp = '"$"#,##0;[Red]-"$"#,##0';

    const res = wb.addWorksheet('Resumen');
    res.addRows([
      ['Rendición de cuentas'],
      [`${ctx.groupName} · ${ctx.schoolName}`],
      [`Período informado: ${shortDate(r.from)} al ${shortDate(r.to)}`],
      [],
      ['Saldo inicial', r.initialBalance],
      ['Ingresos', r.totalIncome],
      ['Egresos', r.totalExpense],
      ['Saldo final', r.finalBalance],
      [],
      ['Tipo', 'Categoría', 'Total'],
      ...r.byCategory.map((c) => [c.type === 'INCOME' ? 'Ingreso' : 'Egreso', c.category, c.total]),
    ]);
    res.getCell('A1').font = { bold: true, size: 14, color: { argb: 'FF1E3A8A' } };
    for (const row of [5, 6, 7, 8]) res.getCell(`B${row}`).numFmt = clp;
    res.getRow(10).font = { bold: true };
    res.getColumn(3).numFmt = clp;
    res.columns.forEach((c, i) => (c.width = [18, 30, 16][i] ?? 12));

    const det = wb.addWorksheet('Movimientos');
    det.columns = [
      { header: 'Fecha', key: 'date', width: 12 },
      { header: 'Tipo', key: 'type', width: 10 },
      { header: 'Descripción', key: 'desc', width: 40 },
      { header: 'Categoría', key: 'cat', width: 24 },
      { header: 'Comprobantes', key: 'rec', width: 14 },
      { header: 'Monto', key: 'amount', width: 14, style: { numFmt: clp } },
      { header: 'Estado', key: 'status', width: 12 },
      { header: 'Motivo anulación', key: 'reason', width: 30 },
    ];
    det.getRow(1).font = { bold: true };
    for (const m of [...r.rows, ...r.voided]) {
      det.addRow({
        date: shortDate(m.occurredOn),
        type: m.type === 'INCOME' ? 'Ingreso' : 'Egreso',
        desc: m.description,
        cat: m.category,
        rec: m.receipts,
        amount: m.type === 'INCOME' ? m.amount : -m.amount,
        status: m.status === 'VOIDED' ? 'Anulado' : 'Confirmado',
        reason: m.voidReason ?? '',
      });
    }
    return Buffer.from(await wb.xlsx.writeBuffer());
  }
}
