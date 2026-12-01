# github · 给 AI 看的说明

> 本文件是**给 AI / Agent 读的**（人看界面本身）。写清楚"怎么调、有什么副作用、会怎么失败"。
> ★ 这个包是**界面型**的：它的门面是 `ui/`，但 `main.py` 的**命令行那条路同样是一等公民**
> （每条动作都会先打印"等价命令"，这是这个包存在的意义）。

## 干什么
GitHub / Git 的可视化助手：**每个按钮都告诉你它替你敲了哪一条 git / gh 命令**。
管仓库状态、远端同步、磁盘（含"残存盘符"）、分支 / 提交 / PR / issue，记住用过的路径。

## 三种跑法
| 怎么起 | 走哪条路 | 代码 |
|---|---|---|
| `moss :github` | 独立窗口（pywebview 开一扇窗） | `run_window()` |
| 在 moss 的「界面」选项卡里点运行 | 宿主给 `MOSS_UI_EMBED=1` ⇒ **不开窗**，在 stdin/stdout 上说话 | `Embedded` 类 + `ui/moss-embed.js` |
| `moss :github action=status path=D:\code\x`（或直接跑 `main.py`） | 命令行：**先打等价命令**，再打命令输出 | `cli()` |

★ 上面是**默认配置**下的调法。`moss :github …` 这种裸名要 `user_data/config/config.toml`
把裸名归给插件：`plugin_mode = ":"`，或 `plugin_mode = ""` + `path_mode = ":"`。没这么配的宿主
会报"在 … 及上层没找到以 ':github' 开头的可运行目标" —— 那就直接指明脚本：
`moss user_data/pkgs/github/main.py action=version`（宿主会说"唯一可用候选"，退出码 0）。
`moss -github …` 不行：`-` 开头被宿主当成选项了。

## ★ 长任务：别让一条命令把界面拖死

推 / 拉 / 保存这类会联网、可能跑几分钟的操作，**不要**直接 `call('sync')` 然后干等：

| 方法 | 干什么 | 返回 |
|---|---|---|
| `job_start {method, label, params}` | 把 `method`（任何 Core 方法，如 `sync` / `commit_all` / `shield`）扔到后台线程跑 | **立刻**返回 `{ok, id}` —— 这条 RPC 秒回，永远不会超时 |
| `job_state {id, n}` | 看进度 | `{state: running/done/cancelled, elapsed, silent, lines[], result}` |
| `job_cancel {id}` | 停下（真的 `taskkill /T` 那个子进程树） | `{state}` |

三条约束决定了必须这么干：
1. `ui/moss-embed.js` 里每条 RPC 有 **90 秒**上限（`CALL_TIMEOUT_MS`），到点报"后端没回话"，
   可 git 还在传 —— 首次推送大仓库一定超过 90 秒，人以为失败又点一次。长操作走 `job_*`，
   根本用不到这个上限。
2. 内嵌模式下 **stdout 是协议通道**（一行一个 JSON）。`main.py` 里到处是 `print(...)`，
   这些行进去只会被宿主当垃圾丢掉 ⇒ 界面上什么也看不到。`Embedded` 一启动就把
   `sys.stdout` 接到 `_StdoutToProgress`，**所有 print 自动改道成进度**（进 `job_state` 的
   `lines`）。`_live()` 里**绝不能再 print**：那会自己叫自己（表现为同一行刷很多遍）。
3. 网络卡住时 `p.kill()` 杀不动读管道的线程 ⇒ 主循环自己查 `_job_cancelled()`，一看到就收尾。

`sync.log`（`DATA_DIR/sync.log`）只记**慢的（≥3 秒）和失败的**命令：耗时、退出码、命令原文、
最后 10 行输出。`action=gitlog` 或界面上「更多功能 → 同步日志」读它。必然失败的探路命令
（`rev-parse @{u}` 之类）不记，免得把有用的挤掉。

