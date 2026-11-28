import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateBucketCommand,
  CreateMultipartUploadCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
  UploadPartCommand,
} from '@aws-sdk/client-s3';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import zlib from 'node:zlib';

const LOCAL_STORAGE_ROOT = path.resolve(process.cwd(), '.local_storage');
const TEMP_UPLOAD_ROOT = path.resolve(LOCAL_STORAGE_ROOT, 'tmp_uploads');
const SINGLE_PUT_MAX_BYTES = 5 * 1024 * 1024; // 5 MB (S3 min multipart part size)
const verifiedBuckets = new Set<string>();

function getRustFsConfig() {
  const endpointRaw = (process.env.RUSTFS_ENDPOINT || '').trim();
  const bucket = (process.env.RUSTFS_BUCKET || '').trim();
  const region = (process.env.RUSTFS_REGION || 'us-east-1').trim() || 'us-east-1';
  const accessKeyId = (process.env.ACCESS_KEY || '').trim();
  const secretAccessKey = (process.env.ACCESS_SECRET || '').trim();

  return { endpointRaw, bucket, region, accessKeyId, secretAccessKey };
}

function isRustFsConfigured(): boolean {
  const cfg = getRustFsConfig();
  return Boolean(cfg.endpointRaw && cfg.bucket && cfg.accessKeyId && cfg.secretAccessKey);
}

function normalizeEndpoint(endpointRaw: string): string {
  const withScheme = /^https?:\/\//i.test(endpointRaw) ? endpointRaw : `http://${endpointRaw}`;
  const parsed = new URL(withScheme);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Invalid RUSTFS_ENDPOINT protocol (must be http or https)');
  }
  return parsed.toString().replace(/\/+$/, '');
}

function formatStorageError(prefix: string, err: unknown): string {
  if (!err || typeof err !== 'object') {
    return `${prefix}: ${String(err || 'Unknown error')}`;
  }
  const e = err as {
    name?: string;
    Code?: string;
    code?: string;
    message?: string;
    $metadata?: { httpStatusCode?: number };
  };
  const code = e.Code || e.code || e.name;
  const status = e.$metadata?.httpStatusCode;
  const tags = [code, status ? `HTTP ${status}` : undefined].filter(Boolean).join(', ');
  const msg = e.message || 'Unknown storage error';
  return tags ? `${prefix} (${tags}): ${msg}` : `${prefix}: ${msg}`;
}

function getS3Client(): { client: S3Client; bucket: string } | null {
  if (!isRustFsConfigured()) return null;
  const cfg = getRustFsConfig();
  const endpoint = normalizeEndpoint(cfg.endpointRaw);

  const client = new S3Client({
    endpoint,
    region: cfg.region,
    credentials: {
      accessKeyId: cfg.accessKeyId,
      secretAccessKey: cfg.secretAccessKey,
    },
    forcePathStyle: true,
    // Disable AWS SDK v3 default flexible CRC32 / trailing checksum headers,
    // which RustFS and many S3-compatible servers reject on PutObject / UploadPart.
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
    requestHandler: {
      connectionTimeout: 15_000,
      requestTimeout: 45_000,
      httpAgent: new http.Agent({ keepAlive: false }),
      httpsAgent: new https.Agent({ keepAlive: false }),
    },
  });

  return { client, bucket: cfg.bucket };
}

function isNoSuchBucketError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: string; Code?: string; $metadata?: { httpStatusCode?: number } };
  const code = e.Code || e.name;
  return code === 'NoSuchBucket' || (e.$metadata?.httpStatusCode === 404 && code === 'NotFound');
}

async function tryCreateBucket(client: S3Client, bucket: string): Promise<void> {
  if (verifiedBuckets.has(bucket)) return;
  try {
    await client.send(new CreateBucketCommand({ Bucket: bucket }));
  } catch (createErr: unknown) {
    const ce = createErr as {
      name?: string;
      Code?: string;
      $metadata?: { httpStatusCode?: number };
    };
    const cStatus = ce?.$metadata?.httpStatusCode;
    const cCode = ce?.Code || ce?.name;
    if (
      cStatus !== 409 &&
      cCode !== 'BucketAlreadyOwnedByYou' &&
      cCode !== 'BucketAlreadyExists'
    ) {
      throw createErr;
    }
  }
  verifiedBuckets.add(bucket);
}

function resolveSafeLocalPath(objectKey: string): string {
  const sanitized = objectKey.replace(/[^a-zA-Z0-9/_\-.]/g, '_').replace(/^\/+/, '');
  const resolved = path.resolve(LOCAL_STORAGE_ROOT, sanitized);
  if (!resolved.startsWith(LOCAL_STORAGE_ROOT + path.sep)) {
    throw new Error('Invalid object storage key');
  }
  return resolved;
}

