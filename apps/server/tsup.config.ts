import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/index.ts"],
  format: ["esm"],
  target: "es2022",
  outDir: "dist",
  // 将 node 内置模块以及含原生/Worker 组件的依赖标记为外部依赖
  external: [/^node:/, "tesseract.js", "@napi-rs/canvas"],
  // 强制打包 workspace 包
  noExternal: ["@doc-pilot/shared"],
  // 不生成类型定义文件
  dts: false,
  // 生成源码映射
  sourcemap: true,
  // 清理输出目录
  clean: true,
});
