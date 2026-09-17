# Knowledge Chat - 知识库问答助手

基于 RAG（检索增强生成）的知识库问答助手，支持文档上传、智能检索和 AI 对话。

## 技术栈

### 前端
- **Next.js 14** (App Router) - React 全栈框架
- **TypeScript** - 类型安全
- **Tailwind CSS** + **shadcn/ui** - 样式与组件
- **Zustand** - 状态管理
- **TanStack Query** - 服务端状态管理
- **SSE Streaming** - 流式对话体验

### 后端
- **Hono** - 轻量高性能 Web 框架
- **Prisma ORM** - 类型安全数据库操作
- **PostgreSQL** + **pgvector** - 关系型数据库 + 向量存储

### AI
- **DeepSeek API** - Embedding + Chat（兼容 OpenAI SDK）
- **LangChain.js** - AI 应用框架
- **RAG 架构** - 检索增强生成

### 工程化
- **Turborepo** + **pnpm** - Monorepo 管理
- **Docker Compose** - 一键启动开发环境
- **Vitest** - 单元测试

## 快速开始

### 前置条件
- Node.js >= 18
- pnpm >= 9
- Docker

### 安装步骤

1. 克隆项目
```bash
cd knowledge-chat
```

2. 安装依赖
```bash
pnpm install
```

3. 启动数据库
```bash
docker compose up -d
```

4. 配置环境变量
```bash
cp .env.example .env
# 编辑 .env 填入你的 DeepSeek API Key
```

5. 初始化数据库
```bash
pnpm db:generate
pnpm db:push
```

6. 启动开发服务器
```bash
pnpm dev
```

- 前端: http://localhost:3000
- 后端: http://localhost:4000

## 项目结构

```
knowledge-chat/
├── apps/
│   ├── web/              # 前端 Next.js 应用
│   │   └── src/
│   │       ├── app/      # App Router 路由
│   │       ├── components/ # React 组件
│   │       ├── hooks/    # 自定义 Hooks
│   │       ├── stores/   # Zustand 状态管理
│   │       └── lib/      # 工具函数
│   └── server/           # 后端 Hono 服务
│       ├── src/
│       │   ├── routes/   # API 路由
│       │   ├── services/ # 业务逻辑
│       │   ├── pipeline/ # 文档处理管线
│       │   └── db/       # 数据库配置
│       └── prisma/       # Prisma Schema
├── packages/
│   └── shared/           # 共享类型和常量
└── tests/                # 测试文件
```

## 核心功能

- 多知识库管理
- 文档上传（PDF / Markdown / TXT）
- 智能文档分片 + 向量化
- RAG 检索增强问答
- 流式对话（打字机效果）
- 引用溯源
- 多轮对话
- 对话历史管理

## 环境变量

| 变量 | 说明 |
|---|---|
| `DEEPSEEK_API_KEY` | DeepSeek API Key |
| `DEEPSEEK_BASE_URL` | DeepSeek API 地址（默认 https://api.deepseek.com） |
| `DATABASE_URL` | PostgreSQL 连接字符串 |
| `NEXT_PUBLIC_SERVER_URL` | 后端 API 地址 |

## 架构说明

### RAG 流程

```
文档上传 → PDF解析 → 文本分片 → Embedding向量化 → 存入pgvector
                                                             
用户提问 → 问题向量化 → 余弦相似度检索Top-K → 构建Prompt → DeepSeek流式生成
```

### 技术选型理由

- **pgvector**: 避免额外部署向量数据库，PostgreSQL 事务一致性保证数据可靠
- **DeepSeek**: 国产大模型，API 兼容 OpenAI 格式，成本仅为 GPT-4o 的 1/10
- **Hono**: TypeScript-first，性能优秀，比 Express 更现代
- **Turborepo**: Monorepo 缓存机制加速构建，前后端共享类型定义

## License

MIT
