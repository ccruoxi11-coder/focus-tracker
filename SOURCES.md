 检索与实现来源

训练和首页展品采用 Three.js，首页滚动联动采用 Motion。下表记录图形库、训练流程和测量方法的研究来源；解剖展品的作者、版本与许可见本文「首页展品与媒体」。

## GitHub 项目

| 项目 | 许可与已核实内容 | 本项目采用情况 |
| --- | --- | --- |
| [mrdoob/three.js](https://github.com/mrdoob/three.js/tree/r182) | JavaScript 3D 图形库，[r182 MIT 许可证](https://github.com/mrdoob/three.js/blob/r182/LICENSE) | **实际采用 r182**，本机 `three.core.js` 的 `REVISION` 为 `182`。文件位于 `dist/vendor`，许可证保留为 `THREE-LICENSE.txt`。用于场景、球体、透视相机及点击检测。 |
| [flowersteam/cognitive-testbattery](https://github.com/flowersteam/cognitive-testbattery) | JavaScript/p5.js，含多目标追踪等认知任务，[MIT 许可证](https://github.com/flowersteam/cognitive-testbattery/blob/main/LICENSE) | **流程研究参考，未导入代码或素材**。其 MOT 源码默认 10 球、5 目标、1 秒高亮及 8 秒运动，采用固定速度条件，不是本项目的参数与自适应算法。相关源码见 [config.js](https://github.com/flowersteam/cognitive-testbattery/blob/main/js/app_moteval/config.js)。 |
| [carp-dk/cognition_package](https://github.com/carp-dk/cognition_package) | Flutter/Dart 的认知任务包，[MIT 许可证](https://github.com/carp-dk/cognition_package/blob/main/LICENSE)。README 对不同任务分别列出版权，MOT 标为 CACHET/MIT | **未采用**，供后续移动端评估。MOT 支持目标数、球数、重复次数和速度配置，结果包含错误、用时及成绩；这不代表包内所有认知任务都可直接沿用相同版权条件。 |
| [GeoIoan98/MultipleObjectTracking](https://github.com/GeoIoan98/MultipleObjectTracking) | Python/PsychoPy 研究任务，[MIT 许可证](https://github.com/GeoIoan98/MultipleObjectTracking/blob/main/LICENSE) | **未采用**，作为实验配置、反馈及 CSV 记录的参考。其答题方式为报告目标运动方向，与本项目的选球答题不同。 |
| [alxdx/NeuroTracker-Game](https://github.com/alxdx/NeuroTracker-Game) | README 说明为 Three.js 课程仿制项目；检查仓库根目录与仓库许可信息，未发现项目许可证 | **未采用其代码或素材**。用于观察相近的追踪玩法，不能把公开可见等同于已取得复制许可。 |

Three.js 的 MIT 许可要求在复制或分发相关软件时保留其版权和许可声明。本项目保留了随 r182 分发的声明。训练状态切换、碰撞规则、调速、评分、存储及计划界面由本项目独立实现。

## 本次实际使用的逆向工具

| 项目 | 已核实内容与实际使用 | 边界 |
| --- | --- | --- |
| [j4k0xb/webcrack](https://github.com/j4k0xb/webcrack)，[MIT](https://github.com/j4k0xb/webcrack/blob/master/LICENSE) | 安装并使用 2.16.0，采用 `--no-deobfuscate` 对公开 JavaScript 展开／解包。注册入口的 Webpack 包拆出 59 个模块 | 该包包含 Vue 注册、账户与路由流程，不能把模块数量解释为恢复训练算法。解包有缺失模块引用，也不是原始可构建项目 |
| [firecrawl/open-lovable](https://github.com/firecrawl/open-lovable)，[MIT](https://github.com/firecrawl/open-lovable/blob/main/LICENSE) | 已下载、安装并启动本机服务，上游提交为 `806b8072f28afea11fa2b028cac1449eff74c511`；已检查缺配置响应 | 缺少 Firecrawl、模型和 E2B／Vercel 配置，尚未完整生成界面。当前训练产品仍为独立实现，运行不需要这些服务 |
| [microsoft/playwright](https://github.com/microsoft/playwright) | 检查首页、测评介绍页与注册入口的桌面／手机状态、公开资源与跳转；也用于本地网页验证 | 公开入口检查没有创建账号或提交注册。训练产品用户不需要安装 Playwright |

webcrack 的 [README](https://github.com/j4k0xb/webcrack/blob/163192db78d1953991a9b3e4b3bc4f845ecb4169/README.md)和[CLI](https://github.com/j4k0xb/webcrack/blob/163192db78d1953991a9b3e4b3bc4f845ecb4169/apps/docs/src/guide/cli.md)说明其 JavaScript 逆向用途。默认反混淆会对抽取的解码代码求值；本次关闭该路径，未使用会覆盖已有输出目录的 `-f`。公开脚本留在本机分析目录，没有作为产品源码复用。

实际公开入口链包括官网、独立测评介绍页、注册应用和后续训练站点。已展开的注册模块只能确认 Vue 账户流程及其服务端依赖，未取得登录后训练引擎、服务器评分、官方阈值、人群常模或预测算法。详见 [逆向分析与优化方案](docs/REVERSE_ENGINEERING_AND_OPTIMIZATION.md)。

## v2 测量方法的依据与独立实现

| 来源 | 采用内容 | 本产品实际实现及限制 |
| --- | --- | --- |
| [PsychoPy StairHandler／QUEST 官方文档](https://psychopy.org/api/data.html#psychopy.data.StairHandler) | 对数阶梯、反转、边界与停止条件的公开方法 | 自行实现一上一下的对数速度阶梯；未引入 PsychoPy／QUEST 库。30–60 个有效轮、8 次反转、最后 6 次反转几何均值和最多 3 次触边是本项目候选规则，仍需验证 |
| [jsPsych virtual-chinrest 官方文档](https://www.jspsych.org/v8/plugins/virtual-chinrest/)与[原始校准研究](https://www.nature.com/articles/s41598-019-57204-1) | 已知实物尺寸校准和观看条件控制思路 | 自行实现卡片短边 53.98 毫米／尺量匹配，并手动填写视距。没有直接使用插件、盲点距离估计或连续头位监测；校准值不自动使全部刺激成为固定视觉角 |
| [jsPsych 计时说明](https://www.jspsych.org/v8/overview/timing-accuracy/)与[环境预检](https://www.jspsych.org/v8/plugins/browser-check/) | 浏览器显示时间限制、设备与刷新检查 | 自行使用 rAF 回调驱动会话、保留帧间隔并进行启动预检。本项目采样与质量界限不是该文档规定的通用标准，也不是屏幕物理发光时间测量 |
| [jsPsych 交互日志](https://www.jspsych.org/v8/overview/record-browser-interactions/) | 焦点和全屏变化应留痕 | 自行记录中断、阶段和响应。当前未答轮无效重开、同难度新种子且不推进阶梯，为本项目质量控制规则 |
| [BIDS 行为实验规范](https://bids-specification.readthedocs.io/en/stable/modality-specific-files/behavioral-experiments.html)与[事件规范](https://bids-specification.readthedocs.io/en/stable/modality-agnostic-files/events.html) | 事件 onset／duration、行为表与 JSON 字段说明 | 导出逐轮／事件 TSV 和字段字典，缺少时序时明确为 `n/a`；当前不宣称完整 BIDS 数据集合规 |
| [NIH Toolbox Cognition](https://nihtoolbox.org/domain/cognition/) | 注意／抑制、工作记忆、加工速度等构念需区分 | 作为后续独立测量设计参考，没有移植其工具、授权量表、常模或 NIH 标准分，不构成 NIH 背书 |
| [Harris 等 2020 年原始随机对照试验](https://www.frontiersin.org/journals/psychology/articles/10.3389/fpsyg.2020.00196/full) | 84 人研究未发现另一 MOT 任务的近迁移及情境路线监测的远迁移证据，工作记忆方面可能改善 | 当前产品只报告本协议下的表现。尚未完成本产品的真人信效度或干预效果研究，不能从训练分数上升直接推断日常能力改善 |

本次没有查到可直接赋予该网页的统一“MOT 神经科学认证”。实验方法、数据格式和临床效果证据应分别说明。程序测试与模拟观察者验证记录见 [VALIDATION.md](docs/VALIDATION.md)。


## 评分依据的公开文献

本产品未采用 NeuroTracker / NeuroTrackerX 未公开的商业评分或常模算法。页面与指南中的「评分依据」只引用已发表方法，作为独立规定协议的正当出处：

1. Levitt, H. (1971). Transformed up-down methods in psychoacoustics. The Journal of the Acoustical Society of America, 49(2B), 467–477. https://doi.org/10.1121/1.1912375 — 一对一对（1-up/1-down）自适应阶梯思路。
2. Faubert, J. (2013). Professional athletes have extraordinary skills for rapidly learning complex and neutral dynamic visual scenes. Scientific Reports, 3, 1154. https://doi.org/10.1038/srep01154 — 已发表的三维多目标追踪速度阈值研究。
3. Plourde, M., Corbeil, M.-E., & Faubert, J. (2017). Effect of age and stereopsis on a multiple-object tracking task. PLoS ONE, 12(12), e0188373. https://doi.org/10.1371/journal.pone.0188373 — 同样任务结构（先标记、再运动、最后识别）的已发表研究。

具体轮数、步长、起始速度、停止规则和估计公式由本产品独立规定。上述文献不是本产品的用户结果，也不能把 Focus Lab 的速度换成那些研究或商业程序的分数。
## 官网公开训练方法

- [NeuroTracker 101](https://www.neurotrackerx.com/post/neurotracker-101) 描述高亮目标、同色运动、停下识别与反馈的流程，以及一组 20 轮的训练结构。
- [Session Modes](https://docs.neurotrackerx.com/how-to-use-neurotracker/understanding-your-training-program/session-modes) 说明 Core 为 20 轮、每轮追踪 4-8 秒，按答题表现调速。本项目保留 20 轮标准练习，另外提供自定义的 5 轮体验及 5、8、12 秒时长。
- [NeuroTracker Fundamentals](https://www.neurotrackerx.com/post/neurotracker-fundamentals) 描述全对升速、答错降速、后期调节幅度减小及中心注视点。本项目的 1.15/1.10/1.05 倍率和几何平均速度指数为独立规则。
- [Understanding Your Scores](https://docs.neurotrackerx.com/how-to-use-neurotracker/understanding-your-scores) 将官方成绩定义为约 50% 试次可全部追踪正确的速度阈值，标准基线为三组 4 目标、8 秒的 Core。该文也说明观看距离和屏幕条件的要求，因此本项目不将自定义指数当作官方成绩或跨设备标准测量。
- [Introducing NeuroTracker for Golfing Performance](https://www.neurotrackerx.com/post/introducing-neurotracker-for-golfing-performance) 介绍经典设置为 4 个目标加 4 个干扰球，运动 8 秒后识别，并区分立体 3D 所需的显示条件。

官网网页、公开脚本和用户截图作为功能研究材料，未将其品牌素材、宣传成绩或专有程序加入产品分发目录。本版本实现普通屏幕透视 3D，未实现其双目立体显示或验证其完整评分算法。v2 的候选测评不是对商业品牌官方阈值算法的还原。

## 首页展品与媒体

网页中的[展品来源与署名](dist/sources.html)可随首页语言显示。原始文件、版本、许可和各项转换分别记录于[脑模型清单](dist/media/cortex-source.json)与[神经元清单](dist/media/neuron-source.json)。

| 展品 | 引用与许可 | 展示加工 |
| --- | --- | --- |
| 成人脑皮层 | Kristen Browne、Heidi Schlehlein（2023），HuBMAP，女性脑参考模型 v1.3，[原始发布](https://doi.org/10.48539/HBM425.NDKM.969)、[NIH 3D 3DPX-020959 v1.01](https://3d.nih.gov/entries/20959?version=1.01)。模型使用 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。解剖来源见 [Ding 等，2016](https://doi.org/10.1002/cne.24080) | 选取双侧皮层与部分小脑、脑干，逐分区减面，统一居中缩放，再计算法线与几何遮蔽。导出单网格 GLB，36,812 个三角面，无纹理。线框与采样点用于说明几何表面。 |
| 海马 CA1 锥体神经元 | Amaral 馆藏，雌性 Sprague-Dawley 大鼠，c91662，[NeuroMorpho.Org NMO_00227](https://neuromorpho.org/neuron_info.jsp?neuron_name=c91662)。[原论文 Ishizuka、Cowan、Amaral，1995](https://doi.org/10.1002/cne.903620103)。平台 RRID:SCR_002145，[Tecuatl 等，2024](https://doi.org/10.1096/fba.2024-00048)。按[平台使用条款](https://neuromorpho.org/useterm.jsp)署名，采用 CC BY 4.0 | 标准化 SWC 来自 6.1 版修订记录。保留 1,510 个采样点的坐标、半径、类型及连接关系，转换为 JSON。线宽与分支显现是展陈效果；原始重建包含胞体、树突和部分轴突。 |
| 八球视觉追踪 | Focus Lab 原创场景 | 粒子汇成八球后演示识别、追踪与回忆。演示独立于训练会话及计分。 |

[Allen Human Reference Atlas–3D 2020 v1.0.0 的官方说明](https://download.alleninstitute.org/informatics-archive/allen_human_reference_atlas_3d_2020/version_1/README.pdf)用于解释脑分区来源。展品分发 HuBMAP v1.3 模型的派生网格，未分发另行授权的 MRI 底图。

网页运行时使用 [Three.js r182](https://github.com/mrdoob/three.js/tree/r182) 绘制展品和 [Motion](https://github.com/motiondivision/motion) 联动滚动，随附 MIT 许可。离线简化使用 NumPy 和 fast-simplification。神经元由准备脚本读取官方 API 与 SWC 转换。BrainGlobe 的 [morphapi](https://github.com/brainglobe/morphapi) 和 [brainrender](https://github.com/brainglobe/brainrender) 实际用于离线读取细胞和渲染[单细胞正视对照图](dist/media/neuron-reference.webp)，版本分别为 0.3.4 和 2.2.4。当前海报和影片由 `scripts/render-home-media.mjs` 直接从首页场景生成，[媒体清单](dist/media/manifest.json)列出导出文件和视频参数。

## 用户提供的 90 天手册

来源为用户附件 [NeuroTracker-everyday-focus-90-Day-Playbook.pdf](<G:/WeChatData/xwechat_files/wxid_wj500xrutzhv22_b405/msg/file/2026-11/NeuroTracker-everyday-focus-90-Day-Playbook.pdf>)，原件未随项目分发。

按 PDF 页面顺序，第 3 页给出三个 30 天阶段，第 4 页建议每周练习三天、每天两组，第 7 页为每周计划表，第 8 页为 13 周进度表及第 30、60、90 天回顾。项目据此组织 90 天计划，默认每周六组，并允许调整开始日期和目标。完整训练实际耗时取决于作答速度。

手册的站立、单脚平衡等附加任务仅作为可选提示，网页始终默认坐姿。手册中的个人分数、预测图、提升比例与疗效宣传均未作为本项目的测量结果或承诺。
