# Doc Pilot — 基于 RAG 的智能知识库问答系统

> 将非结构化文档变为可对话的知识库，实现“上传即问答”。

## 核心特性

| 特性 | 说明 |
|------|------|
| **Hybrid 检索** | 向量语义召回 + 关键词词法召回，RRF 融合 + 覆盖率重排 |
| **多轮 Query 改写** | 自动解析追问中的指代/省略，提升检索准确率 |
| **多模型热切换** | SiliconFlow / Gemini / DeepSeek 运行时一键切换 |
| **LLM 可观测性** | Token 用量、成本估算、延迟监控、Prompt 调试面板 |
| **PDF 表格检测** | 双层检测机制：基础文本启发式 + 高级坐标分析，支持跨页表格、合并单元格、置信度评分 |
| **多模态文档处理** | 支持标题/表格/列表/正文的结构化识别与分片 |
| **检索质量评审** | 可视化向量/关键词/Hybrid 三种策略的得分分布与排名变化 |
| **量化评估** | 基于 golden set 计算 Recall@K / Precision@K / MRR / nDCG@K / Hit@K，可选 LLM-as-judge 打分上下文充分性 |
| **文档分块检测** | 分片策略效果可视化：长度分布、token 密度、向量化状态、chunk 类型标注 |
| **切分策略 A/B 对比** | 递归字符切分 vs 语义切分（embedding 相似度骤降处切分），可视化对比 chunk 数量/大小/语义一致性 |
| **Agent 智能体** | 基于 Function Calling 的工具调用引擎，支持知识库搜索、计算器、时间查询等工具，ReAct 循环自主推理 |
| **用户认证** | JWT 认证 + bcrypt 密码加密，知识库数据按用户隔离，可选认证过渡方案 |
| **用户反馈闭环** | 点赞/踩 + 原因收集，支持检索质量持续迭代 |
| **SSE 流式对话** | 打字机效果 + 引用溯源 + 阶段提示 |

## 系统架构

```
┌─────────────────────────────────────────────────────────────────┐
│                        前端 (Next.js 14)                        │
│  ┌──────────┐  ┌──────────────┐  ┌───────────┐  ┌───────────┐ │
│  │ 知识库管理 │  │  文档上传管理  │  │ 对话管理   │  │ SSE 流式  │ │
│  └────┬─────┘  └──────┬───────┘  └─────┬─────┘  └─────┬─────┘ │
│       └────────────────┴────────────────┴───────────────┘       │
│                         Zustand + TanStack Query                │
└──────────────────────────────┬──────────────────────────────────┘
                               │ REST API + SSE
┌──────────────────────────────┴──────────────────────────────────┐
│                      后端 (Hono + Node.js)                      │
│  ┌────────────┐  ┌────────────┐  ┌──────────────────────────┐  │
│  │ 知识库 CRUD │  │ 文档处理管线 │  │     RAG 问答引擎         │  │
│  │            │  │            │  │  检索 → Prompt → 流式生成 │  │
│  └────────────┘  └─────┬──────┘  └────────────┬─────────────┘  │
│                        │                      │                 │
│              ┌─────────┴─────────┐   ┌────────┴────────┐       │
│              │  Hybrid Retrieval  │   │  Multi-Provider  │       │
│              │ Vector+KW+RRF+重排│   │  热切换 + 重试  │       │
│              └─────────┬─────────┘   └─────────────────┘       │
└────────────────────────┼────────────────────────────────────────┘
                         │
┌────────────────────────┴────────────────────────────────────────┐
│              PostgreSQL 16 + pgvector                            │
│  ┌──────────────┐  ┌────────────┐  ┌────────────────────────┐  │
│  │knowledge_bases│  │ documents  │  │   document_chunks      │  │
│  │              │  │            │  │  content + vector(1024) │  │
│  └──────────────┘  └────────────┘  │  余弦相似度索引         │  │
│  ┌──────────────┐  ┌────────────┐  └────────────────────────┘  │
│  │conversations │  │  messages  │                               │
│  └──────────────┘  └────────────┘                               │
└─────────────────────────────────────────────────────────────────┘
```

## 技术栈

| 层 | 技术 | 用途 |
|----|------|------|
| 前端 | Next.js 14 (App Router) | React 全栈框架 |
| | TypeScript | 全链路类型安全 |
| | Tailwind CSS + shadcn/ui | 原子化 CSS + 组件库 |
| | Zustand + TanStack Query | 客户端状态 + 服务端状态 |
| 后端 | Hono | 轻量高性能 Web 框架，原生 SSE |
| | Prisma ORM | 类型安全数据库操作 |
| | PostgreSQL 16 + pgvector | 关系型数据 + 向量存储 |
| AI | BGE-M3 (SiliconFlow) | Embedding 模型 (1024维) |
| | DeepSeek / Gemini / SiliconFlow | Chat 模型（运行时热切换） |
| | RAG + Hybrid Retrieval | 检索增强生成 |
| 工程化 | Turborepo + pnpm | Monorepo 构建缓存 |
| | Docker Compose | 一键部署 |
| | Vitest | 单元测试 (40+ cases) |

## 快速开始

