import { empty, newLayer, type NodeData, type Kind, type Frame } from '../../shared/document'

// 平板示例的图表、卡片、文案和点击区域都使用画页标准图层。
export function coffee() {
  const doc = empty('silver-coffee')
  const ink = '#F5F5F3',
    grey = '#A2A2A7',
    dark = '#151517',
    lime = '#F3FF42'
  const f: Frame = {
    id: 'dashboard',
    title: 'Dashboard',
    x: 0,
    y: 0,
    width: 390,
    height: 847,
    fill: dark,
    nodes: [],
  }
  doc.frames.push(f)
  doc.entry = f.id
  doc.brief = '咖啡烘焙控制台。点黄色卡片查看烘焙状态，点右上角菜单切换说明。'
  const put = (
    type: Kind,
    id: string,
    x: number,
    y: number,
    width: number,
    height: number,
    props: Partial<NodeData>,
  ) => f.nodes.push(newLayer(type, x, y, { id, width, height, ...props }))
  const text = (
    id: string,
    words: string,
    x: number,
    y: number,
    w: number,
    h: number,
    size: number,
    weight = 400,
    color = ink,
    spacing = 0,
  ) =>
    put('text', id, x, y, w, h, {
      text: words,
      size,
      weight,
      color,
      letterSpacing: spacing,
      whiteSpace: 'nowrap',
    })
  const head = (id: string, words: string, x: number, y: number, color = ink) =>
    text(id, words, x, y, 127, 20, 11.6, 600, color, 1.25)
  const icon = (
    id: string,
    glyph: NodeData['icon'],
    x: number,
    y: number,
    size: number,
    name: string,
    action?: NodeData['action'],
  ) => put('icon', id, x, y, size, size, { icon: glyph, color: ink, name, action })
  const tip = (message: string) => ({ type: 'toast', message }) as const
  const card = (id: string, name: string, x: number, y: number, h: number, fill = '#242426') =>
    put('rect', id, x, y, 165, h, { fill, radius: 23, name, action: tip(name + ' · 查看详情') })
  text('time', '10:25', 24, 17, 70, 22, 14)
  icon('signal', 'signal', 304, 20, 16, '信号')
  icon('wifi', 'wifi', 326, 20, 14, '无线网络')
  icon('battery', 'battery', 346, 17, 20, '电量')
  put('ellipse', 'bean', 24, 66, 24, 36, { fill: '#CDCBCD', stroke: '#76767B', border: 2, name: '咖啡豆' })
  put('path', 'seam', 33, 68, 6, 32, {
    color: '#56565A',
    border: 2,
    path: [
      [400, 0],
      [800, 220],
      [400, 520],
      [150, 750],
      [400, 1000],
    ],
    name: '咖啡豆纹理',
  })
  put('text', 'brand', 60, 65, 265, 37, {
    text: 'SILVER COFFEE',
    size: 22,
    weight: 400,
    fontFamily: 'Huaye Matrix, monospace',
    letterSpacing: 2,
    color: ink,
    whiteSpace: 'nowrap',
  })
  icon('menu', 'menu', 342, 72, 23, '菜单', { type: 'toggle', target: 'help' })
  put('button', 'today', 24, 140, 76, 27, {
    text: 'TODAY',
    size: 11,
    letterSpacing: 1.4,
    weight: 700,
    color: dark,
    radius: 16,
    fill: lime,
    action: tip('今日烘焙汇总'),
  })
  put('text', 'batchCount', 22, 187, 165, 98, {
    text: '24',
    name: '烘焙批次',
    size: 88,
    weight: 400,
    fontFamily: 'Huaye Matrix, monospace',
    color: ink,
  })
  head('batchLabel', 'BATCHES', 24, 279)
  put('ellipse', 'progressBase', 296, 210, 70, 70, {
    fill: 'transparent',
    stroke: '#343438',
    border: 16,
    name: '进度底环',
  })
  const path: [number, number][] = Array.from({ length: 81 }, (_, i) => {
    const angle = (i / 100) * Math.PI * 2
    return [500 + 500 * Math.sin(angle), 500 - 500 * Math.cos(angle)]
  })
  put('path', 'progress', 304, 218, 54, 54, { path, color: lime, border: 16, name: '今日进度' })
  ;[
    ['547', 'LB Roasted', 24],
    ['21', 'Accounts', 131],
    ['$8.2k', 'Revenue', 226],
  ].forEach(([amount, caption, x], i) => {
    text('value' + i, String(amount), Number(x), 330, 136, 44, 33, 300)
    text('caption' + i, String(caption), Number(x), 371, 120, 19, 12, 500)
  })
  put('button', 'roasting', 24, 413, 165, 240, {
    name: '正在烘焙',
    text: '',
    fill: lime,
    radius: 23,
    action: tip('第 17 批 · 正在烘焙'),
  })
  head('roastTitle', 'ROASTING', 44, 430, dark)
  text('batch', 'Batch 17', 44, 449, 100, 17, 13, 400, '#606528')
  put('path', 'fire', 153, 437, 14, 16, {
    name: '火焰',
    border: 1.8,
    color: dark,
    path: [
      [500, 0],
      [490, 270],
      [650, 510],
      [450, 620],
      [200, 360],
      [30, 620],
      [160, 900],
      [500, 1000],
      [860, 880],
      [980, 620],
      [830, 390],
      [500, 0],
    ],
  })
  ;[
    ['396', '°F', 105],
    ['8:42', 'Min', 117],
    ['26', 'lb', 86],
  ].forEach(([count, unit, x], i) => {
    text('roast' + i, String(count), 44, 525 + i * 36, 118, 38, 31, 300, dark)
    text('unit' + i, String(unit), Number(x), 539 + i * 36, 42, 18, 12, 500, dark)
  })
  card('stock', '库存', 201, 413, 114)
  card('orders', '订单', 201, 539, 114)
  card('curve', '烘焙曲线', 24, 665, 150)
  card('delivery', '配送', 201, 665, 150, '#343438')
  text('stockCount', '2,120', 221, 429, 110, 40, 31, 300)
  head('stockTitle', 'STOCK', 221, 490)
  text('stockUnit', '/ LB', 273, 490, 66, 20, 12, 400, grey)
  text('orderCount', '18', 221, 555, 108, 40, 31, 300)
  head('orderTitle', 'ORDERS', 221, 616)
  text('due', '/ 6 DUE', 285, 616, 75, 20, 12, 400, grey)
  head('curveTitle', 'ROAST CURVE', 44, 682)
  text('live', 'Live', 44, 700, 112, 20, 13, 400, grey)
  text('degrees', '396', 44, 760, 95, 38, 31, 300)
  text('degreeUnit', '°F', 105, 774, 40, 18, 12)
  head('deliveryTitle', 'DELIVERIES', 221, 682)
  text('week', 'Week 34', 221, 700, 112, 20, 13, 400, grey)
  text('deliveryCount', '38', 221, 760, 90, 38, 31, 300)
  text('ordersUnit', 'orders', 265, 774, 70, 18, 12)
  icon('stockIcon', 'bag', 325, 434, 20, '查看库存', tip('当前库存 2,120 lb'))
  icon('orderIcon', 'cart', 325, 561, 20, '查看订单', tip('今日还有 6 笔待处理'))
  icon('curveIcon', 'time', 151, 687, 18, '实时温度', tip('当前温度 396 °F'))
  icon('deliveryIcon', 'map', 325, 686, 20, '配送路线', tip('本周已配送 38 单'))
  put('button', 'help', 24, 117, 342, 60, {
    text: '今日概览  ·  点击此处关闭',
    hidden: true,
    fill: '#38383C',
    color: ink,
    action: { type: 'toggle', target: 'help' },
  })
  return doc
}