## 怎么调（命令行）
```
moss :github action=status path=D:\code\my-repo
moss :github action=commit arg="修了个 bug" path=D:\code\my-repo
moss :github action=disks
```
| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `action` | string | 否 | 要跑的动作；**留空 = 开界面**。可选值见下表 |
| `path` | string | 否 | 仓库目录；留空 = 拖进来的目录 / 上次用过的 / 当前目录 |
| `arg` | string | 否 | 动作的附加参数（提交信息 / 分支名 / clone 地址） |

动作（`action`）一览 —— **每一项的"等价命令"就是它真正跑的**：

| action | 等价命令 | 改什么 |
|---|---|---|
| `status` | `git status --short --branch` | 只看 |
| `log` | `git log --oneline --graph --decorate -n 20` | 只看 |
| `diff` | `git diff --stat` | 只看 |
| `branches` | `git branch -vv` | 只看 |
| `remotes` | `git remote -v` | 只看 |
| `tags` | `git tag --sort=-creatordate` | 只看 |
| `fetch` | `git fetch --all --prune` | 只更新远端账本（联网） |
| `pull` | `git pull --ff-only` | 动代码（联网；只快进） |
| `push` | `git push --progress`（没跟踪分支时 `-u origin <分支>`） | 动远端（联网） |
| `loc` | （本地统计：按扩展名数行数） | 只看：多少行代码。两份口径（git 跟踪的 / 磁盘上全部） |
| `precheck` | （本地统计 `git ls-tree -r -l HEAD`） | **只看**：这一推多大、有没有 GitHub 装不下的文件 |
| `bigfiles` | （本地统计 `git ls-files` + 文件大小） | 只看：版本库里谁占体积 |
| `gitlog` | （读 `state/github/sync.log`） | 只看：慢命令的耗时 / 退出码 / 输出尾巴 |
| `ignore` | （读 `.gitignore`，`arg=规则` 则加一条） | 改 `.gitignore` |
| `shield` | 写 `.gitignore` + `git rm -r --cached -- <路径>` | 从版本库去掉（磁盘文件不动） |
| `untrack` | `git rm -r --cached -- <路径>` | 只从版本库去掉，**不动 `.gitignore`** |
| `amend` | `git commit --amend --no-edit` | 并进上一条提交（只在没推过时用） |
| `add_all` | `git add -A` | 动暂存区 |
| `commit`（`arg=` 提交信息） | `git commit -m "<信息>"` | 本地历史 |
| `new_branch`（`arg=` 分支名） | `git checkout -b <名>` | 切分支 |
| `switch`（`arg=` 分支名） | `git checkout <名>` | 切分支 |
| `stash` | `git stash push -u` | 收起改动 |
| `stash_pop` | `git stash pop` | 取出改动 |
| `init` | `git init` | 普通目录一键变仓库（不带 `-b`，老 git 也认） |
| `clone`（`arg=` 地址） | `git clone <地址>` | 下载仓库 |
| `disks` | 本地 API（`GetLogicalDrives` + `disk_usage`） | 只看 |
| `version` | `git --version` | 只看 |
| `gh_auth` / `gh_pr` / `gh_issue` / `gh_repo` | `gh auth status` / `gh pr list` / … | 只看（要装 `gh`） |

## 返回（结构化）
`MOSS_RESULT_FILE` 里是 JSON：`{"ok": bool, "action": str, "path": str, "cmd": str, "out": str, "code": int}`。
退出码：`0` = 成功；`1` = 命令跑了但失败；`2` = action 不认识；`3` = 目录不存在。

## 界面那边（内嵌协议）
一行一个 JSON（`{` 开头的才算消息），**stdout 上别出多行 `print`**，日志一行一条：
```
{"id": 1, "method": "snapshot", "params": {"path": "D:\\code\\x"}}
{"id": 1, "ok": true, "result": {...}}
```
页面能调的方法（`Core` 的公开方法，**一个都不许进任何 HIDDEN 名单**）：
`boot` `actions` `snapshot` `browse` `disks` `net_probe` `gh` `set_path` `forget_path` `run_action` `file_op`
`timeline` `cloud_versions` `show_commit` `switch_branch` `sync` `commit_all` `restore` `mirror` `remote_repo`
`pull_overwrite` `push_check`。界面里所有动作都经 `doSteps()` → `startJob()` 走 `job_*`，别直接
`call()` 干等。

