function onWhite(channel: number, alpha: number) {
  return alpha === 255 ? channel : 255 - Math.round(((255 - channel) * alpha) / 255)
}

/** 两侧先合成到白底。容差只影响红色标记和变化率，平均绝对误差始终统计全部 RGB 通道。 */
export function pixelDiff(reference: Uint8ClampedArray, actual: Uint8ClampedArray, tolerance = 8) {
  if (!reference.length || reference.length !== actual.length || reference.length % 4 !== 0)
    throw new RangeError('请提供像素数量相同的两张 RGBA 图像')
  if (!Number.isFinite(tolerance) || tolerance < 0 || tolerance > 255)
    throw new RangeError('色差容差应在 0 到 255 之间')

  const pixels = new Uint8ClampedArray(reference.length)
  const count = reference.length / 4
  let changed = 0
  let sum = 0
  for (let i = 0; i < reference.length; i += 4) {
    const a = reference[i + 3]
    const b = actual[i + 3]
    let max = 0
    for (let j = i; j < i + 3; j++) {
      const diff = Math.abs(onWhite(reference[j], a) - onWhite(actual[j], b))
      max = Math.max(max, diff)
      sum += diff
    }
    if (max > tolerance) {
      changed++
      pixels[i] = 255
      pixels[i + 3] = 255
    }
  }
  return { pixels, changed, ratio: changed / count, meanAbsDiff: sum / (count * 3) }
}