### 前置条件
- Node.js >= 18
- pnpm >= 9
- Docker

### 本地开发

```bash
# 1. 安装依赖
pnpm install

# 2. 启动数据库
docker compose up -d db

# 3. 配置环境变量
cp .env.example .env
# 编辑 .env 填入 API Key

# 4. 初始化数据库
pnpm db:generate && pnpm db:push

# 5. 启动开发服务器
pnpm dev
```

- 前端: http://localhost:3000
- 后端: http://localhost:4000

### Docker 一键部署

```bash
# 设置 JWT 签名密钥（必须，用于登录令牌签发与校验）
export JWT_SECRET="$(openssl rand -hex 32)"

# 启动全部服务（DB + Server + Web）
docker compose up -d --build

# 初始化数据库
docker compose exec server npx prisma db push
```

## 环境变量

| 变量 | 说明 | 默认值 |
|------|------|--------|
| `DATABASE_URL` | PostgreSQL 连接字符串 | `postgresql://postgres:postgres@localhost:5432/doc_pilot` |
| `JWT_SECRET` | JWT 签名密钥（生产必须设置） | 内置开发密钥（仅限本地） |
| `EMBEDDING_API_KEY` | Embedding 服务 API Key | - |
| `EMBEDDING_BASE_URL` | Embedding 服务地址 | `https://api.siliconflow.cn/v1` |
| `EMBEDDING_MODEL` | Embedding 模型名 | `BAAI/bge-m3` |
| `SILICONFLOW_API_KEY` | SiliconFlow Chat API Key | - |
| `DEEPSEEK_API_KEY` | DeepSeek API Key | - |
| `GEMINI_API_KEY` | Gemini API Key | - |
| `DEFAULT_PROVIDER` | 默认 Chat Provider | `siliconflow` |
| `NEXT_PUBLIC_SERVER_URL` | 前端调用后端地址 | `http://localhost:4000` |

## RAG 管线设计

### 文档处理流程

```
上传文件 → 解析(PDF/MD/TXT) → 递归字符分片(500字/50重叠) → BGE-M3 向量化(1024维) → pgvector 存储
```

### Hybrid 检索流程

```
用户提问
  │
  ├─→ 多轮 Query 改写（指代消解，首轮跳过）
  │
  ├─→ 向量检索 (cosine similarity, candidateK=20)
  │       └─→ 排序列表 A
  │
  ├─→ 关键词检索 (分词 + SQL 子串匹配, candidateK=20)
  │       └─→ 排序列表 B
  │
  ├─→ RRF 融合 (k=60): score = Σ 1/(k + rank + 1)
  │
  ├─→ 覆盖率重排: finalScore = rrfScore × (1 + 0.5 × coverage)
  │
  └─→ Top-K 结果 → 构建 Prompt → LLM 流式生成
```

### 关键设计决策

- **pgvector 而非独立向量库**: 与业务数据同一实例，事务一致性保证，零额外运维
- **Embedding 与 Chat Provider 解耦**: 切换 Chat 模型不影响向量空间一致性
- **RRF 融合而非分数归一化**: 基于排名而非分数，避免异构信号校准问题
- **SSE 而非 WebSocket**: 单向流式场景更简单，原生 HTTP 兼容性好

## 项目结构

```
doc-pilot/
├── apps/
│   ├── web/                    # 前端 Next.js 应用 (port 3000)
│   │   └── src/
│   │       ├── app/            # App Router 页面路由
│   │       ├── components/     # React 组件
│   │       │   ├── chat/       # 对话相关（流式渲染、引用源、反馈、导出）
│   │       │   ├── eval/       # 检索评审看板
│   │       │   ├── chunks/     # 文档分块检测器
│   │       │   ├── knowledge/  # 知识库管理
│   │       │   └── layout/     # 布局（导航、日志抽屉、模型选择器）
│   │       ├── hooks/          # useChat, useHotkeys
│   │       ├── stores/         # Zustand 状态管理
│   │       └── lib/            # API 客户端、工具函数
│   └── server/                 # 后端 Hono 服务 (port 4000)
│       └── src/
│           ├── routes/         # API 路由 (chat/documents/eval/logs/config)
│           ├── services/       # 业务逻辑 (chatService/retrievalService/embeddingService)
│           ├── pipeline/       # 文档处理管线 (pdfParser/textSplitter/vectorStore/reranker/tokenizer)
│           ├── providers/      # 多模型提供商 (deepseek/gemini/siliconflow)
│           └── lib/            # 基础设施 (logger/observability/retry)
├── packages/
│   └── shared/                 # 前后端共享类型定义与常量
├── docker-compose.yml          # PostgreSQL + pgvector + 应用服务
├── Dockerfile.server           # 后端容器化
├── Dockerfile.web              # 前端容器化
└── turbo.json                  # Turborepo 构建配置
```

## 快捷键

| 快捷键 | 功能 |
|--------|------|
| `Cmd/Ctrl + N` | 新建对话 |
| `Cmd/Ctrl + K` | 搜索对话 |
| `Cmd/Ctrl + Shift + L` | 打开日志/可观测性面板 |
| `Esc` | 关闭抽屉 |

## License

MIT
