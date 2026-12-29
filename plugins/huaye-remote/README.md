# 画页 Huaye · Codex 在线插件

在 Codex 里描述原型，打开返回的编辑链接，就能和 Codex 一起改图。也可以提供有权采集的公开网址，将网页还原为图层，再检查像素差异。

插件通过 `https://huaye.xmyin.com/mcp` 连接画页。画稿和网页采集资料保存在服务端。本机旧稿不会自动上传。请使用自己的画页账号授权，浏览器打开编辑链接时也要登录该账号。

## 首次安装

下面两种方式任选其一。已装过本地版的用户请先看「从旧版升级」。

### Codex CLI

完整解压 `huaye-codex.zip`，保留隐藏的 `.agents` 文件夹。在包含 `.agents` 和 `plugins` 的目录打开终端，运行以下命令。

```sh
codex plugin marketplace add "."
codex plugin add huaye@huaye-local
codex mcp login huaye-canvas
```

在浏览器中核对画页域名并授权，随后新建 Codex 会话。终端在远程主机上时可改用 `codex mcp login huaye-canvas --no-browser`，按终端提示完成授权。回调地址只粘贴回发起登录的终端。保留解压目录供后续升级使用。

### 在 Windows 上为 Codex 安装插件

`huaye-desktop.zip` 是供 Codex 使用的 Windows 插件安装包。安装后，画页编辑器仍在浏览器中打开。

在运行 Codex 的电脑上完整解压 `huaye-desktop.zip`，双击 `Install-Huaye.cmd`。如果电脑有 Node.js 22.14 或更高版本，核对位置后输入 `YES`，安装器会把插件复制到个人目录。没有 Node.js 时也可通过已安装的 Codex CLI 添加插件，按提示选择 Y 并保留解压目录。插件运行时只连接公网服务。

完全退出再重新打开 Codex 桌面客户端。在「插件」中找到「画页 Huaye」，如仍显示「安装」，点击完成安装。按连接提示在浏览器中登录画页并授权，然后新建对话。也可以在同一台电脑、相同 Codex 配置下运行 `codex mcp login huaye-canvas`。

## 从旧版升级

- **旧版通过 Windows 插件安装器安装**　运行新版插件安装器。它会核对原插件的版本和来源，备份个人市场文件，再将画页条目指向新的版本目录。旧版文件和其他插件保留不变。已有自定义个人市场时沿用原市场名称。遇到未知来源或版本冲突时，安装器会停止。
- **旧版通过 CLI 安装**　用 `codex plugin marketplace list --json` 查看 `huaye-local` 的位置。如果它是旧版解压目录，先备份该目录，再将新版包内的 `.agents`、`plugins` 和 `README.md` 合并到同一目录，更新其中的市场文件。若它指向源码仓库，请更新该仓库中的插件源和市场文件。重新运行 `codex plugin add huaye@huaye-local` 和 `codex mcp login huaye-canvas`。不要用压缩包覆盖个人主目录的市场文件。
- **迁移画稿**　需要迁移时，先在原本机版中导出可编辑的画页 JSON，核对内容后在在线画布中导入。请保留本机备份。

升级后重启客户端并新建对话。用 `codex mcp list --json` 核对 `huaye-canvas` 的地址及传输类型，应为 `https://huaye.xmyin.com/mcp` 和 `streamable_http`。如果仍指向本地命令，请检查旧的同名 MCP 设置和市场来源。无需再次添加同名 MCP 服务。

## 开始使用

- 「用画页设计一个图书预约原型，包含列表、详情和预约成功，先给我画布链接。」
- 「用画页读取我选中的按钮，改成深蓝色，保留位置和跳转。」
- 「请用画页把这个已授权的公开网页按 1440 × 900 还原为可编辑图层。用零容差对比，告诉我采集 ID 和剩余差异。」

网页采集由服务端浏览器完成。请勿提交本机或内网网址、含凭据的链接和私密资料。采集结果用 `captureId` 和 `canvas_inspect` 读取。像素比较仅覆盖指定视口和状态。工具读取的图层、截图和网页内容可能进入 Codex 对话。

登录由 Codex 通过 OAuth 完成。无需把密码、令牌或回调地址发给助手，也无需把密钥写进插件。需要断开连接时可运行 `codex mcp logout huaye-canvas`。

参考 [Codex 插件打包与本地市场](https://developers.openai.com/plugins/build/plugins) 和 [Codex MCP 登录](https://learn.chatgpt.com/docs/extend/mcp?surface=cli)。