动作类的 6 个方法（`switch_branch` / `sync` / `commit_all` / `restore` / `mirror` / `pull_overwrite`）
都回一份 `{ok, steps:[{label, cmd, ok, ms, out, why}], path, why, ms, cmd, at}`：
**每一步带着自己的等价命令和输出** —— 界面「命令与结果」页就是照着它画的，
所以界面上不会再有"点了不知道干啥"。其余几个回各自的字段（见下表）。

| 方法 | 干什么 | 等价的命令（界面会把每一步都摆出来） |
| --- | --- | --- |
| `timeline` | 时间线 + 本地/远端分支 + 标签，并标出每条提交"已推送 / 只在本地"；每条带 `ver`（`V-<数字>`，数字 = 这条提交的序号，最新一条 = 总提交数），整份带 `total / upstreamTotal / ver / cloudVer / ahead / behind` | `git log --pretty=…` + `git for-each-ref` + `git rev-list --count`（**不联网**） |
| `cloud_versions` | 云端有哪些版本：读本地那份**远端跟踪分支**（`origin/main` 这种）的提交列表，**不联网**，点开秒出；每条带 `ver` / `inLocal`（本地有没有这条）/ `pushed`，整份带 `ref / total / missing / behind / more`。没连远端、还没 fetch 过都回 `{ok:false, why}` 的人话说明，不抛异常 | `git log --oneline -n <limit> <远端跟踪分支>` + `git rev-list --count` |
| `push_check` | 这一推多大：扫 `HEAD` 树里每个文件的大小，`≥50MB` 标 `warn`、`≥100MB` 标 `block`（GitHub 单个文件上限 100MB，这种照推一定失败）；`big[]` 每项带 `path / bytes / size / level / pattern`，整份带 `files`（文件数）/ `bytes` / `size` / `blocked` / `initial` / `commits`（领先几条）/ `limitHard` / `limitWarn` | `git ls-tree -r -l HEAD` |
| `show_commit` | 一条提交的详情：作者 / 文件清单（± 行数）/ 补丁 | `git show <ref>` |
| `switch_branch` | 切分支（`create=true` 新建）；工作区脏时会拦住并给出路 | `git checkout [-b] <名>`，脏且有 `stash=true` 时先 `git stash push -u` |
| `sync` | 一键同步：fetch →（落后且干净就）pull --ff-only →（领先就）push | `git fetch --all --prune` / `git pull --ff-only` / `git push` |
| `commit_all` | 把改动提交（可只提交勾上的 `files`，或只提交已经暂存的 `staged`；`push=true` 顺手推） | `git add -A`（或 `git add -- <paths>`）+ `git commit -m` +（可选）`git push` |
| `restore` | 恢复某条提交。`mode=branch`（默认）= 检出成 `restore-…` 新分支；`mode=worktree` = 工作区拉回去 | `git checkout -b restore-…` / 先 `git stash push -u` 备份再 `git reset --hard` |
| `mirror` | 镜像：`gh_create`（GitHub 建仓库并推，**默认建私有仓库**；只有显式 `private=0` 才建公开）/ `local_clone`（`clone --mirror` 本地备份）/ `add_remote`（加镜像远端 + 推分支标签） | `gh repo create …` / `git clone --mirror` / `git remote add` + `push --all` + `push --tags` |
| `remote_repo` | GitHub 上这个仓库长什么样（描述 / ★ / 默认分支 / 最后推送） | `gh repo view --json …` |
| `pull_overwrite` | **「从 GitHub 覆盖下载」**：fetch →（有改动先 stash 备份）→ reset --hard 上游。本地变得和 GitHub 一模一样 | `git fetch --all --prune` +（脏时）`git stash push -u` + `git reset --hard <upstream>` |

