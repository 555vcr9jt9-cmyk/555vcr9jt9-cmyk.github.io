import { existsSync } from 'node:fs'
import path from 'node:path'
import { createWorker, type Worker } from 'tesseract.js'

let workerPromise: Promise<Worker> | null = null
let queue: Promise<unknown> = Promise.resolve()

function bundledLangPath(): string | undefined {
  const override = process.env.TESSERACT_LANG_PATH?.trim()
  if (override) return override
  for (const candidate of ['assets/ocr-data', 'public/ocr-data']) {
    const dir = path.join(process.cwd(), candidate)
    if (existsSync(path.join(dir, 'chi_tra.traineddata'))) return dir
  }
  return undefined
}

async function getWorker(): Promise<Worker> {
  if (!workerPromise) {
    const langPath = bundledLangPath()
    workerPromise = createWorker('chi_tra+eng', 1, {
      gzip: false,
      cacheMethod: 'none',
      ...(langPath ? { langPath } : {}),
    })
  }
  return workerPromise
}

function tidy(text: string): string {
  return text
    .replace(/\r/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/([\u3400-\u9fff]) (?=[\u3400-\u9fff])/g, '$1')
    .replace(/([\u3400-\u9fff])\s*,\s*/g, '$1，')
    .replace(/([\u3400-\u9fff])\s*:\s*/g, '$1：')
    .replace(/([\u3400-\u9fff])\s*;\s*/g, '$1；')
    .trim()
}

/** 內建 Tesseract OCR：繁體中文 + 英文，單 worker 串行執行以控制記憶體。 */
export async function ocrImageViaTesseract(buffer: Buffer): Promise<string> {
  const run = queue.then(async () => {
    const worker = await getWorker()
    const { data } = await worker.recognize(buffer)
    return tidy(data.text)
  })
  queue = run.catch(() => undefined)
  return run
}
