import { createRoot } from 'react-dom/client'
import { App } from './App'
import { Home } from './Home'
import { ShareView, type SharedData } from './ShareView'
import { getCurrent, friendly, online } from './workspace'

const root = createRoot(document.getElementById('app')!)
const shareToken = document.documentElement.dataset.huayeShare
const hasBoardId = online ? new URLSearchParams(location.search).has('id') : location.hash !== '#home'

if (shareToken) {
  fetch('/api/share/' + encodeURIComponent(shareToken), { cache: 'no-store' })
    .then(async (res) => {
      const data = await res.json()
      if (!res.ok) throw Error(data.error || '分享链接不存在或已关闭')
      return data as SharedData
    })
    .then((data) => root.render(<ShareView data={data} />))
    .catch((e) =>
      root.render(
        <div className="empty">
          <h2>无法打开预览</h2>
          <p>{friendly(e)}</p>
        </div>,
      ),
    )
} else if (!hasBoardId) {
  root.render(<Home />)
} else {
  getCurrent()
    .then((data) => root.render(<App first={data} />))
    .catch((e) =>
      root.render(
        <div className="empty">
          <h2>画布未打开</h2>
          <p>{friendly(e)}</p>
          <a href="/">返回项目首页</a>
        </div>,
      ),
    )
}
