# exec · 给 AI 看的说明

> 数据目录：`MOSS_PLUGIN_DATA_DIR`（= `user_data/state/exec/`）。

## 干什么
多语言命令脚本管理器（WebView 界面，可内嵌进 moss / 也能自己开窗）

## 怎么调
```
moss :exec
```
| 参数 | 类型 | 说明 |
|---|---|---|
| `args` | string | 不填 = 打开管理器；list = 列出命令；<别名> [参数] = 直接执行 |

## 形态
- `kind = app`（GUI 程序），runner = `python`，入口 `main.py`
- 它是**交互式界面**，不是给 AI 自动调用的工具 → `ai.expose = false`

### 一份界面两种跑法
| 怎么起 | 走哪条路 | 代码在哪 |
|---|---|---|
| 在 moss 的「界面」选项卡里**内嵌** | 宿主给 `MOSS_UI_EMBED=1`，把它起成**后端进程**：不开窗口，在 stdin/stdout 上说 JSON 行 | `embed.py`（协议）+ `ui/moss-embed.js`（页面侧垫片） |
| 独立窗口 | pywebview 开一扇窗 | `gui_web.py` |
| 没有 pywebview / WebView2 | tkinter 基础界面 | `gui_tk.py` |

**★ 两条路共用同一份 `gui_web.Api`** —— 所以 `Api` 的每个方法都只收**一个 dict**
（`params`），字段按名字取。垫片两种环境都只传一个参数（内嵌是把
`{"id", "method", "params"}` 送进后端进程的 stdin），**别改成位置参数**，一内嵌就散架。
页面那侧的桥只有 `ui/src/api.js` 一处。

**内嵌协议**（一行一个 JSON）：
```
宿主 → 我们： {"id": 1, "method": "cmd_list", "params": {}}
我们 → 宿主： {"id": 1, "ok": true, "result": {…}}
```
★ 规矩：**stdout 只许出 JSON 行**。日志走 `_log()`（stderr）—— 宿主对"不是 `{` 开头"的行
会当输出收进命令行（无害），但**把一条 JSON 拆成两行就真把协议撕了**（别用多行 print）。

**怎么验**：检查内嵌后端协议、页面渲染和宿主 → iframe → 后端链路。

## 网址怎么打开
网址类命令多一个字段 `open_in`，默认 `"panel"`：
- `"panel"` = **在右边直接看网页**。详情面板顶部有两个页签（浏览 / 设置），默认就是浏览；
  多出来的参数框回车即刷新。两条路，按环境自动选：
  1. 本包**自己开窗**（gui_web）时：`panel.py` 开一扇真的 WebView2 窗口，用 `SetParent`
     贴进主窗口的网页区域。这是首选 —— 它是一等公民浏览上下文，
     **GitHub 那种 `X-Frame-Options: deny` 的站也能正常显示**。
  2. 界面被内嵌进 moss 选项卡时没有自己的窗口可贴，`panel_show` 返回失败，
     前端自动改用它自己的 iframe 加载同一个网址（`frameUrl`）。zeen.xin 这类站显示正常；
     而百度搜索页即使没有 XFO 头也不行 —— 它服务端就返回「安全验证」页，
     任何 iframe / 关掉 web security 都过不去。这种站请在「打开方式」里选系统浏览器。
- `"browser"` = 丢给系统默认浏览器。

命令行（`moss :exec bd 关键词`、没有界面）没有可贴的地方，`panel` 会开一扇独立的内置窗口
（`urlwin.py`，独立进程跑，免得抢 GUI 主线程）；找不到装了 pywebview 的解释器就退回系统浏览器。
挑解释器的是 `core._webview_python()`。面板的调试日志在 `MOSS_PLUGIN_DATA_DIR/tmp/panel.log`。

## 数据从哪来
- 参数：`MOSS_PKG_PARAMS` / `MOSS_ARGS`，读不到退回 `sys.argv`。
- 数据目录：`MOSS_PLUGIN_DATA_DIR`；不写自己包目录 —— 重装包会冲掉。

## 副作用
- 声明能力：`{"run": ["python"], "net": []}`
- 写文件：只写 `MOSS_PLUGIN_DATA_DIR` 下面

## 验过的范围
- 命令行、独立窗口、内嵌三条路都跑通过。
- tkinter 兜底那条只在"缺 pywebview"时才会走到，没有单独验过。
