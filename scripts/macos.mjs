import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

if (process.platform !== 'darwin') throw Error('请在安装 Xcode 的 Mac 上构建画页。')

function run(command, ...args) {
  execFileSync(command, args, { stdio: 'inherit' })
}

function buildIcon(resources, temp) {
  const icons = join(temp, 'Huaye.iconset')
  mkdirSync(icons)
  // Preserve transparent margins around the existing rounded app mark.
  const svg = readFileSync('plugins/huaye/assets/huaye.svg', 'utf8')
  const source = join(temp, 'icon.svg')
  writeFileSync(source, svg.replace('viewBox="0 0 128 128"', 'viewBox="-16 -16 160 160"'))
  for (const size of [16, 32, 128, 256, 512]) {
    for (const scale of [1, 2]) {
      const pixels = String(size * scale)
      const name = `icon_${size}x${size}${scale === 2 ? '@2x' : ''}.png`
      run('sips', '-s', 'format', 'png', '-z', pixels, pixels, source, '--out', join(icons, name))
    }
  }
  run('iconutil', '-c', 'icns', icons, '-o', join(resources, 'Huaye.icns'))
}

run(process.execPath, 'scripts/build.mjs')
const temp = mkdtempSync(join(tmpdir(), 'huaye-mac-'))
const staging = join(temp, 'volume')
const app = join(staging, '画页.app')
const resources = join(app, 'Contents/Resources')
const binaries = join(app, 'Contents/MacOS')
const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
const dmg = `dist/Huaye-${version}-universal.dmg`
try {
  mkdirSync(resources, { recursive: true })
  mkdirSync(binaries)
  const plist = join(app, 'Contents/Info.plist')
  cpSync('macos/Info.plist', plist)
  run('plutil', '-replace', 'CFBundleShortVersionString', '-string', version, plist)
  cpSync('LICENSE', join(resources, 'LICENSE'))
  const html = readFileSync('huaye.html', 'utf8')
  writeFileSync(join(resources, 'huaye.html'), html.replace('<html ', '<html data-huaye-mac '))
  buildIcon(resources, temp)

  const slices = ['arm64', 'x86_64'].map((arch) => {
    const output = join(temp, arch)
    run('xcrun', 'swiftc', '-swift-version', '6', '-O', '-target', arch + '-apple-macos13.0',
      'macos/main.swift', 'macos/Workspace.swift', '-o', output)
    return output
  })
  run('xcrun', 'lipo', '-create', ...slices, '-output', join(binaries, 'Huaye'))
  run('codesign', '--force', '--sign', '-', app)
  run('codesign', '--verify', '--strict', app)
  symlinkSync('/Applications', join(staging, 'Applications'))
  mkdirSync('dist', { recursive: true })
  run('hdiutil', 'create', '-ov', '-volname', '画页', '-srcfolder', staging, '-format', 'UDZO', dmg)
  console.log('macOS:', dmg)
} finally {
  rmSync(temp, { recursive: true, force: true })
}
