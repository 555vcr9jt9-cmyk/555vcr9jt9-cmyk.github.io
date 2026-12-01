import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3'
import { HttpError } from './http'

const globalForS3 = globalThis as unknown as { kbS3?: S3Client }

function bucket() {
  const name = process.env.S3_BUCKET
  if (!name) throw new HttpError(500, '未設定物件儲存：缺少 S3_BUCKET')
  return name
}

function client() {
  if (globalForS3.kbS3) return globalForS3.kbS3
  const accessKeyId = process.env.S3_ACCESS_KEY_ID
  const secretAccessKey = process.env.S3_SECRET_ACCESS_KEY
  if (!accessKeyId || !secretAccessKey) {
    throw new HttpError(500, '未設定物件儲存：缺少 S3 存取金鑰')
  }
  const next = new S3Client({
    region: process.env.S3_REGION ?? 'us-east-1',
    endpoint: process.env.S3_ENDPOINT,
    forcePathStyle: process.env.S3_FORCE_PATH_STYLE !== 'false',
    credentials: { accessKeyId, secretAccessKey },
  })
  globalForS3.kbS3 = next
  return next
}

export async function putObject(key: string, body: Uint8Array, contentType: string) {
  await client().send(new PutObjectCommand({
    Bucket: bucket(),
    Key: key,
    Body: body,
    ContentType: contentType,
  }))
}

export async function getObjectBytes(key: string): Promise<Uint8Array> {
  const result = await client().send(new GetObjectCommand({ Bucket: bucket(), Key: key }))
  if (!result.Body) throw new HttpError(404, '檔案不存在')
  return result.Body.transformToByteArray()
}

export async function deleteObject(key: string) {
  await client().send(new DeleteObjectCommand({ Bucket: bucket(), Key: key }))
}