export async function putObject(
  key: string,
  body: Buffer | string,
  contentType: string
): Promise<{ key: string; backend: 'rustfs' | 'local' }> {
  const buf = typeof body === 'string' ? Buffer.from(body, 'utf-8') : body;
  const s3 = getS3Client();

  if (s3) {
    const isAlreadyArchive =
      contentType === 'application/zip' ||
      key.toLowerCase().endsWith('.zip') ||
      key.toLowerCase().endsWith('.gz') ||
      (buf.length >= 2 && buf[0] === 0x1f && buf[1] === 0x8b);
    const uploadBuf = isAlreadyArchive ? buf : zlib.gzipSync(buf);

    const sendPut = () =>
      s3.client.send(
        new PutObjectCommand({
          Bucket: s3.bucket,
          Key: key,
          Body: uploadBuf,
          ContentLength: uploadBuf.length,
          ContentType: contentType,
          ...(isAlreadyArchive ? {} : { ContentEncoding: 'gzip' }),
        })
      );

    try {
      try {
        await sendPut();
      } catch (firstErr) {
        if (isNoSuchBucketError(firstErr)) {
          await tryCreateBucket(s3.client, s3.bucket);
          await sendPut();
        } else {
          throw firstErr;
        }
      }
      verifiedBuckets.add(s3.bucket);
      return { key, backend: 'rustfs' };
    } catch (err) {
      console.error('RustFS PutObject failed:', err);
      throw new Error(formatStorageError('Failed to upload artifact to RustFS storage', err), {
        cause: err,
      });
    }
  }

  const targetPath = resolveSafeLocalPath(key);
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  fs.writeFileSync(targetPath, buf);
  return { key, backend: 'local' };
}

export function getSafeTempUploadPath(jobId: string): string {
  const safeId = jobId.replace(/[^a-zA-Z0-9_-]/g, '_');
  fs.mkdirSync(TEMP_UPLOAD_ROOT, { recursive: true });
  const resolved = path.resolve(TEMP_UPLOAD_ROOT, `${safeId}.part`);
  if (!resolved.startsWith(TEMP_UPLOAD_ROOT + path.sep)) {
    throw new Error('Invalid temp upload path');
  }
  return resolved;
}

export async function putFileStream(
  key: string,
  sourceFilePath: string,
  contentType: string,
  onProgress?: (loadedBytes: number, totalBytes: number) => void
): Promise<{ key: string; backend: 'rustfs' | 'local' }> {
  const stat = fs.statSync(sourceFilePath);
  const totalBytes = stat.size;
  const s3 = getS3Client();

  if (s3) {
    const runUpload = async () => {
      // For small files (single .kicad_sym, .kicad_mod, or small .zip <= 16 MB),
      // use standard single-request PutObject with explicit ContentLength.
      if (totalBytes <= SINGLE_PUT_MAX_BYTES) {
        const fileBuffer = await fs.promises.readFile(sourceFilePath);
        const isArchive =
          contentType === 'application/zip' ||
          key.toLowerCase().endsWith('.zip') ||
          key.toLowerCase().endsWith('.gz') ||
          (fileBuffer.length >= 2 &&
            ((fileBuffer[0] === 0x50 && fileBuffer[1] === 0x4b) ||
              (fileBuffer[0] === 0x1f && fileBuffer[1] === 0x8b)));
        const uploadBuf = isArchive ? fileBuffer : zlib.gzipSync(fileBuffer);

        await s3.client.send(
          new PutObjectCommand({
            Bucket: s3.bucket,
            Key: key,
            Body: uploadBuf,
            ContentLength: uploadBuf.length,
            ContentType: contentType,
            ...(isArchive ? {} : { ContentEncoding: 'gzip' }),
          })
        );
        if (onProgress) onProgress(totalBytes, totalBytes);
        return;
      }

      // For archives > 5 MB (e.g. 26 MB – 825 MB .zip), upload via explicit S3 multipart parts (5 MB each)
      // with explicit ContentLength, fresh connections (keepAlive: false), and per-part retries.
      const PART_SIZE = 5 * 1024 * 1024;
      const totalParts = Math.ceil(totalBytes / PART_SIZE);
      const createRes = await s3.client.send(
        new CreateMultipartUploadCommand({
          Bucket: s3.bucket,
          Key: key,
          ContentType: contentType,
        }),
        { abortSignal: AbortSignal.timeout(30_000) }
      );
      const uploadId = createRes.UploadId;
      if (!uploadId) {
        throw new Error('RustFS did not return an UploadId for multipart upload');
      }

      const completedParts: { ETag?: string; PartNumber: number }[] = [];
      const fh = await fs.promises.open(sourceFilePath, 'r');
      let uploadedBytes = 0;

      try {
        let partNumber = 1;
        while (uploadedBytes < totalBytes) {
          const remaining = totalBytes - uploadedBytes;
          const chunkLen = Math.min(PART_SIZE, remaining);
          const partBuf = Buffer.allocUnsafe(chunkLen);
          const { bytesRead } = await fh.read(partBuf, 0, chunkLen, uploadedBytes);
          if (bytesRead <= 0) break;
          const bodyBuf = bytesRead === chunkLen ? partBuf : partBuf.subarray(0, bytesRead);

          let partRes: { ETag?: string } | undefined;
          let lastPartErr: unknown;
          for (let attempt = 1; attempt <= 3; attempt++) {
            try {
              partRes = await s3.client.send(
                new UploadPartCommand({
                  Bucket: s3.bucket,
                  Key: key,
                  UploadId: uploadId,
                  PartNumber: partNumber,
                  Body: bodyBuf,
                  ContentLength: bodyBuf.length,
                }),
                { abortSignal: AbortSignal.timeout(45_000) }
              );
              break;
            } catch (partErr) {
              lastPartErr = partErr;
              console.warn(
                `RustFS UploadPart ${partNumber}/${totalParts} attempt ${attempt} failed:`,
                partErr instanceof Error ? partErr.message : String(partErr)
              );
              if (attempt < 3) {
                await new Promise((r) => setTimeout(r, attempt * 1000));
              }
            }
          }
          if (!partRes) {
            throw lastPartErr instanceof Error
              ? lastPartErr
              : new Error(`Failed uploading part ${partNumber}/${totalParts}`);
          }

          completedParts.push({ ETag: partRes.ETag, PartNumber: partNumber });
          uploadedBytes += bodyBuf.length;
          partNumber += 1;
          if (onProgress) onProgress(uploadedBytes, totalBytes);
        }

        await s3.client.send(
          new CompleteMultipartUploadCommand({
            Bucket: s3.bucket,
            Key: key,
            UploadId: uploadId,
            MultipartUpload: { Parts: completedParts },
          }),
          { abortSignal: AbortSignal.timeout(60_000) }
        );
      } catch (mpErr) {
        await s3.client
          .send(
            new AbortMultipartUploadCommand({
              Bucket: s3.bucket,
              Key: key,
              UploadId: uploadId,
            })
          )
          .catch(() => {});
        throw mpErr;
      } finally {
        await fh.close();
      }
    };

    try {
      try {
        await runUpload();
      } catch (firstErr) {
        if (isNoSuchBucketError(firstErr)) {
          await tryCreateBucket(s3.client, s3.bucket);
          await runUpload();
        } else {
          throw firstErr;
        }
      }
      verifiedBuckets.add(s3.bucket);
      return { key, backend: 'rustfs' };
    } catch (err) {
      console.error('RustFS Upload failed:', err);
      throw new Error(formatStorageError('Failed to stream archive to RustFS storage', err), {
        cause: err,
      });
    }
  }

  const targetPath = resolveSafeLocalPath(key);
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });

  await new Promise<void>((resolve, reject) => {
    let copied = 0;
    const rs = fs.createReadStream(sourceFilePath, { highWaterMark: 1024 * 1024 });
    const ws = fs.createWriteStream(targetPath);

    rs.on('data', (chunk) => {
      copied += Buffer.isBuffer(chunk) ? chunk.length : Buffer.byteLength(chunk);
      if (onProgress) onProgress(copied, totalBytes);
    });
    rs.on('error', reject);
    ws.on('error', reject);
    ws.on('finish', resolve);
    rs.pipe(ws);
  });

  return { key, backend: 'local' };
}