**`commit_all` 的字段**（界面「保存到本地」「备份到云端」都走它）：
- `message` 必填（空着直接拦），`body` 可空 → `git commit -m <标题> -m <说明>`（说明进提交正文）；
- `files=[...]` 只保存勾上的那几个（也收 `|` 分隔的字符串）：`git add -- <paths>` +
  `git commit -m … -- <paths>`。**提交也带路径** —— 否则暂存区里若躺着别的文件（上次操作留下的），
  `git commit` 会把它一起存进去，就违背了"我只勾了这几个"。路径校验：不许绝对路径、不许 `..`；
- `staged=true` 只提交已经暂存的那部分，暂存区空时明确拦住并告诉你怎么办；
- `push=true` 最后补一步 `git push`（没上游就 `-u origin <分支>`）。

**`restore` 的细节**：`mode=branch` 检出成 `restore-<短哈希>-<月日-时分秒>`，重名自动加 `-2`、`-3`
（同一分钟内连点两次「切回」不会撞名）；`mode=worktree` 先 `git stash push -u` 备份再
`git reset --hard`。动手前先确认这条提交在不在（本地没有就先 fetch 一次，都没有就停），
否则会把 `fatal: …` 拼进分支名。`pull_overwrite` 先弹确认（写清会 `git reset --hard <上游>`、
脏改动先备份到 stash）；游离头 / 没连远端时后端拦住并说清怎么办。

**界面长什么样**（一条竖线到底）：本地工作区 → 本地历史记录 → GitHub 云端，中间两条**管道**，
动作按钮就长在管道上（`保存到本地` / `开始记录`、`备份到云端 (N)` / `备到 GitHub`、
`获取最新版 (N)`）。整体 `max-width: 860px` 居中；文件清单 `grid auto-fill minmax(300px, 1fr)`，
宽屏一屏两列。顶部只有「扫描」和「设置」，换文件夹在那颗名字胶囊里；底部一行日志 + 界面版本号 +
「更多功能」入口（分支 / 标记版本 / 镜像 / 命令记录 / 磁盘 / 找回收起的改动 / 从 GitHub 下载一份 / 测连通）。

- **状态引擎**（`viewState()` + `syncUI()`）算 `dirty / unpushed / behind` 三个维度，一次性把三张卡、
  两条管道、所有按钮渲染成对应样子 —— 不用 Tab、不用菜单猜：

  | 状态 | 谁发光 | 管道 | 按钮 |
  | --- | --- | --- | --- |
  | 有未保存改动 | 第一段琥珀 + 边框光晕 | 管道1 琥珀色往下流 | 「保存到本地」琥珀实心 |
  | 有版本待备份 | 第二段电光蓝 | 管道2 蓝色往下流 | 「备份到云端 (N)」蓝色实心 |
  | 云端有新版本 | 第三段引力紫 | 管道2 紫色**往上**流 | 「获取最新版 (N)」紫色描边 |
  | 全部对齐 | 三张卡退成静默态（半透明 0.72，悬停才清晰） | 两条都静止虚线 | 「已保存」/「云端已最新」灰色小胶囊 |

- 动效：管道用 `stroke-dashoffset` 流线（琥珀 / 蓝朝下、紫朝上）；动作触发时轨道里放一颗
  发光小球（`orbDown` / `orbUp`）；折叠面板用 `grid-template-rows: 0fr → 1fr`（比 `max-height`
  顺，不抖）；待上云的记录有蓝色呼吸光。
- **主界面一个 git 术语都没有**："暂存 / 提交 / push / pull / fetch / 分支 / HEAD" 不出现在
  可见文字里，按钮就是人心里那句话。术语只留在「更多功能」、悬停提示和「命令与结果」里 ——
  想看的人看得到，普通人不用懂。
