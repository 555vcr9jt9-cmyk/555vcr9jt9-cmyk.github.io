import { Readable, PassThrough } from 'node:stream'
import multer, { MulterError } from 'multer'
import { HttpError } from './http'

export interface MultipartFile {
  field: string
  name: string
  mime: string
  buffer: Buffer
}

export interface MultipartBody {
  fields: Record<string, string>
  files: MultipartFile[]
}

interface MulterFile {
  fieldname: string
  originalname: string
  mimetype: string
  buffer: Buffer
}

const MB = 1024 * 1024

/**
 * App Router 的 Request 沒有 Express 的 req/res，這裡把 Web Request 包成
 * Node 可讀流再交給 multer，讓上傳仍由 multer/busboy 解析。
 */
export async function parseMultipart(
  request: Request,
  limits: { fileSize?: number; files?: number } = {},
): Promise<MultipartBody> {
  const contentType = request.headers.get('content-type') ?? ''
  if (!contentType.toLowerCase().startsWith('multipart/form-data')) {
    throw new HttpError(415, '請以 multipart/form-data 上傳檔案')
  }
  if (!request.body) throw new HttpError(400, '沒有收到上傳內容')

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: limits.fileSize ?? 60 * MB,
      files: limits.files ?? 12,
      fieldSize: 8 * MB,
    },
  }).any()

  const stream = new PassThrough() as PassThrough & {
    headers?: Record<string, string>
    method?: string
    url?: string
    body?: Record<string, string>
    files?: MulterFile[]
  }
  stream.headers = {
    'content-type': contentType,
    ...(request.headers.get('content-length')
      ? { 'content-length': request.headers.get('content-length') as string }
      : { 'transfer-encoding': 'chunked' }),
  }
  stream.method = request.method
  stream.url = new URL(request.url).pathname

  const parsed = new Promise<MultipartBody>((resolve, reject) => {
    upload(stream as never, {} as never, (error: unknown) => {
      if (error) {
        if (error instanceof MulterError) {
          const status = error.code === 'LIMIT_FILE_SIZE' ? 413 : 400
          const message = error.code === 'LIMIT_FILE_SIZE' ? '單一檔案超過大小限制' : `上傳解析失敗：${error.code}`
          reject(new HttpError(status, message))
          return
        }
        reject(new HttpError(400, error instanceof Error ? error.message : '上傳解析失敗'))
        return
      }
      const files = (stream.files ?? []).map((file) => ({
        field: file.fieldname,
        name: file.originalname || 'unnamed',
        mime: file.mimetype || 'application/octet-stream',
        buffer: file.buffer,
      }))
      const fields: Record<string, string> = {}
      for (const [key, value] of Object.entries(stream.body ?? {})) {
        fields[key] = typeof value === 'string' ? value : String(value)
      }
      resolve({ fields, files })
    })
  })

  Readable.fromWeb(request.body as never).pipe(stream)
  return parsed
}
