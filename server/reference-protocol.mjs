import { z } from 'zod'

export const idleMillis = 120_000
export const renderBytes = 64_000_000
export const replyBytes = 100_000_000

const session = z.string().uuid()
export const command = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('open'),
    url: z.string().trim().min(1).max(4096),
    width: z.number().int().min(100).max(3840),
    height: z.number().int().min(80).max(3840),
  }),
  z.strictObject({
    action: z.literal('click'),
    session,
    x: z.number().nonnegative(),
    y: z.number().nonnegative(),
  }),
  z.strictObject({
    action: z.literal('scroll'),
    session,
    delta: z
      .number()
      .min(-10000)
      .max(10000)
      .refine((n) => n !== 0),
  }),
  z.strictObject({ action: z.enum(['back', 'reload', 'capture', 'close']), session }),
])

// 画框和参考截图只在独立的离线页面内使用，禁止调用任意运行时方法。
const pixels = z.number().int().min(1).max(9000)
const size = z
  .looseObject({ width: pixels, height: pixels })
  .refine(({ width, height }) => width * height <= 8_300_000)
const source = {
  src: z.string().startsWith('data:image/png;base64,iVBORw0KGgo'),
  element: z
    .string()
    .regex(/^e\d+$/)
    .optional(),
  layout: z.looseObject({ viewport: size, elements: z.array(z.unknown()).max(1500) }),
}
export const rendering = z.discriminatedUnion('method', [
  z.strictObject({ method: z.literal('layers'), ...source }),
  z.strictObject({
    method: z.literal('compare'),
    ...source,
    frame: size,
    assets: z.record(z.string(), z.string().startsWith('data:image/')),
    tolerance: z.number().int().min(0).max(255),
  }),
])

export async function readJson(stream, maxBytes) {
  const chunks = []
  let bytes = 0
  if (Number(stream.headers['content-length']) > maxBytes) throw Error('数据过大')
  for await (const chunk of stream.iterator({ destroyOnReturn: false })) {
    if ((bytes += chunk.length) > maxBytes) throw Error('数据过大')
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks).toString())
}
