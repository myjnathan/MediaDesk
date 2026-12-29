/** Read-only commands for the macOS application. Plugin management stays on the bundled CLI. */
const { readFileSync } = require('node:fs')
const { connect } = require('node:net')
const { homedir } = require('node:os')
const { join } = require('node:path')

function fail(message) {
  process.stderr.write(message + '\n')
  process.exitCode = 1
}

function readCurrent(directory) {
  const message = '请先打开 Alca 并选择当前作品。'
  let endpoint
  try { endpoint = readFileSync(join(directory, 'studio-current'), 'utf8') }
  catch { fail(message); return }
  if (!/^\/tmp\/alca-[a-zA-Z0-9]+\/current$/.test(endpoint)) { fail(message); return }
  const socket = connect(endpoint)
  let body = ''
  socket.setEncoding('utf8')
  socket.setTimeout(4000, () => socket.destroy(new Error('timeout')))
  socket.on('error', () => fail(message))
  socket.on('data', chunk => {
    body += chunk
    if (body.length > 65536) socket.destroy(new Error('oversize'))
  })
  socket.on('end', () => {
    try {
      const reply = JSON.parse(body)
      if (!reply.ok || !reply.data) return fail(message)
      process.stdout.write(JSON.stringify(reply.data) + '\n')
    } catch { fail(message) }
  })
}

const [command, action, ...extra] = process.argv.slice(2)
if (command === 'studio' && action === 'current' && !extra.length) {
  readCurrent(process.env.ALCA_USER_DATA || join(homedir(), 'Library', 'Application Support', 'Alca'))
} else if (command === '--version' || command === '-v') {
  const pkg = JSON.parse(readFileSync(join(__dirname, '../../app.asar/package.json'), 'utf8'))
  console.log('Alca ' + pkg.version)
} else if (command === '--help' || command === '-h' || !command) {
  console.log('Alca · 海雀\n  alca studio current   读取前台作品、版本和素材顺序 (JSON)\n  alca plugin --profile desktop list   查看桌面插件\n  alca --version        查看版本\n其他命令使用内置 Harness。')
} else {
  fail('用法：alca studio current')
}
