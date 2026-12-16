// ПРОТОТИП: фикстура нод с сертификатами доменов (на основе admin-nodes-detail.json).
const fs = require('fs')
const f = JSON.parse(fs.readFileSync(__dirname + '/fixtures/admin-nodes-detail.json', 'utf8'))
const iso = (days) => new Date(Date.UTC(2026, 10, 30, 12) + days * 864e5 + 36e5).toISOString()
const C = (domain, source, days, extra = {}) => ({
  domain, port: 443, source, watch: true, issuer: "Let's Encrypt",
  days_left: days, expires_at: days == null ? null : iso(days), checked_at: '2026-11-30T11:02:00Z', via: 'node',
  ...extra,
})
const off = (domain, source, extra = {}) => ({ domain, port: 443, source, watch: false, days_left: null, expires_at: null, checked_at: null, ...extra })
const certs = {
  n1: [C('se1.dodo-vpn.net', 'profile', 64, { source_name: 'vless-ws' })],
  n2: [
    C('de1.dodo-vpn.net', 'profile', 12, { source_name: 'vless-ws' }),
    C('cdn-de.dodo-vpn.net', 'host', 71, { source_name: 'DE xhttp' }),
    off('front-de.dodo-vpn.net', 'host', { source_name: 'DE CDN' }),
  ],
  n3: [C('de2.dodo-vpn.net', 'profile', 5)],
  n4: [C('de3.dodo-vpn.net', 'profile', -1)],
  n5: [off('bypass-de-node01.cdn-edge.example.com', 'address')],
  n6: [C('ee1.dodo-vpn.net', 'profile', 88), C('node-ee.dodo-vpn.net', 'manual', 120, { port: 8443, issuer: 'ZeroSSL', via: 'dns' })],
  n7: [C('pl1.dodo-vpn.net', 'profile', 43)],
  n8: [C('hk1.dodo-vpn.net', 'profile', null, { error: 'timeout', expires_at: null })],
  n9: [C('ru1.dodo-vpn.net', 'profile', 25)],
  n10: [],
  n11: [C('de4.dodo-vpn.net', 'profile', 150)],
}
// Значки «мир / РФ / РКН», как на проде: у каждой ноды своя цель в «Статусах серверов».
const st = (s, ok, total) => ({ state: s, ok, total })
const OK = { world: st('ok', 9, 9), russia: st('ok', 9, 9), registry: st('ok', 1, 1) }
const checks = {
  n1: OK, n2: OK, n3: { ...OK, russia: st('partial', 6, 9) }, n4: OK,
  n5: { world: st('ok', 9, 9), russia: st('ok', 9, 9) },
  n6: OK, n7: { ...OK, registry: st('bad', 0, 1) }, n8: { ...OK, russia: st('bad', 0, 9) },
  n9: { world: st('bad', 0, 9), russia: st('bad', 0, 9), registry: st('ok', 1, 1) },
  n11: OK,
}
f['/admin/status/targets'] = {
  targets: Object.keys(checks).map((id) => ({
    id: 't' + id, name: id, address: '', enabled: true, node_uuid: id,
    kind: id === 'n5' ? 'bypass' : 'regular', interval_min: 20,
  })),
  checks: Object.fromEntries(Object.entries(checks).map(([id, c]) => ['t' + id, c])),
}
f['/admin/nodes/certs'] = {
  nodes: Object.fromEntries(
    Object.entries(certs)
      .map(([id, l]) => [id, l.filter((c) => c.watch).map(({ domain, port, days_left, error }) => ({ domain, port, days_left, error }))])
      .filter(([, l]) => l.length),
  ),
}
for (const [id, l] of Object.entries(certs)) f[`/admin/nodes/${id}/certs`] = { items: l, hidden: id === 'n2' ? 1 : 0 }
fs.writeFileSync(__dirname + '/fixtures/admin-nodes-certs.json', JSON.stringify(f, null, 1))
console.log('ok')
