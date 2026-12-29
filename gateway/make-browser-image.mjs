// 用已验证的本机 Chromium、共享库与字体制作最小运行镜像，不拷入配置、凭据或用户资料。
import { execFileSync } from 'node:child_process'
import { cpSync, copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { homedir } from 'node:os'

const dir = resolve(process.argv[2])
const browsers = JSON.parse(readFileSync('node_modules/playwright-core/browsers.json')).browsers
const { revision } = browsers.find((b) => b.name === 'chromium-headless-shell')
const folder = 'chromium_headless_shell-' + revision
const chrome = join(homedir(), '.cache/ms-playwright', folder)
const executable = join(chrome, 'chrome-headless-shell-linux64/chrome-headless-shell')
const libs = execFileSync('ldd', [executable], { encoding: 'utf8' })
if (libs.includes('not found')) throw Error('缺少渲染运行库')
mkdirSync(dir, { recursive: true })
for (const lib of libs.matchAll(/=> (\/\S+) /g)) {
  const dest = join(dir, 'rootfs/lib/x86_64-linux-gnu', basename(lib[1]))
  mkdirSync(dirname(dest), { recursive: true })
  copyFileSync(lib[1], dest)
}
for (const path of ['/usr/share/fonts', '/usr/share/fontconfig', '/etc/fonts', '/usr/local/bin/node']) {
  cpSync(path, join(dir, 'rootfs', path), { recursive: true, verbatimSymlinks: true })
}
cpSync(chrome, join(dir, 'rootfs/browsers', folder), { recursive: true })
writeFileSync(join(dir, 'rootfs/etc/passwd'), 'renderer:x:10001:10001:renderer:/tmp:/sbin/nologin\n')
writeFileSync(join(dir, 'rootfs/etc/group'), 'renderer:x:10001:\n')
writeFileSync(join(dir, 'Dockerfile'), `FROM box-runtime:local
COPY --chown=0:0 rootfs/ /
ENV HOME=/tmp PLAYWRIGHT_BROWSERS_PATH=/browsers
USER 10001:10001
WORKDIR /app
`)
execFileSync('docker', ['build', '--network=none', '-t', 'huaye-chromium:' + revision, dir], { stdio: 'inherit' })
