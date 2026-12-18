import { describe, expect, it } from 'vitest';
import { createFamilySchema, normalizeFamilyName, parseFamilyImport, RoleDescription } from './index.js';

const name = (s: string) => {
  const r = normalizeFamilyName(s);
  return r.ok ? r.name : `ERROR: ${r.message}`;
};

describe('nombre homogéneo de familia', () => {
  it('agrega "Familia" y corrige mayúsculas y espacios', () => {
    expect(name('pérez  gonzález')).toBe('Familia Pérez González');
    expect(name('FAMILIA MUÑOZ')).toBe('Familia Muñoz');
    expect(name('  familia   soto ')).toBe('Familia Soto');
  });

  it('respeta partículas, guion y apóstrofo', () => {
    expect(name('de la fuente rojas')).toBe('Familia De la Fuente Rojas');
    expect(name('pérez de arce')).toBe('Familia Pérez de Arce');
    expect(name("o'higgins pérez-cotapos")).toBe("Familia O'Higgins Pérez-Cotapos");
  });

  it('admite un nombre entre paréntesis para distinguir familias con el mismo apellido', () => {
    expect(name('castro (cristian)')).toBe('Familia Castro (Cristian)');
    expect(name('Familia Castro González ( ana maría )')).toBe('Familia Castro González (Ana María)');
    expect(name('Castro ()')).toMatch(/^ERROR: Entre paréntesis/);
    expect(name('Castro (3°B)')).toMatch(/^ERROR: Entre paréntesis/);
    expect(name('(Cristian)')).toMatch(/^ERROR/);
  });

  it('rechaza números, signos, vacío o demasiados apellidos', () => {
    expect(name('Familia')).toMatch(/^ERROR/);
    expect(name('Pérez 2')).toMatch(/^ERROR: El nombre solo admite letras/);
    expect(name('Pérez.')).toMatch(/^ERROR/);
    expect(name('Uno Dos Tres Cuatro')).toMatch(/^ERROR: Usa como máximo/);
  });

  it('el esquema devuelve el nombre normalizado', () => {
    expect(createFamilySchema.parse({ displayName: 'rojas' })).toEqual({ displayName: 'Familia Rojas' });
    expect(createFamilySchema.safeParse({ displayName: 'Rojas!' }).success).toBe(false);
  });

  it('la importación normaliza y reporta filas inválidas', () => {
    const res = parseFamilyImport([['Familia', 'Correo'], ['pérez', ''], ['Curso 3B', '']]);
    expect(res.rows.map((r) => r.displayName)).toEqual(['Familia Pérez']);
    expect(res.errors[0].message).toMatch(/Curso 3B/);
  });

  it('cada rol tiene una descripción', () => {
    expect(Object.keys(RoleDescription).sort()).toEqual(['ADMIN', 'BOARD', 'GUARDIAN', 'TREASURER']);
  });
});
