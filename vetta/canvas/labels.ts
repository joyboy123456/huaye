// Derived from Open Vetta locales/zh.json. Adapted Chinese controls for Huaye.
const labels: Record<string, string> = {
  'controlbar.designSystems': '绘图工具',
  'canvas.size.panelLabel': '新建 Frame 的预设尺寸',
  'canvas.size.panelHint': '选择尺寸，或直接在画布上拖出画框',
  'canvas.size.panelHintResize': '改「{{name}}」的尺寸，选一个预设',
  'canvas.size.portrait': '竖屏',
  'canvas.size.landscape': '横屏',
  'canvas.size.category.phone': '手机',
  'canvas.size.category.desktop': '桌面',
  'canvas.size.category.watch': '手表',
  'canvas.size.category.paper': '纸张',
  'canvas.size.category.ipad': '平板',
  'controlbar.undo': '撤销',
  'controlbar.redo': '重做',
  'undo.tip.undo': '撤销：{{action}}',
  'undo.tip.redo': '重做：{{action}}',
  'controlbar.select': '选择',
  'controlbar.hand': '抓手',
  'controlbar.frame': '新建画框',
  'controlbar.zoomIn': '放大',
  'controlbar.zoomOut': '缩小',
  'controlbar.zoomReset': '适应画布 · 0',
  'controlbar.note': '批注',
  'notes.visibility.show': '显示备注',
  'notes.visibility.hide': '隐藏备注',
  'controlbar.history': '版本历史',
}
export function t(key: string, params: Record<string, string> = {}) {
  return (labels[key] ?? key).replace(/{{(\w+)}}/g, (_, k) => params[k] ?? '')
}
