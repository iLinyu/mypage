---
title: 我的终端工作流：少一点切换，多一点专注
description: 在 Windows 上把终端打磨成顺手的工具，以及那些最终留下来的习惯。
pubDate: 2026-11-12
tags:
  - 工具
  - 效率
  - 终端
---

我曾经很喜欢收集工具。配置文件越堆越长，快捷键越设越多，真正写代码的时间却没有变多。后来做了一次减法，只保留那些每天都会用、并且能减少「上下文切换」的东西。

这篇文章记录目前的状态。它不是教程，更像一份快照。

## 三件基础设施

我的日常环境是 Windows 11，核心只有三件：

1. **Windows Terminal**：窗口、分屏、主题都在这里统一。
2. **PowerShell 7**：交互式命令的主力，跨平台且语法现代。
3. **WSL2**：需要 Linux 工具链时，进入单独的发行版，而不是把 Windows 环境改造成四不像。

分工清楚之后，很多「装什么、配什么」的纠结自然消失了：日常文件操作留在 PowerShell，编译、容器和脚本交给 WSL。

## 保留的几个小工具

| 工具 | 解决的问题 | 使用频率 |
| --- | --- | --- |
| `zoxide` | 按访问历史跳转目录，不再敲长路径 | 每天 |
| `ripgrep` | 在大仓库里快速搜索文本 | 每天 |
| `fd` | 比 `find` 更符合直觉的文件查找 | 经常 |
| `bat` | 带语法高亮的 `cat` | 经常 |
| `fzf` | 模糊查找历史命令与文件 | 偶尔但很值 |

我不会同时安装功能重叠的工具。比如有了 `ripgrep`，就不再折腾其他搜索插件；编辑器里的搜索也只在当前文件内使用。

## 一个克制的 PowerShell 配置

我的 `$PROFILE` 很短，原则是：**每个函数都必须比它替代的操作短**。

```powershell
# 常用别名
function gs { git status --short --branch }
function gp { git pull --rebase }
function ll { Get-ChildItem -Force }

# 历史搜索
Set-PSReadLineOption -HistorySearchCursorMovesToEnd
Set-PSReadLineKeyHandler -Key UpArrow -Function HistorySearchBackward
Set-PSReadLineKeyHandler -Key DownArrow -Function HistorySearchForward

# 提示符只保留当前位置，不堆砌信息
function prompt {
  "PS $($executionContext.SessionState.Path.CurrentLocation)> "
}
```

其中收益最大的是把上下方向键改成**按前缀搜索历史命令**。它不需要记住任何快捷键，却几乎消灭了「刚才那条命令怎么写的」这种小停顿。

## 刻意不做的几件事

- **不追求全键盘操作**。鼠标点一下就能完成的事情，不值得为它设计一套键位。
- **不为每个项目写自动化脚本**。只在重复第三次时再考虑抽象。
- **不把终端主题当项目维护**。能看清文字、颜色不刺眼，就够了。
- **不复制别人的 dotfiles**。别人的肌肉记忆，搬到自己的机器上往往只会增加负担。

> 工具的价值不在于它有多强，而在于它能否让注意力留在问题本身。

## 判断一个习惯是否值得保留

我给自己设了一个简单标准：一项配置如果在两周内没有自然地用到三次，就删掉。

这条规则让我的配置长期保持在一个很小的规模，也让每次换机器时的迁移成本低到可以忽略。省下来的时间，拿去读代码、写文章，或者干脆发会儿呆，都比维护工具更划算。
