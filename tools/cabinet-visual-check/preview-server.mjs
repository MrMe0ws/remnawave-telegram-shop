// Живой просмотр собранного кабинета на подставных данных, чтобы потыкать руками.
// node preview-server.mjs <dist> <фикстура.json> [порт]
// Всё под /cabinet/api отвечает из фикстуры (неизвестный путь — {}), остальное — статика dist.
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'

const [distArg, fixturesArg, portArg = '5600'] = process.argv.slice(2)
const dist = path.resolve(distArg)
const fixtures = {
  '/auth/refresh': { access_token: 'stub', token_type: 'Bearer', expires_in: 3600 },
  '/me': { id: 1, email: 'admin@example.com', email_verified: true, language: 'ru', providers: ['password'], has_telegram_link: true, has_password: true, is_admin: true, customer_id: 1 },
  '/admin/bootstrap': { providers: {}, features: {} },
  ...JSON.parse(fs.readFileSync(path.resolve(fixturesArg), 'utf8')),
}
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.json': 'application/json', '.webp': 'image/webp' }

http
  .createServer((req, res) => {
    const url = (req.url ?? '/').split('?')[0]
    if (url.startsWith('/cabinet/api/')) {
      const p = url.slice('/cabinet/api'.length)
      res.writeHead(200, { 'Content-Type': 'application/json' })
      return res.end(JSON.stringify(fixtures[p] ?? {}))
    }
    let file = path.join(dist, url.replace(/^\/cabinet/, ''))
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(dist, 'index.html')
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] ?? 'application/octet-stream' })
    res.end(fs.readFileSync(file))
  })
  .listen(Number(portArg), () => console.log(`http://localhost:${portArg}/cabinet/admin/nodes`))
