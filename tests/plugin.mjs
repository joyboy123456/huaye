import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { unzipSync } from 'fflate'

const read = (file) => JSON.parse(readFileSync(file, 'utf8'))
const write = (file, value) => {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, JSON.stringify(value))
}
const version = read('package.json').version
const work = mkdtempSync(join(tmpdir(), 'huaye-plugin-'))
const market = '.agents/plugins/marketplace.json'
const plugin = 'plugins/huaye-remote'
const files = [
  'plugin.json',
  'mcp.json',
  'README.md',
  'assets/huaye.png',
  'skills/canvas-design/SKILL.md',
  'skills/web-rebuild/SKILL.md',
]
const url = 'https://huaye.xmyin.com/mcp'

function unpack(name, extras = []) {
  const zip = unzipSync(readFileSync('dist/' + name + '.zip'))
  const cwd = join(work, name + ' market place')
  const expected = [market, 'README.md', ...files.map((file) => plugin + '/' + file), ...extras]
  assert.deepEqual(Object.keys(zip).sort(), expected.map((file) => 'huaye-codex/' + file).sort())
  for (const file of expected) {
    const path = join(cwd, file)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, zip['huaye-codex/' + file], { flag: 'wx' })
    if (!extras.includes(file)) {
      const original = file === 'README.md' ? plugin + '/README.md' : file
      assert.deepEqual(readFileSync(path), readFileSync(original), file)
    }
  }
  assert.deepEqual(read(join(cwd, plugin, 'mcp.json')).mcpServers, {
    'huaye-canvas': { type: 'streamable-http', url },
  })
  return cwd
}

const cwd = unpack('huaye-codex')
const desktop = unpack('huaye-desktop', ['install-desktop.mjs', 'Install-Huaye.cmd'])
const env = (home) => ({
  PATH: process.env.PATH,
  SystemRoot: process.env.SystemRoot,
  HOME: home,
  USERPROFILE: home,
  CODEX_HOME: join(home, '.codex'),
  HTTPS_PROXY: 'http://127.0.0.1:9',
  HTTP_PROXY: 'http://127.0.0.1:9',
  NO_PROXY: '127.0.0.1,localhost',
})

// 检查发布地址后，只替换临时副本。CLI 探测不会连接真实画页。
const home = join(work, 'cli')
mkdirSync(env(home).CODEX_HOME, { recursive: true })
const cli = (...args) => execFileSync('codex', args, {
  cwd, env: env(home), encoding: 'utf8', timeout: 20000, stdio: ['ignore', 'pipe', 'pipe'],
})
const listing = () => JSON.parse(cli('plugin', 'list', '--marketplace', 'huaye-local', '--json')).installed[0]
const mcp = join(cwd, plugin, 'mcp.json')
const config = read(mcp)
const local = 'http://127.0.0.1:9/mcp'
config.mcpServers['huaye-canvas'].url = local
write(mcp, config)
const index = read(join(cwd, market))
const old = structuredClone(index)
old.plugins[0].source.path = './plugins/huaye'
write(join(cwd, market), old)
write(join(cwd, 'plugins/huaye/plugin.json'), { ...read(join(cwd, plugin, 'plugin.json')), version: '0.3.0' })
cli('plugin', 'marketplace', 'add', '.')
cli('plugin', 'add', 'huaye@huaye-local')
assert.equal(listing().version, '0.3.0')
write(join(cwd, market), index)
cli('plugin', 'add', 'huaye@huaye-local')
const installed = listing()
assert.equal(installed.version, version)
assert(installed.enabled)
const services = JSON.parse(cli('mcp', 'list', '--json'))
const service = services.find((server) => server.name === 'huaye-canvas')
assert(service?.enabled)
assert.equal(service.transport.type, 'streamable_http')
assert.equal(service.transport.url, local)
assert(!service.transport.command)
const cache = join(env(home).CODEX_HOME, 'plugins/cache/huaye-local/huaye', version)
for (const file of files) assert(existsSync(join(cache, file)), file)
assert(!existsSync(join(cache, 'runtime')))

// 使用独立个人目录，模拟没有 CLI 的桌面电脑。保留用户的其他条目和旧版文件。
function install(home, answer = 'YES', status = 0) {
  const result = spawnSync(process.execPath, ['install-desktop.mjs'], {
    cwd: desktop,
    env: { ...env(home), PATH: home },
    encoding: 'utf8',
    input: answer + '\n',
    timeout: 10000,
  })
  assert.equal(result.status, status, result.stderr)
  return result
}
const fresh = join(work, 'new user')
const target = './.codex/plugins/huaye-' + version
install(fresh, 'NO')
assert(!existsSync(join(fresh, market)))
install(fresh)
assert.equal(read(join(fresh, market)).name, 'huaye-local')
assert.equal(read(join(fresh, market)).plugins[0].source.path, target)
assert.equal(read(join(fresh, target, 'mcp.json')).mcpServers['huaye-canvas'].url, url)
assert(!existsSync(join(fresh, target, 'runtime')))

const user = join(work, 'existing user')
const registry = join(user, market)
const previous = './.codex/plugins/huaye-0.3.0'
const personal = {
  ...old,
  name: 'personal',
  plugins: [{ name: 'another', source: { source: 'local', path: './another' } }, old.plugins[0]],
}
write(registry, personal)
assert.match(install(user, 'YES', 1).stderr, /其他位置/)
assert.deepEqual(read(registry), personal)
assert(!existsSync(join(user, target)))
personal.plugins[1].source.path = previous
write(registry, personal)
write(join(user, previous, 'plugin.json'), { name: 'huaye', version: '0.3.0' })
install(user)
const backup = readdirSync(dirname(registry)).find((file) => file.endsWith('.bak'))
assert.deepEqual(read(join(dirname(registry), backup)), personal)
assert.equal(read(join(user, previous, 'plugin.json')).version, '0.3.0')
personal.plugins[1].source.path = target
assert.deepEqual(read(registry), personal)
install(user)
assert.equal(readdirSync(dirname(registry)).filter((file) => file.endsWith('.bak')).length, 1)
console.log('PASS remote plugin ZIPs, isolated Codex upgrade, Streamable HTTP discovery and desktop installer')