- **三颗主按钮怎么干活**：
  · 「保存到本地」→ `commit_all {message, files, push:false}`；说明框空着也能存（自动填
    "更新 · <时间>"）；文件清单是勾选框、默认全勾，没有"暂存 / 取消暂存"这种按钮。
  · 「备份到云端」→ 先 `push_check` 把这一推多大摆出来（有超过 100MB 的文件就拦住，给
    「照这样硬推」和「屏蔽它们再推」两条路）；有改动就先存再传（`commit_all {push:true}`），
    干净就直接 `sync`；还没连 GitHub 时给建仓库 / 填地址 / 本地备份三条路。
  · 「获取最新版」→ 先弹一句确认（写清本地文件会变得和云端一样、没保存的改动先收起来备份），
    再 `pull_overwrite`。
- **历史记录**：每行 `V-n` + 说明，还没上云的用蓝点、已安全上云的用绿点；悬停给「看」「切回」「删」，
  第一条没上传的还多一颗「上传」。
- **云端版本列表**：可折叠，每行 `V-n` + 说明 +（`本地已有` / `本地还没有`），悬停给「看」「取到本地」；
  「取到本地」两条路 —— 取到一个新分支（不动现有文件，推荐）或覆盖本地文件（先 stash 备份、
  再确认一次），底层都复用 `restore`（`mode=branch` / `mode=worktree`）；「刷新云端」才真联网
  `git fetch`，「查看更早的云端版本…」按 `limit` 多读一些。
- **最近目录下拉**：地址栏右侧箭头点开是最近用过的目录（名字 + 完整路径，仓库带实心圆点，
  不在的标"不在了"，最多 10 条），点一条直接切过去；每条右边 ✕ 单独忘掉，标题栏「清空记录」=
  `forget_path` 传空路径（只清我们记的 `paths.json`，**不碰任何目录里的东西**）；点空白处 /
  按 Esc 收起。数据形状：`snapshot().recent` 直接就是 `[{path, name, exists, repo}, …]`。
- **弹层取值**：多个输入框一律用 `data-f="名字"` + `fieldValues()` 按名字取，不靠 `inputs[0] / inputs[1]`
  的顺序 —— 加一个字段就不会错位。
- ★ **不引任何外部资源**：不要 CDN、不要在线字体、不要图标库（插件要能离线跑）。图标全部内嵌
  SVG（`app.js` 顶上的 `ICON` 表 + `svg()`），字体走系统字体栈（`--mono` 优先 JetBrains Mono，
  没有就退 Consolas）；**别拿 `▾ ◆ ○ ✕ ★ ⑂` 这种字符当图标** —— 字体一换就变形，还显得糙
  （界面检查会拦：页面里出现 `▾`、或 JS 里出现 `◆ ○ ✕` 就失败）。
- **改界面时的缓存规矩**：`index.html` 里 css / js 都带同一个 `?v=` 数，页脚显示同样的
  「界面 v<这个数>」；**改界面时三处一起 bump**（css 的 v、js 的 v、页脚 `UI_VER`）。
  "改了看不到"先看页脚这个数 —— 宿主起的是随机端口的本地临时服务，页面切走不关，
  那一帧可能还跑着缓存的 js / css。
- **云端读不到时不许静默**：`S.cloud` 三态 —— `null` 显示「正在读取云端版本…」；
  `cloud_versions` 失败就把 `why` 显示出来并给「刷新云端」按钮；云端 0 个版本时也给刷新按钮。

## 拖放
`pkg.json` 里 `drop.dir.cwd = true` ⇒ **拖一个文件夹进来 = 把它设成当前仓库**（靠工作目录传进来，
参数里没有任何东西）。拖到内嵌那一帧上时用宿主发的 `drop` 事件（`d.items` 是真实路径）。
页面上只有一个"松手"提示，生命周期按契约 §8 第 8 条管：`captured` 之后不信 `dragleave`，
收提示只能靠 `dragend` / `drop`。

## 副作用
- 写文件：只有**路径记忆** `MOSS_PLUGIN_DATA_DIR/paths.json` 和 `sync.log`（不写自己的包目录）。
- 联网：`fetch` / `pull` / `push` / `clone` / `net_probe` / `gh *`（其余动作全是本地操作）。
- 跑外部命令：一律 `git`（`gh` 只在"gh"那组动作里）；60~300 秒超时，`GIT_TERMINAL_PROMPT=0`
  （不会卡在等密码上）。

