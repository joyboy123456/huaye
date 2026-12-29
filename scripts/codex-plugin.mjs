import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { zipSync } from 'fflate'
import { marketplace, plugin, pluginFiles, pluginInfo } from './install-desktop.mjs'

export function buildPlugin() {
  const { version } = pluginInfo(process.cwd())
  if (version !== JSON.parse(readFileSync('package.json', 'utf8')).version)
    throw Error('画页插件版本和项目版本不符')
  return [marketplace, ...pluginFiles.map((file) => plugin + '/' + file)]
}

export function packagePlugin(files = buildPlugin()) {
  const entries = {}
  for (const file of files) entries['huaye-codex/' + file] = readFileSync(file)
  entries['huaye-codex/README.md'] = entries['huaye-codex/' + plugin + '/README.md']
  mkdirSync('dist', { recursive: true })
  const zip = 'dist/huaye-codex.zip'
  writeFileSync(zip, zipSync(entries, { level: 7 }))
  console.log('Codex plugin:', zip, Object.keys(entries).length, 'files')
  entries['huaye-codex/install-desktop.mjs'] = readFileSync('scripts/install-desktop.mjs')
  entries['huaye-codex/Install-Huaye.cmd'] = Buffer.from([
    '@echo off',
    'chcp 65001 >nul',
    'where node >nul 2>&1 && goto personal',
    'where codex >nul 2>&1 || (echo Codex CLI or Node.js 22.14+ required. & pause & exit /b 1)',
    'echo Install Huaye from this folder using Codex CLI? Keep this folder after installation.',
    'choice /C YN /N /M "Y / N "',
    'if errorlevel 2 exit /b 0',
    'pushd "%~dp0" || exit /b 1',
    'call codex plugin marketplace add "." && call codex plugin add huaye@huaye-local',
    'popd',
    'pause',
    'exit /b',
    ':personal',
    'node "%~dp0install-desktop.mjs"',
    'pause',
    '',
  ].join('\r\n'))
  writeFileSync('dist/huaye-desktop.zip', zipSync(entries, { level: 7 }))
}
