import { type Doc, type Frame, type NodeData, type Kind, newLayer, empty } from './document'
export function sample(id = 'weekend'): Doc {
  const doc = empty('周末旅行指南', id)
  doc.brief = '在首页选一条周末路线，查看沿途景点，加入行程后显示提示。'
  doc.checks = ['点击海岸卡片打开路线详情', '从详情页左上角返回首页', '加入行程后显示反馈']
  let page: Frame
  function frame(key: string, title: string, x: number) {
    page = { id: key, title, width: 390, height: 790, radius: 26, x, y: 0, fill: '#FFFEFA', nodes: [] }
    doc.frames.push(page)
  }
  const add = (
    type: Kind,
    id: string,
    x: number,
    y: number,
    width: number,
    height: number,
    o: Partial<NodeData> = {},
  ) => page.nodes.push(newLayer(type, x, y, { id, width, height, ...o }))
  const text = (
    id: string,
    t: string,
    x: number,
    y: number,
    w: number,
    h: number,
    size: number,
    weight = 500,
    color = '#172A25',
    align: NodeData['align'] = 'left',
  ) => add('text', id, x, y, w, h, { text: t, size, weight, color, align })
  const icon = (
    id: string,
    g: NodeData['icon'],
    x: number,
    y: number,
    w = 20,
    color = '#182E25',
    extra: Partial<NodeData> = {},
  ) =>
    add('icon', id, x, y, w, w, {
      icon: g,
      color,
      name:
        (
          {
            right: '查看',
            pin: '定位',
            calendar: '日历',
            signal: '信号',
            wifi: '无线网络',
            battery: '电量',
            search: '搜索',
            bookmark: '收藏路线',
          } as Record<string, string>
        )[g || ''] || '图标',
      ...extra,
    })
  const rect = (
    id: string,
    x: number,
    y: number,
    w: number,
    h: number,
    fill: string,
    radius = 0,
    extra: Partial<NodeData> = {},
  ) => add('rect', id, x, y, w, h, { radius, fill, ...extra })
  const go = { type: 'goto', target: 'detail' } as const
  const tip = (message: string) => ({ type: 'toast', message }) as const
  const ink = '#183D34',
    muted = '#738078',
    orange = '#E86433'
  function system(k: string) {
    text(k + 'time', '9:41', 25, 9, 55, 24, 14, 700)
    icon(k + 'signal', 'signal', 296, 12, 16)
    icon(k + 'wifi', 'wifi', 319, 11, 17)
    icon(k + 'battery', 'battery', 343, 9, 22)
    rect(k + 'bar', 134, 777, 122, 5, '#162C25', 6)
  }
  frame('index', '探索首页', 0)
  system('a')
  text('logo', 'Wander.', 22, 52, 196, 39, 30, 800)
  icon('find', 'search', 296, 60, 23, ink, { action: tip('搜索目的地') })
  icon('saved', 'bookmark', 344, 60, 22, ink, { action: tip('我的收藏') })
  text('tagline', '周末出发，找个地方吹吹风。', 23, 94, 338, 24, 14, 400, muted)
  add('image', 'hero', 22, 141, 346, 254, { name: '海岸主图', picture: 'bay', radius: 19, action: go })
  rect('day', 36, 155, 82, 28, '#FFFFFF', 20)
  text('daylabel', '2 天 1 夜', 36, 155, 82, 28, 12, 700, ink, 'center')
  text('title', '海风吹过小渔村', 23, 408, 277, 34, 24, 750)
  icon('where', 'pin', 22, 451, 16, muted)
  text('location', '福建 · 平潭岛', 45, 447, 240, 23, 14, 500, muted)
  rect('more', 316, 415, 50, 50, ink, 28, { action: go })
  icon('visit', 'arrow', 329, 428, 24, '#FFFFFF', { action: go, name: '查看路线' })
  text('other', '更多灵感', 23, 497, 190, 31, 19, 700)
  text('all', '02  /  12', 287, 499, 79, 26, 12, 600, muted, 'right')
  add('image', 'sunset', 22, 541, 166, 114, {
    name: '山峦日落',
    picture: 'peak',
    radius: 14,
    action: tip('日落徒步 · 路线筹备中'),
  })
  add('image', 'forest', 202, 541, 166, 114, {
    name: '林间湖畔',
    picture: 'woods',
    radius: 14,
    action: tip('湖畔露营 · 路线筹备中'),
  })
  text('sname', '去山顶等日落', 23, 662, 168, 28, 15, 650)
  text('fname', '住进湖畔森林', 203, 662, 167, 28, 15, 650)
  rect('rule', 0, 706, 390, 1, '#EBEDE6')
  ;(['compass', 'map', 'heart', 'user'] as const).forEach((g, i) => {
    const name = ['探索', '行程', '喜欢', '我的'][i]
    icon('nav' + i, g, 51 + 89 * i, 720, 22, i ? '#91998D' : orange, { action: tip(name), name })
    text('nt' + i, name, 32 + 89 * i, 744, 60, 18, 11, 600, i ? '#89948C' : orange, 'center')
  })
  frame('detail', '路线详情', 462)
  add('image', 'banner', 0, 0, 390, 350, { name: '封面', picture: 'bay', radius: 0 })
  system('b')
  rect('returnBg', 20, 49, 40, 40, '#FFFFFF', 30, { action: { type: 'back' } })
  icon('return', 'back', 30, 59, 20, ink, { action: { type: 'back' }, name: '返回' })
  rect('favoriteBg', 329, 49, 40, 40, '#FFFFFF', 30, { action: { type: 'toggle', target: 'favoriteOn' } })
  icon('favorite', 'heart', 339, 59, 20, ink, {
    action: { type: 'toggle', target: 'favoriteOn' },
    name: '收藏',
  })
  icon('favoriteOn', 'heart', 339, 59, 20, orange, {
    action: { type: 'toggle', target: 'favoriteOn' },
    hidden: true,
    active: true,
    name: '已收藏',
  })
  rect('paper', 0, 318, 390, 403, '#FFFEFA', 28)
  text('section', 'WEEKEND   /   01', 24, 344, 300, 20, 13, 700, orange)
  text('detailTitle', '海风吹过小渔村', 23, 370, 352, 44, 28, 750)
  icon('loc', 'pin', 23, 426, 16, muted)
  text('place', '福建 · 平潭岛', 44, 422, 127, 24, 14, 500, muted)
  icon('days', 'calendar', 176, 426, 16, muted)
  text('daysLabel', '2 天 1 夜', 198, 422, 140, 24, 14, 500, muted)
  text(
    'intro',
    '沿着环岛公路慢慢走，穿过红顶石厝，在日落前抵达海边，等一场橘子色的晚霞。',
    24,
    466,
    340,
    55,
    15,
    400,
    '#53615A',
  )
  text('route', '行程亮点', 24, 542, 278, 32, 19, 700)
  ;['北港村 · 石厝与海', '长江澳 · 风车落日'].forEach((title, i) => {
    const y = 589 + i * 46
    rect('badge' + i, 24, y, 32, 32, '#E9F1E9', 18)
    text('num' + i, '0' + (i + 1), 24, y, 32, 32, 12, 700, ink, 'center')
    text('row' + i, title, 70, y, 250, 32, 15, 550)
    icon('chev' + i, 'right', 344, y + 7, 17, muted, { action: tip(title) })
  })
  add('button', 'plan', 24, 704, 342, 52, {
    name: '加入行程',
    text: '加入我的行程',
    radius: 16,
    fill: ink,
    size: 17,
    action: tip('已加入周末行程'),
  })
  doc.entry = 'index'
  return doc
}