## 失败模式
- 目录不是 git 仓库 → `{ok:false, why:"… 不是一个 git 仓库"}`，退出码 1，**不动任何东西**。
- `commit` / `switch` 之类没给 `arg` → `{ok:false, why:"这个动作要填：…", needArg:"…"}`。
- `gh` 没装 / 没登录 → 界面右上角与 gh 那组按钮会说明；跑 `gh_*` 会回 `gh` 自己的报错。
  缺什么用 `env_check` 查、`install_tool` 一键装（界面直接给「帮我装 Git / 帮我装 gh」按钮）。
- 后端回 `need: "gh_login" | "install_gh"` 时，界面会把这一步做成按钮 —— 不让用户只看到一行红字。
- 一推里有 `≥100MB` 的文件 → `push_check` 标 `block`；照推一定失败，而且失败前会先整个传一遍
  （看着像"卡住了"）。屏蔽只写 `.gitignore` + 从索引里去掉，**磁盘文件一个都不删**。
- 网络不通 → 明确的 `why`（有的是超时文案）；`net_probe` 会报往返耗时。

## 验过的范围
- 命令行、独立窗口、内嵌三条路都跑通；内嵌那条是通过 stdio 协议 + 真仓库验的。
- 拖放：代码按契约 §8 那条骨架写全了六道关，但"拖进来"这一步只能人手拖一次，没有自动化覆盖。
- `gh` 那组动作、`mirror mode=gh_create`、`remote_repo` 没有真调用过；缺 `gh` 的环境只能验
  "缺 gh 时怎么优雅地说明"。
- 界面静态检查（`el()` 的 id 对得上、没引外网资源、`node --check` 过）不等于"运行时没 JS 报错"；
  配色 / 排版只有人眼能判。

## 怎么自己验
用临时脚本造一个真 git 仓库和一个裸仓库当远端，逐个调用后端方法并按命令断言，
再走 stdio 协议和界面静态检查。临时脚本不要提交。

界面这边要一起查的（静态检查 + 把真后端数据塞给页面渲一遍、dump DOM 查）：
- 三段都在、两条管道、三个主动作；顶部没有多余 Tab；四态样式齐（`node-active-amber` /
  `node-active-blue` / `node-active-purple` / `node-done`）；`flowDown` / `flowUp`、
  `orbDown` / `orbUp`、折叠 `0fr → 1fr`、待上云的呼吸光都在。
- 主界面**可见文字里不许有 git 术语**（按 `<[^>]*>` 剥掉标签后再查）；没有 CDN / 在线字体；
  图标是内嵌 SVG 不是图标库；三颗主按钮各接在哪个后端方法上要对得上。
- 云端列表接的是 `cloud_versions`、每条带 `V-n` 与 `inLocal`、「取到本地」两条路都在、能联网刷新；
  `S.cloud` 为 `null` 时显示"正在读取"、失败时给原因 + 刷新按钮。
- css / js 的 `?v=` 一致，且与页脚 `UI_VER` 一致。加 `?v=` 之后断言用前缀 `src="app.js`，
  别写整串，否则 `html.index('src="app.js"')` 找不到。
- 造一个"云端有、本地还没有"的版本（远端再提交、本地只 fetch），确认列表标出"本地还没有"且
  `missing=1`，再用 `restore(mode=branch)` 真取到本地、确认文件里有那个东西。
- ★ 测「取到本地」会把测试仓库切到 `restore-…` 分支上，接着测 `pull_overwrite` 就会报
  "远端没有这条分支" —— 收尾 `git checkout main`。
- 改完界面要在真数据上渲一遍、dump DOM 查（光看静态字符串检查不够）；遇到"改了看不到"先分清
  是代码没画还是页面是缓存的（页脚那个版本号就是干这个的）。
