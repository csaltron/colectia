import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

/** Almacenamiento de comprobantes. Local en desarrollo; Cloud Storage en producción (pendiente). */
export abstract class ReceiptStorage {
  abstract put(key: string, data: Buffer, mimeType: string): Promise<void>;
  abstract get(key: string): Promise<Buffer>;
}

export class LocalReceiptStorage extends ReceiptStorage {
  private readonly root = resolve(process.env.UPLOAD_DIR ?? '.uploads');

  private path(key: string) {
    const p = resolve(join(this.root, key));
    if (!p.startsWith(this.root + '/')) throw new Error('Clave de archivo inválida');
    return p;
  }

  async put(key: string, data: Buffer) {
    const p = this.path(key);
    await mkdir(dirname(p), { recursive: true });
    await writeFile(p, data, { flag: 'wx' });
  }

  get(key: string) {
    return readFile(this.path(key));
  }
}
