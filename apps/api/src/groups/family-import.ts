import { BadRequestException } from '@nestjs/common';
import { parseCsv } from '@colectia/domain';
import ExcelJS from 'exceljs';

export const MAX_IMPORT_BYTES = 2 * 1024 * 1024;

const isZip = (b: Buffer) => b.length > 4 && b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04;

function cellText(v: ExcelJS.CellValue): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'object') {
    if ('text' in v && typeof v.text === 'string') return v.text; // hipervínculo (correo)
    if ('richText' in v) return v.richText.map((r) => r.text).join('');
    if ('result' in v) return String(v.result ?? ''); // fórmula
    if (v instanceof Date) return v.toISOString().slice(0, 10);
  }
  return String(v);
}

/** Convierte un .xlsx o .csv en una tabla de texto. Se decide por contenido, no por extensión. */
export async function readTable(buffer: Buffer): Promise<string[][]> {
  if (isZip(buffer)) {
    const wb = new ExcelJS.Workbook();
    try {
      await wb.xlsx.load(buffer as unknown as ExcelJS.Buffer);
    } catch {
      throw new BadRequestException('No se pudo leer el Excel. Guárdalo como .xlsx o .csv.');
    }
    const ws = wb.worksheets[0];
    if (!ws) return [];
    const out: string[][] = [];
    ws.eachRow({ includeEmpty: true }, (row) => {
      const values = Array.isArray(row.values) ? row.values.slice(1) : [];
      out.push(values.map((v) => cellText(v as ExcelJS.CellValue).trim()));
    });
    return out;
  }
  const text = buffer.toString('utf8');
  if (text.includes('\u0000')) throw new BadRequestException('Formato no permitido. Usa .xlsx o .csv.');
  return parseCsv(text);
}
