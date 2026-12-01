// 無 Docker 時的本地 S3 相容服務（僅供開發）：node scripts/dev-s3.cjs
const S3rver = require('s3rver')

new S3rver({
  port: Number(process.env.S3_DEV_PORT ?? 9000),
  address: '127.0.0.1',
  directory: process.env.S3_DEV_DIR ?? '/opt/s3-data',
  configureBuckets: [{ name: process.env.S3_DEV_BUCKET ?? 'kb-books' }],
}).run((error, address) => {
  if (error) {
    console.error(error)
    process.exit(1)
  }
  console.log(`S3 dev server: ${address}`)
})
