// 发布物按白名单构造。网关、网页运行容器、静态资源抓取器和画库互不复用代码目录。
import { chownSync, cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { homedir } from 'node:os'
import { randomBytes, createHash } from 'node:crypto'

const root = resolve(process.argv[2])
if (!/^\/[\w./-]+$/.test(root)) throw Error('请指定无特殊字符的发布目录')
const domain = dirname(dirname(root))
function copy(source, path) {
  cpSync(source, join(root, path), { recursive: true })
}
for (const file of ['portal.mjs','oauth.mjs','login.html']) copy('gateway/'+file,'web/'+file)
for (const file of ['start.mjs','huaye.html']) copy(file,'canvas/'+file)
for (const file of ['huaye-codex.zip','huaye-desktop.zip']) copy('dist/'+file,'plugins/'+file)
copy('dist/huaye-tablet-debug.apk','plugins/huaye-tablet.apk')
for (const file of ['scripts/browser-session.mjs','scripts/browser-worker.mjs','scripts/capture-page.mjs',
  'scripts/reference-runtime.html','server/reference-protocol.mjs','node_modules/playwright-core','node_modules/zod'])
  copy(file,'browser/'+file)
copy('gateway/fetch.mjs','fetch/fetch.mjs')
copy('scripts/capture-page.mjs','fetch/scripts/capture-page.mjs')
copy('gateway/chromium-seccomp.json','chromium-seccomp.json')
const stage = join(root, 'staging')
mkdirSync(join(stage, 'portal'), { recursive:true, mode:0o700 })
if (!existsSync(join(stage, 'owner.sha256'))) {
  const secret=randomBytes(32).toString('base64url')
  writeFileSync(join(stage,'test-pass'), secret,{mode:0o600})
  writeFileSync(join(stage,'owner.sha256'), createHash('sha256').update(secret).digest('hex'),{mode:0o600})
}
for (const test of [true,false]) {
  const run=join(root,test?'stage-io':'io')
  for(const service of ['fetch','browser']){
    const dir=join(run,service)
    mkdirSync(dir,{recursive:true,mode:0o750})
    chownSync(dir,10001,10001)
  }
  const props={ROOT:root,RUN:run,OWNER:join(test?stage:domain,'owner.sha256'),
    DATA:test?stage:join(homedir(),'.huaye'),WEB:test?42867:41867,CANVAS:test?42866:41866}
  const compose=readFileSync('gateway/compose.yaml','utf8').replace(/@(\w+)@/g,(_,key)=>props[key])
  writeFileSync(join(root,test?'stage.yaml':'compose.yaml'),compose)
}
