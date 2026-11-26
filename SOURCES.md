# 检索与实现来源

以下仓库已通过 GitHub 连接器检查 README、仓库文件和可用的许可证正文。实际代码依赖仅为 Three.js，其他项目用于判断玩法、研究任务结构与可复用范围，未将其任务代码或素材导入本项目。

## GitHub 项目

| 项目 | 许可与已核实内容 | 本项目采用情况 |
| --- | --- | --- |
| [mrdoob/three.js](https://github.com/mrdoob/three.js/tree/r182) | JavaScript 3D 图形库，[r182 MIT 许可证](https://github.com/mrdoob/three.js/blob/r182/LICENSE) | **实际采用 r182**，本机 `three.core.js` 的 `REVISION` 为 `182`。文件位于 `dist/vendor`，许可证保留为 `THREE-LICENSE.txt`。用于场景、球体、透视相机及点击检测。 |
| [flowersteam/cognitive-testbattery](https://github.com/flowersteam/cognitive-testbattery) | JavaScript/p5.js，含多目标追踪等认知任务，[MIT 许可证](https://github.com/flowersteam/cognitive-testbattery/blob/main/LICENSE) | **流程研究参考，未导入代码或素材**。其 MOT 源码默认 10 球、5 目标、1 秒高亮及 8 秒运动，采用固定速度条件，不是本项目的参数与自适应算法。相关源码见 [config.js](https://github.com/flowersteam/cognitive-testbattery/blob/main/js/app_moteval/config.js)。 |
| [carp-dk/cognition_package](https://github.com/carp-dk/cognition_package) | Flutter/Dart 的认知任务包，[MIT 许可证](https://github.com/carp-dk/cognition_package/blob/main/LICENSE)。README 对不同任务分别列出版权，MOT 标为 CACHET/MIT | **未采用**，供后续移动端评估。MOT 支持目标数、球数、重复次数和速度配置，结果包含错误、用时及成绩；这不代表包内所有认知任务都可直接沿用相同版权条件。 |
| [GeoIoan98/MultipleObjectTracking](https://github.com/GeoIoan98/MultipleObjectTracking) | Python/PsychoPy 研究任务，[MIT 许可证](https://github.com/GeoIoan98/MultipleObjectTracking/blob/main/LICENSE) | **未采用**，作为实验配置、反馈及 CSV 记录的参考。其答题方式为报告目标运动方向，与本项目的选球答题不同。 |
| [alxdx/NeuroTracker-Game](https://github.com/alxdx/NeuroTracker-Game) | README 说明为 Three.js 课程仿制项目；检查仓库根目录与仓库许可信息，未发现项目许可证 | **未采用其代码或素材**。用于观察相近的追踪玩法，不能把公开可见等同于已取得复制许可。 |

Three.js 的 MIT 许可要求在复制或分发相关软件时保留其版权和许可声明。本项目保留了随 r182 分发的声明。训练状态切换、碰撞规则、调速、评分、存储及计划界面由本项目独立实现。

## 官网公开训练方法

- [NeuroTracker 101](https://www.neurotrackerx.com/post/neurotracker-101) 描述高亮目标、同色运动、停下识别与反馈的流程，以及一组 20 轮的训练结构。
- [Session Modes](https://docs.neurotrackerx.com/how-to-use-neurotracker/understanding-your-training-program/session-modes) 说明 Core 为 20 轮、每轮追踪 4-8 秒，按答题表现调速。本项目保留 20 轮标准练习，另外提供自定义的 5 轮体验及 5、8、12 秒时长。
- [NeuroTracker Fundamentals](https://www.neurotrackerx.com/post/neurotracker-fundamentals) 描述全对升速、答错降速、后期调节幅度减小及中心注视点。本项目的 1.15/1.10/1.05 倍率和几何平均速度指数为独立规则。
- [Understanding Your Scores](https://docs.neurotrackerx.com/how-to-use-neurotracker/understanding-your-scores) 将官方成绩定义为约 50% 试次可全部追踪正确的速度阈值，标准基线为三组 4 目标、8 秒的 Core。该文也说明观看距离和屏幕条件的要求，因此本项目不将自定义指数当作官方成绩或跨设备标准测量。
- [Introducing NeuroTracker for Golfing Performance](https://www.neurotrackerx.com/post/introducing-neurotracker-for-golfing-performance) 介绍经典设置为 4 个目标加 4 个干扰球，运动 8 秒后识别，并区分立体 3D 所需的显示条件。

官网网页和用户截图作为功能研究材料，未复制其品牌素材、宣传成绩或专有程序。本版本实现普通屏幕透视 3D，未实现其双目立体显示或验证其完整评分算法。

## 用户提供的 90 天手册

来源为用户附件 [NeuroTracker-everyday-focus-90-Day-Playbook.pdf](<G:/WeChatData/xwechat_files/wxid_wj500xrutzhv22_b405/msg/file/2026-11/NeuroTracker-everyday-focus-90-Day-Playbook.pdf>)，原件未随项目分发。

按 PDF 页面顺序，第 3 页给出三个 30 天阶段，第 4 页建议每周练习三天、每天两组，第 7 页为每周计划表，第 8 页为 13 周进度表及第 30、60、90 天回顾。项目据此组织 90 天计划，默认每周六组，并允许调整开始日期和目标。完整训练实际耗时取决于作答速度。

手册的站立、单脚平衡等附加任务仅作为可选提示，网页始终默认坐姿。手册中的个人分数、预测图、提升比例与疗效宣传均未作为本项目的测量结果或承诺。
