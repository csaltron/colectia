import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { Storage } from '@google-cloud/storage';

/** Almacenamiento de comprobantes. Local en desarrollo; Cloud Storage en producción. */
export abstract class ReceiptStorage {
  abstract put(key: string, data: Buffer, mimeType: string): Promise<void>;
  abstract get(key: string): Promise<Buffer>;
  /** Borra el archivo. No falla si ya no existe. */
  abstract delete(key: string): Promise<void>;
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

  async delete(key: string) {
    await rm(this.path(key), { force: true });
  }
}

/**
 * Bucket privado de Cloud Storage. Las credenciales salen de la cuenta de servicio de
 * Cloud Run (Application Default Credentials); no hay llaves en el código ni en variables.
 * Los archivos nunca se exponen con URL pública: la API los entrega tras validar permisos.
 */
export class GcsReceiptStorage extends ReceiptStorage {
  private readonly bucket;

  constructor(bucketName: string, storage = new Storage()) {
    super();
    this.bucket = storage.bucket(bucketName);
  }

  async put(key: string, data: Buffer, mimeType: string) {
    // ifGenerationMatch: 0 impide sobrescribir un comprobante existente.
    await this.bucket.file(key).save(data, { contentType: mimeType, resumable: false, preconditionOpts: { ifGenerationMatch: 0 } });
  }

  async get(key: string) {
    const [data] = await this.bucket.file(key).download();
    return data;
  }

  async delete(key: string) {
    await this.bucket.file(key).delete({ ignoreNotFound: true });
  }
}

export function receiptStorageFromEnv(env: NodeJS.ProcessEnv = process.env): ReceiptStorage {
  const driver = env.STORAGE_DRIVER ?? 'local';
  if (driver === 'gcs') {
    if (!env.GCS_BUCKET) throw new Error('Falta GCS_BUCKET');
    return new GcsReceiptStorage(env.GCS_BUCKET);
  }
  if (driver === 'local') {
    // Excepción explícita para demos: el disco del contenedor se borra al redesplegar y con él los comprobantes.
    if (env.NODE_ENV === 'production' && env.ALLOW_EPHEMERAL_STORAGE !== 'true') {
      throw new Error('STORAGE_DRIVER=local no se permite en producción (el contenedor no tiene disco persistente). Para una demo, define ALLOW_EPHEMERAL_STORAGE=true');
    }
    return new LocalReceiptStorage();
  }
  throw new Error(`STORAGE_DRIVER desconocido: ${driver}`);
}
