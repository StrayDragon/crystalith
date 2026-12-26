// d3 单实例收敛在根 package.json 的 overrides：@xyflow/system 的
// getD3Transition 依赖 d3-transition 扩展 d3-selection 原型；lock 里
// 并存 d3-selection 3.0.0（多处嵌套）与 3.0.1（d3 umbrella）时扩展可能
// 打到另一份实例，全量测试报 selection.transition is not a function
// （单文件可通过）。恢复条件：上游收敛为单一 d3-selection 后（如 xyflow
// 13 评估时）移除 overrides 并全量复验。
import { withRsbuildConfig } from '@rstest/adapter-rsbuild';
import { defineConfig } from '@rstest/core';

const includeExperimentalTests = process.env.RSTEST_INCLUDE_EXPERIMENTAL === '1';

export default defineConfig({
  // Reuse rsbuild.config.ts (alias/react/single react copy) for the test runtime.
  extends: withRsbuildConfig(),
  testEnvironment: 'jsdom',
  globals: true,
  setupFiles: ['./src/rstest.setup.ts'],
  exclude: [
    '**/node_modules/**',
    'vendor/**',
    ...(includeExperimentalTests ? [] : ['**/*.experimental.test.*']),
  ],
});