export async function getObject(key: string): Promise<Buffer | null> {
  const s3 = getS3Client();

  if (s3) {
    try {
      const resp = await s3.client.send(
        new GetObjectCommand({
          Bucket: s3.bucket,
          Key: key,
        })
      );
      if (!resp.Body) return null;
      const chunks: Uint8Array[] = [];
      for await (const chunk of resp.Body as AsyncIterable<Uint8Array>) {
        chunks.push(chunk);
      }
      const rawBuf = Buffer.concat(chunks);
      const isGzipped =
        resp.ContentEncoding?.toLowerCase().includes('gzip') ||
        (!key.toLowerCase().endsWith('.gz') &&
          rawBuf.length >= 2 &&
          rawBuf[0] === 0x1f &&
          rawBuf[1] === 0x8b);
      return isGzipped ? zlib.gunzipSync(rawBuf) : rawBuf;
    } catch (err) {
      console.error('RustFS GetObject failed:', err);
      return null;
    }
  }

  const targetPath = resolveSafeLocalPath(key);
  if (!fs.existsSync(targetPath)) return null;
  return fs.readFileSync(targetPath);
}

export async function deleteObject(key: string): Promise<void> {
  const s3 = getS3Client();
  if (s3) {
    try {
      await s3.client.send(
        new DeleteObjectCommand({
          Bucket: s3.bucket,
          Key: key,
        })
      );
      return;
    } catch (err) {
      console.error('RustFS DeleteObject failed:', err);
      return;
    }
  }

  const targetPath = resolveSafeLocalPath(key);
  if (fs.existsSync(targetPath)) {
    fs.unlinkSync(targetPath);
  }
}

export function getStorageConfigSummary() {
  const cfg = getRustFsConfig();
  return {
    provider: isRustFsConfigured() ? 'RustFS S3' : 'Local Workspace Vault',
    bucket: cfg.bucket || 'local-vault',
    region: cfg.region,
    configured: isRustFsConfigured(),
  };
}
