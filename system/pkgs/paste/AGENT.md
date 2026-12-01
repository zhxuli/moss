# paste · 给 AI 看的说明

> 数据目录：`MOSS_PLUGIN_DATA_DIR`（= `user_data/state/paste/`）。

## 干什么
常用文本/剪贴板快速粘贴（分组管理，分组间热键可重复，可同时启用多个分组；窗口可拉伸）

## 怎么调
```
moss :paste
```

## 形态
- `kind = app`（GUI 程序），runner = `python`，入口 `main.pyw`
- 它是**交互式界面**，不是给 AI 自动调用的工具 → `ai.expose = false`

## 数据从哪来
- 参数：`MOSS_PKG_PARAMS` / `MOSS_ARGS`，读不到退回 `sys.argv`。
- 数据目录：`MOSS_PLUGIN_DATA_DIR`；不写自己包目录 —— 重装包会冲掉。

## 副作用
- 声明能力：`{"run": ["python"], "clipboard": ["read", "write"], "hotkey": true, "net": []}`
- 写文件：只写 `MOSS_PLUGIN_DATA_DIR` 下面

## 验过的范围
迁移进来的代码没有逐条验过，下面「副作用」是按代码推断的；以实际跑出来的行为为准。
