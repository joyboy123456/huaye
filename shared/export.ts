import { strToU8, zipSync, strFromU8, unzipSync } from 'fflate'
import { type Doc, check, manifestOf } from './document'
import { pathOfFrame } from '../vetta/routes'
import { parseFrameMeta } from '../vetta/vetd/frame-meta'
import surface from '../client/Surface.tsx?raw'
import covers from '../client/covers.ts?raw'

export function vetdFiles(d: Doc) {
  const dir: Record<string, string> = {}
  const doc = structuredClone(d)
  if (!doc.frames.length) throw Error('先创建画框再导出')
  const entry = doc.entry || doc.frames[0].id
  const change = (id: string) => (id === entry ? 'index' : id === 'index' ? entry : id)
  for (const f of doc.frames) {
    f.id = change(f.id)
    for (const n of f.nodes)
      if (n.action?.target && ['open', 'goto'].includes(n.action.type))
        n.action.target = change(n.action.target)
  }
  doc.entry = 'index'
  const manifest = manifestOf(doc)
  const paths = Object.fromEntries(doc.frames.map((f) => [f.id, pathOfFrame(f.id)]))
  dir['design.json'] = JSON.stringify(manifest, null, 2)
  dir['huaye.json'] = JSON.stringify(d, null, 2)
  dir['components/covers.ts'] = covers
  dir['components/Surface.tsx'] = surface.replace(
    /import type .*from ['"]\.\.\/shared\/document['"];?/,
    'type Doc=any;type NodeData=any;type Frame=any;',
  )
  dir['components/data.ts'] =
    'export const doc:any=' +
    JSON.stringify(doc, null, 2) +
    '\nexport const paths:Record<string,string>=' +
    JSON.stringify(paths)
  dir['package.json'] = JSON.stringify(
    {
      name: 'huaye-export',
      private: true,
      type: 'module',
      dependencies: {
        react: '19.1.1',
        'react-dom': '19.1.1',
        'react-router': '^7.9.1',
        'lucide-react': '^1.28.0',
      },
    },
    null,
    2,
  )
  dir['theme.css'] = '@theme { --color-surface: #ffffff; --color-primary: #365ade; }\n'
  for (const f of doc.frames) {
    const title = JSON.stringify(f.title.replace(/[\u0022\u0027\u0060}]/g, '’'))
    const data =
      'export const frame = { width: ' +
      Math.round(f.width) +
      ', height: ' +
      Math.round(f.height) +
      ', title: ' +
      title +
      ', radius: ' +
      (f.radius || 0) +
      ' }'
    if (parseFrameMeta(data, '').width !== Math.round(f.width)) throw Error('画框尺寸异常')
    dir['frames/' + f.id + '.tsx'] = [
      'import React from "react"',
      'import {useNavigate} from "react-router"',
      'import {InteractivePage} from "../components/Surface"',
      'import {doc,paths} from "../components/data"',
      data,
      'export default function Screen(){',
      ' const navigate=useNavigate()',
      ' const page=doc.frames.find((f:any)=>f.id===' + JSON.stringify(f.id) + ')',
      ' return <InteractivePage doc={doc} frame={page} navigate={id=>navigate(paths[id])} back={()=>navigate(-1)} />',
      '}',
    ].join('\n')
  }
  return dir
}
export function zipProject(doc: Doc) {
  const path = doc.title.replace(/[\\/:*?"<>|.\s]+/g, '-') + '.vetd/'
  const files = Object.fromEntries(Object.entries(vetdFiles(doc)).map(([p, v]) => [path + p, strToU8(v)]))
  return zipSync(files, { level: 6 })
}
export async function importDoc(file: File) {
  if (file.size > 12000000) throw Error('请选择 12 MB 以内的画布文件')
  let content = ''
  if (file.name.toLowerCase().endsWith('.zip')) {
    const raw = unzipSync(new Uint8Array(await file.arrayBuffer()), {
      filter: (e) => /^(?:[^/]+\.vetd\/)?huaye\.json$/.test(e.name) && e.originalSize <= 10000000,
    })
    const bytes = Object.values(raw)[0]
    if (!bytes) throw Error('仅支持包含 huaye.json 的画页导出包，无法无损还原其他 TSX 工程')
    content = strFromU8(bytes)
  } else content = await file.text()
  return check(JSON.parse(content))
}
