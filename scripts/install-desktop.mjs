import { spawnSync } from 'node:child_process'
import {
  constants,
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { createInterface } from 'node:readline/promises'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual } from 'node:util'

// 安装器随桌面包独立运行。打包和安装共用这份清单，不递归复制解压目录。
export const marketplace = '.agents/plugins/marketplace.json'
export const plugin = 'plugins/huaye-remote'
export const pluginFiles = [
  'plugin.json',
  'mcp.json',
  'README.md',
  'assets/huaye.png',
  'skills/canvas-design/SKILL.md',
  'skills/web-rebuild/SKILL.md',
]

const parse = (data) => JSON.parse(data.toString('utf8').replace(/^\uFEFF/, ''))
const read = (file) => parse(readFileSync(file))
const endpoint = 'https://huaye.xmyin.com/mcp'
const config = {
  $schema: 'https://agent-plugins.org/schemas/1.0.0/mcp.schema.json',
  mcpServers: { 'huaye-canvas': { type: 'streamable-http', url: endpoint } },
}

function verifyFiles(source) {
  const files = readdirSync(source, { recursive: true, withFileTypes: true })
  const expected = new Set(pluginFiles)
  for (const file of files) {
    if (file.isDirectory()) continue
    const path = relative(source, join(file.parentPath, file.name)).split(sep).join('/')
    if (!file.isFile() || !expected.delete(path)) throw Error('插件目录中有额外文件，请检查 ' + path)
  }
  if (expected.size) throw Error('缺少画页插件文件，请先完整解压安装包')
}

export function pluginInfo(root) {
  const index = read(join(root, marketplace))
  const entry = index.plugins?.[0]
  const source = join(root, plugin)
  verifyFiles(source)
  const manifest = read(join(source, 'plugin.json'))
  if (
    index.name !== 'huaye-local' ||
    index.plugins?.length !== 1 ||
    entry?.name !== 'huaye' ||
    entry.source?.source !== 'local' ||
    entry.source.path !== './' + plugin ||
    manifest.name !== entry.name ||
    !/^\d+\.\d+\.\d+$/.test(manifest.version) ||
    !isDeepStrictEqual(read(join(source, 'mcp.json')), config)
  )
    throw Error('画页市场、版本或远程服务配置有误，请核对安装包')
  return { index, entry, source, version: manifest.version }
}

function checkUpgrade(home, existing, version) {
  const previous = /^\.\/\.codex\/plugins\/huaye-(\d+\.\d+\.\d+)$/.exec(existing.source?.path)?.[1]
  if (!previous || existing.source?.source !== 'local')
    throw Error('个人目录中的画页来自其他位置，已保留原配置')
  const manifest = read(join(home, existing.source.path, 'plugin.json'))
  if (manifest.name !== 'huaye' || manifest.version !== previous)
    throw Error('已有画页来源和版本不符，已保留原配置')
  if (previous.localeCompare(version, 'en', { numeric: true }) > 0)
    throw Error('现有画页版本更高，已停止降级')
}

async function install(root) {
  const [major, minor] = process.versions.node.split('.').map(Number)
  if (major < 22 || (major === 22 && minor < 14)) throw Error('请使用 Node.js 22.14 或更高版本')
  const { index, entry, source, version } = pluginInfo(root)
  const home = homedir()
  const registry = join(home, marketplace)
  const original = existsSync(registry) ? readFileSync(registry) : null
  const personal = original ? parse(original) : { ...index, plugins: [] }
  if (
    typeof personal.name !== 'string' ||
    !/^[a-zA-Z0-9_-]+$/.test(personal.name) ||
    !Array.isArray(personal.plugins)
  )
    throw Error('个人插件目录格式无法识别，已停止')
  const path = './.codex/plugins/huaye-' + version
  const target = join(home, path)
  const matches = personal.plugins.filter((item) => item.name === 'huaye')
  if (matches.length > 1) throw Error('个人目录有多项画页来源，已保留原配置')
  const existing = matches[0]
  if (existing) checkUpgrade(home, existing, version)
  const current = existing?.source.path === path
  if (existsSync(target)) {
    verifyFiles(target)
    if (
      !current ||
      !pluginFiles.every((file) => readFileSync(join(source, file)).equals(readFileSync(join(target, file))))
    )
      throw Error('插件目录已存在且来源或内容不同，已保留原文件 ' + target)
  }
  const id = 'huaye@' + personal.name
  console.log('画页 Huaye ' + version + '  ' + id + '\n安装位置 ' + target + '\n个人目录 ' + registry)
  console.log('将连接 ' + endpoint + '，保留旧版本文件，不自动上传本机画稿。')
  const input = createInterface({ input: process.stdin, output: process.stdout })
  const answer = await input.question('确认安装或升级请输入 YES 并回车，其他输入取消  ')
  input.close()
  if (answer.trim() !== 'YES') return
  if (existsSync(registry) ? !original?.equals(readFileSync(registry)) : original)
    throw Error('个人目录刚刚发生变化，请重新运行安装器')
  if (!current) {
    mkdirSync(dirname(target), { recursive: true })
    mkdirSync(target)
    for (const file of pluginFiles) {
      mkdirSync(dirname(join(target, file)), { recursive: true })
      copyFileSync(join(source, file), join(target, file), constants.COPYFILE_EXCL)
    }
    if (existing) existing.source.path = path
    else personal.plugins.push({ ...entry, source: { source: 'local', path } })
    mkdirSync(dirname(registry), { recursive: true })
    const staged = registry + '.huaye-' + Date.now()
    if (original) {
      copyFileSync(registry, staged + '.bak', constants.COPYFILE_EXCL)
      console.log('原目录已备份到 ' + staged + '.bak')
    }
    writeFileSync(staged + '.tmp', JSON.stringify(personal, null, 2) + '\n', { flag: 'wx' })
    renameSync(staged + '.tmp', registry)
  }
  const result = spawnSync('codex', ['plugin', 'add', id], {
    cwd: home,
    encoding: 'utf8',
    shell: process.platform === 'win32',
  })
  if (result.status === 0) console.log('Codex 已安装画页。')
  else console.log('已注册个人插件目录。请在桌面端插件目录中安装画页。')
  console.log('重启桌面端，在「插件」中找到「画页 Huaye」，按提示连接并授权。')
  console.log('也可用命令行登录  codex mcp login huaye-canvas')
}

const script = fileURLToPath(import.meta.url)
if (process.argv[1] && resolve(process.argv[1]) === script)
  install(dirname(script)).catch((e) => {
    console.error(e.message)
    process.exitCode = 1
  })
