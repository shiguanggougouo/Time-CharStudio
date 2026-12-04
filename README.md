# Time CharStudio（Time・角色工坊）

> **授权声明 / License**：本项目采用[专有个人使用许可](LICENSE)——**允许自由安装和使用，用本节点创作的图像可用于商业用途；但未经作者书面许可，不得修改源码 / 前端资源 / 目录数据后重新分发，不得打包进其他节点或插件，也不得以其他名称发布衍生版本。** 唯一官方渠道为 ComfyUI Manager / Registry（`time-image`、`time-charstudio`）及作者 GitHub 仓库。

一个本地优先的 ComfyUI 素材工作台节点：六条素材通道（人物、服装、姿势、发型、场景、其它），支持裁剪编辑、每条通道独立随机、预设收藏、多视角素材浏览，并输出六路图像供后续工作流使用。

节点类型：`TimeCharStudio`  
显示名称：`Time・角色工坊`（英文界面 `Time CharStudio`）  
分类：`Time CharStudio`

本项目只含节点代码与前端资源，不包含任何模型或权重文件。

## 预览

![Time・角色工坊工作流总览](docs/screenshots/01-workflow-overview.jpg)

工作台一次接入六路参考素材，图像输出可直接连接 Qwen 等图像节点，完成从素材搭配到出图的完整链路。

## 安装

**推荐（最省事、无安全提示）：** 在 ComfyUI Manager 中搜索 **Time CharStudio**，点安装并选择正式版本（如 `1.1.0`），不要选 `nightly`。这种方式走 Registry 渠道，属于低风险，任何安全等级下都能直接安装，不会弹出安全提示。

也可以用命令行安装（同样无安全提示）：

```
comfy node install time-charstudio
```

不推荐用 **Install via Git URL** 安装 `https://github.com/shiguanggougouo/Time-CharStudio`——这种方式在某些安全等级下会弹出安全提示，需要在 Manager 配置里额外开启 `allow_git_url_install`。手动把本目录放到 `ComfyUI/custom_nodes/Time-CharStudio` 也可以。

安装后重启 ComfyUI，前端扩展与素材库接口才会加载。

## 素材与工作流目录

角色工坊的图像素材与配套工作流已打包上传至夸克网盘：

**下载：** https://pan.quark.cn/s/13d1f0b3d619

下载后解压，把 `Time_models` 文件夹放到 **ComfyUI 的 `models` 目录**下，最终路径为：

```text
ComfyUI/models/Time_models/CharStudio/
├── portrait/ costume/ pose/ hair/ Scene/ other/ thumbs/
└── _metadata/                  ← 目录索引、中文名称、姿势角度与英文词条
```

`_metadata` 随素材包一起提供，分类筛选、汉服角度、多视角描述和英文界面都靠它。
**不需要另外安装 `ai-pose-gallery-zh` 或任何第三方节点**，从网盘下载的素材包已经是完整的一套。

网盘包里同时附带了配套工作流（`.json`）：把它们放到 **ComfyUI 的 `user/default/workflows` 目录**，重启或刷新页面后即可在工作流列表中打开。

放好后重启 ComfyUI，素材库中即可看到人像、服装、姿势、发型、场景、光线六类参考图。

素材根目录默认跟随 ComfyUI 自己的 `models` 目录（Windows / Linux / macOS 都适用），不用改代码。
如果放在别的位置，打开工作台，点「重置筛选」右侧的齿轮按钮即可设置，不要手改 `nodes.py`。
`_metadata` 的来源与授权说明见该目录内的 `资料来源与授权说明.txt`。

缩略图缓存结构：

```text
CharStudio/thumbs/Scene/
CharStudio/thumbs/other/Lighting/
CharStudio/thumbs/hair/
CharStudio/thumbs/costume/Cartoon/
CharStudio/thumbs/costume/anime/
CharStudio/thumbs/pose/animepose/
```

用户自定义素材放在 `CharStudio/自定义/<类别>/`，工作台内上传的图片也保存在这里。

## 功能展示

### 素材库：六类参考一站备齐

素材库内置人像、服装、姿势、发型、场景、光线六类参考图，支持分类筛选、关键词搜索、多视角切换，以及每类独立随机。

<p align="center">
  <img src="docs/screenshots/02-library-person.jpg" width="48%" alt="人像素材库">
  <img src="docs/screenshots/03-library-costume.jpg" width="48%" alt="服装素材库">
</p>
<p align="center"><b>人像</b>：正脸参考、造型图库　·　<b>服装</b>：现实 / 卡通 / 二次元 / 汉服</p>

<p align="center">
  <img src="docs/screenshots/04-library-pose.png" width="48%" alt="姿势素材库">
  <img src="docs/screenshots/05-library-hair.jpg" width="48%" alt="发型素材库">
</p>
<p align="center"><b>姿势</b>：正面 / 俯视 / 仰视 / 侧面 / 斜侧　·　<b>发型</b>：长发 / 短发 / 二次元等</p>

<p align="center">
  <img src="docs/screenshots/06-library-scene.jpg" width="48%" alt="场景素材库">
  <img src="docs/screenshots/07-library-lighting.jpg" width="48%" alt="光线素材库">
</p>
<p align="center"><b>场景</b>：自然、历史、室内、城市户外等　·　<b>光线</b>：时段自然光 / 空间自然光 / 人工光源</p>

### 创作台：六轨参考面板

选中的素材进入创作台，六条通道各自独立：可裁剪、翻转、替换、单独开关随机。双击任意素材可打开详情，查看当前选中的视角。

![创作台六轨参考面板](docs/screenshots/08-workbench.jpg)

### 我的：预设收藏

把当前搭配收藏为预设，随时载入、改名或删除，下次直接复用整套参考。

![预设管理](docs/screenshots/09-presets.png)

### 更多特性

- 远程素材缩略图本地缓存，切换视角不重复下载，素材库秒开；
- 每条通道独立随机，可单独开关；
- 多视角素材可逐角度选择，双击详情显示当前视角；
- 选中结果保存到节点，重启后仍可恢复；
- 中英双语、明暗主题，素材来源与致谢可查；
- 六路图像输出可直接连接下游节点。

需要合并六路输出时，请安装同作者的 **Time image** 包，使用其中的 **Time・空值安全批量图像**（节点类型 `TimeCharStudioImageBatch`）。它会跳过未连接或为空的通道；全部为空时输出空值。

## 致谢与许可

场景、灯光等第三方图库版权归原作者所有，节点中已保留来源与致谢信息。本项目代码采用专有个人使用许可，详见 `LICENSE`：允许自由安装使用、创作图像可商用，但未经书面许可不得修改后重新分发或以其他名称发布。
