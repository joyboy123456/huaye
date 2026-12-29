import './tablet.mjs'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { delimiter, join, resolve } from 'node:path'
import { homedir } from 'node:os'
import { unzipSync, zipSync } from 'fflate'

const option = (name, fallback) =>
  process.argv.find((arg) => arg.startsWith('--' + name + '='))?.slice(name.length + 3) || fallback
const sdk = option('sdk', process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT)
const jdk = option('jdk', process.env.JAVA_HOME)
if (!sdk) throw Error('请用 --sdk=路径 指定 Android SDK')
const tools = join(sdk, 'build-tools', option('tools', '35.0.0'))
const platform = join(sdk, 'platforms/android-35/android.jar')
const tool = (name) => join(tools, name + (process.platform === 'win32' ? '.exe' : ''))
const run = (cmd, ...args) => execFileSync(cmd, args, { stdio: 'inherit' })
const java = (cmd) => (jdk ? join(jdk, 'bin', cmd) : cmd)
const scratch = join(homedir(), '.cache', 'huaye-android', 'tmp')
mkdirSync(scratch, { recursive: true })
const build = mkdtempSync(join(scratch, 'huaye-apk-'))
const file = (name) => join(build, name)
const assets = file('assets')
const classes = file('classes')
mkdirSync(assets)
mkdirSync(classes)
writeFileSync(
  join(assets, 'index.html'),
  readFileSync('dist/huaye-tablet.html', 'utf8').replace('connect-src https:', "connect-src 'none'"),
)
run(tool('aapt2'), 'compile', '--dir', 'android/res', '-o', file('resources.zip'))
run(
  tool('aapt2'),
  'link',
  '-I',
  platform,
  '--manifest',
  'android/AndroidManifest.xml',
  '-A',
  assets,
  '-o',
  file('base.apk'),
  file('resources.zip'),
)
const sources = readdirSync('android/src')
  .filter((name) => name.endsWith('.java'))
  .map((name) => join('android/src', name))
run(
  java('javac'),
  '-encoding',
  'UTF-8',
  '-source',
  '8',
  '-target',
  '8',
  '-bootclasspath',
  join(tools, 'core-lambda-stubs.jar') + delimiter + platform,
  '-d',
  classes,
  ...sources,
)
const bytecode = readdirSync(classes, { recursive: true })
  .filter((name) => name.endsWith('.class'))
  .map((name) => join(classes, name))
run(
  java('java'),
  '-cp',
  join(tools, 'lib/d8.jar'),
  'com.android.tools.r8.D8',
  '--lib',
  platform,
  '--min-api',
  '28',
  '--output',
  build,
  ...bytecode,
)
const entries = unzipSync(readFileSync(file('base.apk')))
entries['classes.dex'] = readFileSync(file('classes.dex'))
entries['resources.arsc'] = [entries['resources.arsc'], { level: 0 }]
writeFileSync(file('unsigned.apk'), zipSync(entries))
run(tool('zipalign'), '-p', '4', file('unsigned.apk'), file('aligned.apk'))
const keystore = join(homedir(), '.android', 'huaye-tablet-debug.jks')
if (!existsSync(keystore)) {
  mkdirSync(join(homedir(), '.android'), { recursive: true })
  run(
    java('keytool'),
    '-genkeypair',
    '-keystore',
    keystore,
    '-storepass',
    'android',
    '-keypass',
    'android',
    '-alias',
    'androiddebugkey',
    '-dname',
    'CN=Huaye Tablet Debug',
    '-keyalg',
    'RSA',
    '-keysize',
    '2048',
    '-validity',
    '10000',
  )
}
const apk = resolve('dist/huaye-tablet-debug.apk')
const sign = (...args) => run(java('java'), '-jar', join(tools, 'lib/apksigner.jar'), ...args)
sign(
  'sign',
  '--ks',
  keystore,
  '--ks-pass',
  'pass:android',
  '--v4-signing-enabled',
  'false',
  '--out',
  apk,
  file('aligned.apk'),
)
sign('verify', '--verbose', apk)
run(tool('zipalign'), '-c', '4', apk)
console.log(apk)
