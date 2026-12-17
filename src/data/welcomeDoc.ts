export const WELCOME_MARKDOWN = `# Folio — 温润纸感 Markdown 写作台

> 纸墨之间，所见即所得。保留原始纯文本结构，只在需要时轻声显现标记。

欢迎来到 **Folio**。你可以直接点击任意文字开始编辑：输入 \`## \` 时会出现浅灰标题符号，光标离开或回车后自动隐去并成型；把光标移入 **粗体**、\`行内代码\` 或公式 $E = mc^2$ 时，两侧的语法符号会重新浮现方便精修，移开即还原为干净排版。

## 1. 常用排版与任务清单

- [x] **类 Typora 混合实时预览**：底层纯文本不破坏原始格式
- [x] **本地文件管理**：支持单文件打开（\`Ctrl+O\`）、拖拽导入与文件夹目录树
- [x] **最近打开与快速跳转**：\`Ctrl+P\` 随时秒切最近文档，自动记忆打开的标签页
- [x] **截图粘贴与图片资源**：\`Ctrl+V\` 粘贴截图自动存入 \`assets/\` 并嵌入预览
- [ ] 在此勾选任务或尝试点击上方工具栏切换主题

| 快捷键 | 功能说明 | 适用场景 |
| :--- | :--- | :--- |
| \`Ctrl + P\` | 快速跳转最近 / 工作区文件 | 瞬时切换笔记 |
| \`Ctrl + F\` / \`Ctrl + H\` | 文档内查找与替换 | 精修长文内容 |
| \`Ctrl + O\` / \`Ctrl + Shift + O\` | 打开单文件 / 打开文件夹 | 灵活切换模式 |
| \`Ctrl + S\` | 保存当前笔记（另支持自动保存） | 本地磁盘写入 |
| \`Ctrl + /\` | 切换源码模式（纯文本 + 行号） | 查看完整源码 |
| \`Ctrl + \\\` | 展开 / 收起左侧边栏 | 聚焦写作区域 |
| \`Alt + F\` / \`Alt + T\` / \`Alt + Z\` | 专注模式 / 打字机模式 / 禅模式 | 极致心流体验 |

## 2. 数学公式与推导

行内质能方程 $E = mc^2$ 会与正文自然对齐，独立公式块则居中展示：

$$
\\int_{-\\infty}^{\\infty} e^{-x^2}\\,dx = \\sqrt{\\pi}
$$

## 3. 代码高亮

\`\`\`typescript
interface NoteEntry {
  title: string;
  updatedAt: Date;
  tags: string[];
}

export function formatReadingTime(words: number): string {
  const minutes = Math.max(1, Math.ceil(words / 300));
  return \`约 \${minutes} 分钟\`;
}
\`\`\`

## 4. Mermaid 流程图

光标移出代码块即自动呈现流程图，点击图表即可回到源码编辑：

\`\`\`mermaid
flowchart LR
  Idea["灵感碎片"] --> Draft["Folio 写作草稿"]
  Draft --> Formula["公式 · 代码 · 图表"]
  Formula --> Archive["本地 Markdown 归档"]
\`\`\`
`;

export const MATH_DIAGRAMS_MARKDOWN = `# 公式与图表实验室

这里收录了一些常见科研与架构笔记片段，你可以直接点击编辑或复制修改。

## 贝叶斯定理与正态分布

条件概率更新可表示为：

$$
P(H \\mid E) = \\frac{P(E \\mid H) \\cdot P(H)}{P(E)}
$$

标准正态分布概率密度函数为 $f(x) = \\frac{1}{\\sqrt{2\\pi}} e^{-x^2/2}$。

## 系统数据流向

\`\`\`mermaid
sequenceDiagram
  participant User as 写作者
  participant UI as CodeMirror 实时预览
  participant Rust as Tauri 文件内核
  User->>UI: 输入 Markdown / 公式 / 图表
  UI-->>User: 光标移开即呈现，移入显露标记
  User->>Rust: Ctrl + S 或自动保存
  Rust-->>UI: 写入本地 .md 与 assets 图片
\`\`\`
`;

export const WRITING_GUIDE_MARKDOWN = `# 沉浸写作指南

## 三种专注工具

1. **专注模式（Alt + F）**：淡化非当前编辑段落，让注意力始终停留在正在落笔的那几行。
2. **打字机模式（Alt + T）**：无论文档写到第几页，当前光标都会柔和居中，不必总盯着屏幕最底端。
3. **禅模式（Alt + Z）**：收起文件树与标签栏，整块屏幕化作一张安静的暖色信纸。

## 快捷键速记

- \`Ctrl + 1~6\` / \`Ctrl + 0\`：快速设置 1~6 级标题或恢复正文
- \`Ctrl + B\` / \`Ctrl + I\` / \`Ctrl + \`\` / \`Ctrl + K\`：加粗、斜体、行内代码、插入链接
- \`Ctrl + V\`：直接粘贴剪贴板截图并自动保存至当前笔记旁的 \`assets/\` 文件夹

> 好的写作工具应当像一支趁手的钢笔——平时感受不到它的存在，只在停笔回看时觉得字迹干净舒展。
`;
