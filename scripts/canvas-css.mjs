import { compile } from 'tailwindcss'
import { readFileSync } from 'node:fs'

// Compile only the local upstream controls, without a reset in the design content.
export async function canvasCSS() {
  const read = (path) => readFileSync(path, 'utf8')
  const rules = [
    read('node_modules/tailwindcss/theme.css'),
    read('vetta/canvas.css'),
    '@theme inline {--color-secondary:var(--secondary);--color-ring:var(--vetd-selected);}',
    '@tailwind utilities;',
  ].join('\n')
  const compiler = await compile(rules)
  const classes = new Set()
  for (const component of [
    'ControlBar',
    'NotesVisibilitySwitch',
    'FrameMenu',
    'FrameSizeUi',
    'BottomPanel',
    'SnapGuides',
  ]) {
    const source = read('vetta/canvas/' + component + '.tsx')
    for (const token of source.split(/[\s'"\x60$\{\}]+/)) {
      if (token && /^[a-z0-9.\-\[&]/.test(token)) classes.add(token)
    }
  }
  return compiler.build([...classes])
}
