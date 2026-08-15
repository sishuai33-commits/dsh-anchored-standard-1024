# dsh-anchored-standard-1024（中文说明）

一个实验性的 DeepSeek Harness **agent preset**：首个模型请求用 Minimal 同款
system prompt、双工具目录（`bash` + `read`）、1024 token 输出预算，并**剥离**
自动注入的工作区指令摘要与技能目录；会话出现第一个持久信号（工具调用**或**
助手回复）后，恢复完整 Standard 工具目录与正常预算。

这是社区项目，不是 DeepSeek 官方 preset，与 DeepSeek 无隶属/背书关系。

## 为什么

DeepSeek V4 Pro 对 API 可见的工具目录和首个请求的形状非常敏感。完整 25 工具的
Standard 开场 + 大预算容易把模型推进"先到处看"的轨迹；Minimal 开场能锚定
"先动手"的轨迹，但永久只有两个工具。

本 preset 把"开场轨迹选择"与"后续工具使用"拆开：

1. 保留 Minimal-complete system prompt；
2. 首个请求 = `bash` + `read`、`maxTokens=1024`、技能目录/工作区指令摘要被剥离；
3. 首个持久信号（工具调用或助手回复）之后恢复完整 Standard 工具目录与正常预算，
   之后不再收窄。

与上游 [xiaobright/dsh-anchored-standard](https://github.com/xiaobright/dsh-anchored-standard) 的差异：

| | 上游 | 本 preset |
|---|---|---|
| 开场工具 | `bash` + `str_replace_editor` | **`bash` + `read`** |
| 首轮预算 | adapter 默认 | **1024 token** |
| 升级信号 | 首次工具调用 | 工具调用**或**回复（`either`） |
| 首轮上下文 | minimal | minimal + 显式按 source 剥离 |

## 机制

```
第 1 个请求                      第 2+ 个请求（升级后）
────────────────────────────     ─────────────────────────────
system: Minimal-complete         system: 不变（complete）
tools: [bash, read]              tools: 完整 Standard 目录
maxTokens: 1024                  maxTokens: 沿用上一请求头
技能目录: 剥离                    技能目录: 正常注入
AGENTS.md 摘要: 剥离              AGENTS.md 摘要: 正常注入
```

阶段从**持久会话事件**推导，resume/reload 不丢状态。三个过滤器全部 fail-open：
任何错误都回退为完整目录，不会把会话搞坏。

## 证据（n=1，诚实披露）

本地实验 2026-08-16，`deepseek-v4-pro`，同一真实任务（"invest 架构治本调研与
方案"）在 Standard 与本 preset 两个全新会话各跑一次，隐名全文盲审：

| | Standard | Anchored Standard（本 preset） |
|---|---|---|
| 盲审总分（/100） | 82 | **94** |
| 首轮工具 | 25 工具 / 256000 | `bash`+`read` / 1024 |
| 工具调用数 | 51 | 85 |
| 重复读 | 0 | 2 |

**诚实解读**：anchored 得分更高、多抓出 3 个真实机制缺陷，但也多用了 34 次
工具调用。这只是**单一任务类型的单个样本**——它证明 preset 按设计工作，不证明
普遍更好。请在你自己的工作负载上试了再下结论。

## 安装

克隆仓库，把 `preset/` 目录拷进用户 preset 根（id 为 `anchored-standard-1024`）：

```bash
git clone https://github.com/sishuai33-commits/dsh-anchored-standard-1024.git
mkdir -p ~/.dsh/.agent-presets
cp -R dsh-anchored-standard-1024/preset ~/.dsh/.agent-presets/anchored-standard-1024
```

重启 DSH，新开会话，在 preset 选择器里选 **Anchored Standard (1024)**。
首轮验证：解压会话日志 `session.jsonl.zstd`，第一个 `request/header` 应为
`config.maxTokens == 1024` 且 `tools == ["bash", "read"]`。

卸载：

```bash
rm -rf ~/.dsh/.agent-presets/anchored-standard-1024
```

## 验证（三层，越靠前越可靠）

1. **单测**——14 个 bootstrap 过滤器确定性测试，无需模型端点，CI 每次 push 必跑：
   ```bash
   npm test
   ```
2. **官方组合校验**——把 preset 临时放进一个 root，用 harness 自己的
   `discoverPresets` 验证（与 preset 选择器同一条代码路径，能抓坏行/缺文件）。
   需要本机已装 DeepSeek Harness：
   ```bash
   npm run verify   # node verify/check-preset.mjs
   npm run check    # 语法 + 单测 + 组合校验
   ```
3. **真实端点冒烟（手动可选）**——安装 preset 后开新会话，解压
   `session.jsonl.zstd` 检查第一个 `request/header`：`config.maxTokens == 1024`
   且 `tools == ["bash","read"]`。CI 不跑这层（需要模型凭证）。

## 文件

```
preset/
  preset.yml             展示元数据
  agent.cordis.yml       组合（persona/tools/skills/planning/...）
  tool-bootstrap.mjs     三个首轮过滤器
test/
  tool-bootstrap.test.mjs
```

## 许可与署名

MIT。本 preset 派生自
[xiaobright/dsh-anchored-standard](https://github.com/xiaobright/dsh-anchored-standard)
（MIT），见 `NOTICE`。DeepSeek Harness 及其 presets 归各自权利人所有；本项目
独立且实验性。
