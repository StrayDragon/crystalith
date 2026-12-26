---
name: react-flow
description: >-
  在真实项目中安装、编写、调试或评审 React Flow（@xyflow/react，概念以当前大版本 v13 为准）节点画布时使用。若项目仍停留在相邻的
  v12，先对照文内差异再写。不用于 v11 及更早、Mermaid、纯 SVG 或其他流程图库。
---
# React Flow（@xyflow/react）

示例与概念以最新大版本为准。官方文档是最终依据；本 skill 是有日期的工作备忘，不能代替当前文档。

检索核对日：**2026-12-01**（Asia/Shanghai）。当时 npm 上 `@xyflow/react` 的 latest 是 **13.0.3**（2026-11-23 发布）。优先查阅：

- 文档索引：https://reactflow.dev/llms.txt
- 指南合集：https://reactflow.dev/llms-medium.txt
- v13 迁移：https://reactflow.dev/learn/troubleshooting/migrate-to-v13
- 发行说明：https://github.com/xyflow/xyflow/releases

本 skill 只教 **v13**。与最新相差一个大版本的 **v12**，先按本文编写，再对照文末差异补丁，不要把两套 API 混写。v11 及更早（旧包 `reactflow` / `react-flow-renderer`，相差两个或以上大版本）不要套用这里的示例；先按官方 [v12 迁移指南](https://reactflow.dev/learn/troubleshooting/migrate-to-v12) 升到 `@xyflow/react`，再升到当前版本。

## 1. 先做的检查

1. 读 `package.json` / lockfile，确认是 `@xyflow/react` 以及主版本。
2. 主版本是 13：按正文写。是 12：正文加文末对照。更旧：先升级，不要直接抄示例。
3. v13 需要 React 18+；项目里自己用了 Zustand，则需要 Zustand 5。
4. 不要写 `proOptions={{ hideAttribution: true }}`。去掉 attribution 需要 [React Flow Pro](https://reactflow.dev/remove-attribution) 订阅。

## 2. 安装与最小画布

```bash
npm install @xyflow/react
```

使用具名导入：`import { ReactFlow } from '@xyflow/react'`。

```tsx
import { useCallback, useState } from 'react';
import { ReactFlow, addEdge } from '@xyflow/react';
import '@xyflow/react/style.css';

const initialNodes = [
  { id: 'n1', position: { x: 0, y: 0 }, data: { label: 'Node 1' } },
  { id: 'n2', position: { x: 0, y: 100 }, data: { label: 'Node 2' } },
];
const initialEdges = [{ id: 'n1-n2', source: 'n1', target: 'n2' }];

export default function App() {
  const [nodes, setNodes] = useState(initialNodes);
  const [edges, setEdges] = useState(initialEdges);

  const onNodesChange = useCallback(
    (changes) => setNodes((nds) => changes.applyTo(nds)),
    [],
  );
  const onEdgesChange = useCallback(
    (changes) => setEdges((eds) => changes.applyTo(eds)),
    [],
  );
  const onConnect = useCallback(
    (connection) => setEdges((eds) => addEdge(connection, eds)),
    [],
  );

  return (
    <div style={{ width: '100%', height: '100vh' }}>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        fitView
      />
    </div>
  );
}
```

非协商规则：

- 必须导入 `@xyflow/react/style.css`。缺样式时常见现象是 Background / Panel 还在，节点不可见或高度为 0。若要完全自建视觉样式，用 `base.css`。官方示例主题 `xy-theme.css` 与默认 `style.css` 二选一，不要叠两套。
- Tailwind CSS 4：在全局 CSS 里、在 `@import "tailwindcss"` **之后**导入，不要在被组件间接导入的文件里单独引。样式包在 `@layer xyflow` 中。
- `<ReactFlow>` 的父容器必须有非零宽高。这是空白画布最常见原因。
- 不要默认导入，也不要引入旧包 `reactflow`。

## 3. 受控节点与边

非平凡应用优先受控模式：传入 `nodes` / `edges`，并接线 `onNodesChange` / `onEdgesChange`。用户可以拉线时再加 `onConnect`（通常用 `addEdge`）。不要原地修改 node/edge 对象，应创建新对象。

`onNodesChange` / `onEdgesChange` 收到的是 changeset，用 `changes.applyTo(nds)` 应用。不要使用已不再导出的 `applyNodeChanges` / `applyEdgeChanges`。

`useNodesState` / `useEdgesState` 适合简单画布。需要与业务 store、持久化或自定义 change 中间件集成时，用 `useState` 或外部 store 自己接线。

- 未接线 `onNodesChange` 的受控图会拖不动、选不中。
- 数据更新优先 `useReactFlow().updateNodeData(id, partialOrUpdater)` / `updateEdgeData`，避免为改一个字段就 map 整份数组。
- 重连边用 `onReconnect` + `reconnectEdge`。
- `useReactFlow`、`useNodesData`、`useNodeConnections` 以及 store hooks，必须写在 `<ReactFlowProvider>` 或 `<ReactFlow>` 内部。
- 不要把拖拽过程中的瞬态位置同步进全局业务 store；在 `dragging === false` 时再回写。
- 用户已经手动平移/缩放后，不要因数据刷新反复调用 `fitView`。

只读或演示图可用 `defaultNodes` / `defaultEdges`。

## 4. 核心对象

节点必要字段：`id`、`position: { x, y }`、`data`。常见可选字段：`type`、`style` / `className`、`draggable` / `selectable` / `connectable`、`hidden`、`parentId`、`extent`、`expandParent`。

边必要字段：`id`、`source`、`target`。多 Handle 时必须设 `sourceHandle` / `targetHandle`，并与 Handle 的 `id` 完全一致。内置边类型：`default`（贝塞尔）、`straight`、`step`、`smoothstep`。

- `node.measured.width` / `node.measured.height` 是渲染后测到的尺寸，首次渲染可能是 `undefined`。布局和 `fitView` 应等 `useNodesInitialized()` 再跑。
- 顶层 `node.width` / `node.height` 是固定内联尺寸，适合 SSR 或故意锁死大小。需要客户端再测量时，用 `initialWidth` / `initialHeight`。
- 节点 `position` 是 flow 坐标系。鼠标/拖放用 `screenToFlowPosition`，不要用已废弃的 `project`。
- 改子流程父节点用 `useReactFlow().changeParent(id, newParentId)`，屏幕位置保持不变。

## 5. 自定义节点、边与 Handle

`nodeTypes` 和 `edgeTypes` **必须是稳定引用**：放在组件外部，或 `useMemo`。在 render 里现场创建对象会导致全部节点/边卸载重挂。自定义节点/边用 `React.memo`（若已启用 React Compiler，可省略手工 `memo`，但稳定的 `nodeTypes` 引用仍然需要）。

```tsx
import { memo } from 'react';
import { Handle, Position, type NodeProps } from '@xyflow/react';
import type { TaskNode } from './types';

export const TaskNodeComponent = memo(function TaskNodeComponent({
  data,
  selected,
}: NodeProps<TaskNode>) {
  return (
    <div className={selected ? 'selected' : undefined}>
      <Handle type="target" position={Position.Left} />
      <input className="nodrag" value={data.label} onChange={/* ... */} />
      <Handle type="source" position={Position.Right} id="out" />
    </div>
  );
});

export const nodeTypes = { task: TaskNodeComponent };
```

- 同一 `type` 有多个 Handle 时，必须设置互不相同的 `id`。用 `Position` 枚举，不要写 `"right"` 这种字符串。
- 隐藏 Handle 只能用 `visibility: hidden` 或 `opacity: 0`，禁止 `display: none`（宽高会变成 0，边会错位或消失）。
- 动态增删或移动 Handle 之后，在 DOM 提交后（例如 `useEffect`）调用 `useUpdateNodeInternals()`。
- 官方工具类：`nodrag`、`nopan`、`nowheel`。禁用删除快捷键用 `deleteKeyCode={null}` 等 props，不要用未在官方文档出现的 `nokey` 类。

自定义边通常组合 `BaseEdge` + `getBezierPath` / `getSmoothStepPath` / `getStraightPath`，标签放在 `EdgeLabelRenderer` 里，可交互标签加上 `pointerEvents: 'all'` 以及上述工具类。

## 6. TypeScript

为每种节点/边声明类型，再做成联合。节点 `data` 用 `type` 而不是 `interface`（需要可赋值给 `Record<string, unknown>`）。

```ts
import type { Node, Edge, BuiltInNode, BuiltInEdge } from '@xyflow/react';

export type TaskNode = Node<{ label: string; active: boolean }, 'task'>;
export type AppNode = BuiltInNode | TaskNode;

export type WeightedEdge = Edge<{ weight: number }, 'weighted'>;
export type AppEdge = BuiltInEdge | WeightedEdge;
```

- 组件：`NodeProps<TaskNode>`、`EdgeProps<WeightedEdge>`。
- 状态：`useNodesState<AppNode>(...)`，或 `OnNodesChange<AppNode>`。changeset 上用 `changes.applyTo`。
- 实例 hooks：`useReactFlow<AppNode, AppEdge>()`。
- `nodeTypes` / `edgeTypes` 可用 `satisfies NodeTypes` / `satisfies EdgeTypes`。
- 联合里包含 `BuiltInNode` 时，用 type guard 缩小 `data`：`function isTaskNode(n: AppNode): n is TaskNode { return n.type === 'task'; }`。
- `CSSProperties` 从 `'react'` 导入，不要从 `'@xyflow/react'` 导入。

## 7. 布局、视口与性能

适合可交互的节点编辑器、流水线画布。静态文档图用 SVG 或 Mermaid；数万节点的展示图考虑 WebGL。React Flow **不内置**自动布局。

- 树 / 简单分层用 `@dagrejs/dagre`（不要用已停更的 `dagre`，也不要再装旧的 `@types/dagre`）。更复杂的分层或约束用 `elkjs`。
- 等 `useNodesInitialized()`（或 SSR 已提供宽高）后再布局。把 `node.measured` 喂给引擎。Dagre 返回的是中心点，写回时通常要减去宽/高的一半，变成左上角 `position`。
- Handle 方向要跟流向一致：从左到右时 `sourcePosition: Right`、`targetPosition: Left`。
- 布局结束后再 `fitView`。`fitViewOptions.padding` 里，无单位数字是像素，百分比要写 `'20%'`。用户已手动平移/缩放后不要反复 `fitView`。
- 稀疏小图被放得过大时，再考虑 `maxZoom: 1`；需要铺满时不要一律加上这个上限。

性能：

- 稳定的 `nodeTypes` / `edgeTypes`；回调 `useCallback`；配置对象不要在 render 里现场创建。
- 自定义节点、边或工具条里不要调用 `useNodes()` / `useEdges()`，或订阅整份 lookup。改用 `useNodesData`、`useNodeConnections`，或拆分后的 `useNodesStore` / `useEdgesStore` / `useViewportStore` 等窄 selector（对象 selector 配 `useShallow`）。不要使用已删除的 `useStore` / `useStoreApi` / `useHandleConnections`。
- 图较大时再考虑 `onlyRenderVisibleElements`。先简化节点 DOM，再考虑 Worker 布局或折叠子树（`hidden`）。

导出或 SSR 时，同样要导入样式并给容器明确尺寸；截图前等到节点测量和视口就绪。SSR 给节点提供静态 `width`/`height` 或 `initialWidth`/`initialHeight`。拖拽、连线、测量相关的修复应在真实浏览器里回归，不要只依赖 jsdom。

## 8. 常见坑（症状 → 下一步）

| 症状 | 优先检查 |
| --- | --- |
| 空白画布，几乎无报错 | 父容器高度为 0；未导入 `@xyflow/react/style.css` |
| 节点闪烁、选中丢失、全部重挂 | `nodeTypes` / `edgeTypes` 在组件内重建 |
| 边错位或消失 | Handle 用了 `display: none`；缺 Handle；缺样式 |
| 节点内输入拖到了节点本身 | 控件缺少 `nodrag` |
| 节点拖完弹回 | 未接线 `onNodesChange`，或更新时改了原对象 |
| 能拉出连线但边不出现 | 缺少 `onConnect` / 未调用 `addEdge`；Handle `id` 与 `sourceHandle` 不一致 |
| `useReactFlow` 抛错 | 不在 Provider / `<ReactFlow>` 树内 |
| 动态 Handle 后面边不更新 | 未在 effect 里调用 `useUpdateNodeInternals` |
| 编译报找不到 `applyNodeChanges` | 这是 v12 API；v13 改用 `changes.applyTo` |
| Zustand / 多实例异常 | 安装了两份 `@xyflow/react`，或缺少 Provider |

改完后做类型检查，并在真实浏览器里验证拖拽、连线、Handle 几何和视口。编译通过不等于画布可用。不要把社区 skill 里的 `nokey` 类、默认导入或隐藏 attribution 当成官方约定。

## 9. 若项目仍是 v12

仅当 lockfile 锁定在与最新相差一个大版本的 v12 时使用下表；新代码不要按这一列写。完整说明见 [v13 迁移指南](https://reactflow.dev/learn/troubleshooting/migrate-to-v13)。

| 项 | v13 | v12 |
| --- | --- | --- |
| 样式 | `@xyflow/react/style.css` | `@xyflow/react/dist/style.css` |
| 应用变化 | `changes.applyTo(nds)` | `applyNodeChanges` / `applyEdgeChanges` |
| Store | `useNodesStore` 等拆分 hooks | `useStore(selector, shallow)`、`useStoreApi()` |
| 连接查询 | `useNodeConnections` | 不要新写已弃用的 `useHandleConnections` |
| `fitView` padding | 无单位是像素，百分比写 `'20%'` | `0.2` 表示 20% |
| 子流程数组顺序 | 不限制 | 父节点必须排在子节点之前 |
| 改父节点 | `changeParent(id, newParentId)` | 自己改 `parentId` 并换算坐标 |
| 色模式 | 默认自动跟随；强制用 `forceColorMode` | `colorMode` |
| `onConnectEnd` | `connectionState.to` 已是 flow 坐标 | 需经 `screenToFlowPosition` |
| 点击/拖动阈值 | `paneDragThreshold`；无 `nodeClickDistance` | `paneClickDistance`、`nodeClickDistance` |
