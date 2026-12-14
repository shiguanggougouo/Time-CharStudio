# Time CharStudio（Time・角色工坊）

> **授权声明 / License**：本项目采用[专有个人使用许可](LICENSE)——**允许自由安装和使用，用本节点创作的图像可用于商业用途；但未经作者书面许可，不得修改源码 / 前端资源 / 目录数据后重新分发，不得打包进其他节点或插件，也不得以其他名称发布衍生版本。** 唯一官方渠道为 ComfyUI Manager / Registry（`time-image`、`time-charstudio`）及作者 GitHub 仓库。

一个本地优先的 ComfyUI 素材工作台节点：六条素材通道（人物、服装、姿势、发型、场景、其它），支持裁剪编辑、每条通道独立随机、预设收藏、多视角素材浏览，并输出六路图像供后续工作流使用。

节点类型：`TimeCharStudio`  
显示名称：`Time・角色工坊`（英文界面 `Time CharStudio`）  
分类：`Time CharStudio`

本节点的 GitHub 仓库为轻量源码（不含大体积模型和依赖库）。**想开箱即用、不用敲命令，请直接下载下方的「完整节点包」**；从 Manager / Git 安装的是轻量包，抠图功能需按「安装」一节末尾的说明补齐依赖。

## 预览

![Time・角色工坊工作流总览](docs/screenshots/01-workflow-overview.jpg)

工作台一次接入六路参考素材，图像输出可直接连接 Qwen 等图像节点，完成从素材搭配到出图的完整链路。

## 视频教程

B 站保姆级视频教程（UP 主：Time-AI），涵盖角色工坊的安装、素材搭配与工作流使用，并已搭建好 Qwen Image 2.1 与 MiniMax H3 Image 的配套工作流：

**观看：** https://www.bilibili.com/video/BV1UYkpzTE1Z/

## 安装

提供三种安装方式，任选其一即可。**想开箱即用、零命令，选方式一。**

> **重要提示（2026-12 起）**：Comfy Registry 目前将 `1.2.2` 标记为 `Flagged`（安全扫描误报，已提交人工复核）。这会导致 **ComfyUI Manager 的版本下拉框里暂时看不到 1.2.2**，只能看到 `1.1.0` / `1.0.0` / `nightly`。此时**不要用 Manager 装**（选 nightly 会在常见安全等级下被拦，选旧版则拿不到最新修复）——请改用**方式一（完整包）**或**方式三（手动 Git 安装）**，两者都能拿到 1.2.2 的全部功能。待复核通过、1.2.2 恢复为 Active 后，Manager 方式即可正常使用。

### 方式一：完整节点包（推荐，开箱即用）

下载完整节点包（已内置抠图所需的依赖库和全部模型）：

**下载：** https://pan.quark.cn/s/ff06a5dc10b0

下载后解压，把整个 `Time-CharStudio` 文件夹放进 `ComfyUI/custom_nodes/`，重启 ComfyUI 即可。**不用敲任何命令、不用手动下载模型**——依赖库放在节点内的 `_vendor/`，两个抠图模型放在节点内的 `models/background_removal/`，节点启动时自动使用。

> **关于系统与 Python 版本**：完整节点包适用于 **Windows + Python 3.10–3.13**（随包库为纯 Python 代码 + ctypes DLL，不绑定具体 Python 版本），并带自动回退：万一随包库在你的环境加载失败，会自动改用你自己装过的同名库。Linux / macOS 请用下面的轻量包方式安装。

### 方式二：ComfyUI Manager 安装（轻量包）

> ⚠️ **当前受限**：由于 `1.2.2` 被 Registry 标记为 `Flagged`（安全扫描误报，复核中），Manager 的版本下拉框**暂时看不到 1.2.2**。若你打开后下拉框里只有 `1.1.0` / `1.0.0` / `nightly`，请**跳过此方式**，改用方式一或方式三，以免装到旧版或被安全提示拦截。待 1.2.2 恢复 Active 后本方式自动恢复。

在版本框里能看到 `1.2.2` 时：打开 ComfyUI Manager → **Custom Nodes Manager**，搜索 **Time CharStudio**，点击安装并选择 **`1.2.2`**，**不要选 `nightly`**（nightly 走 GitHub 安装，会在常见安全等级下被拦）。

该方式走 Comfy Registry 官方渠道，属于低风险节点。等效的命令行方式（直接取最新正式版，**不受版本框过滤影响**）：

```bash
comfy node install time-charstudio
```

> 此方式装到的是**轻量包**（仓库不含大体积文件），抠图功能需按下方「抠图依赖（仅轻量包需要）」补齐。不使用抠图则无需补齐，其余功能正常。

### 方式三：Git 安装 / 手动安装（轻量包，推荐用于当前 Manager 受限期）

**这是管理器装不到最新版时的可靠替代**：直接从 GitHub 取 `main` 分支（当前即 1.2.2 全部修复），完全绕过 Manager 的版本框和安全等级限制。

**方法 A：手动克隆**（需本机装了 git）

```bash
cd ComfyUI/custom_nodes
git clone https://github.com/shiguanggougouo/Time-CharStudio.git
```

**方法 B：下载仓库压缩包**（无需 git，最省事）

打开 `https://github.com/shiguanggougouo/Time-CharStudio`，点绿色 **Code** 按钮 → **Download ZIP**；解压后把文件夹重命名为 `Time-CharStudio`，放进 `ComfyUI/custom_nodes/`。

也可直接下载固定版本（v1.2.2）：
`https://github.com/shiguanggougouo/Time-CharStudio/archive/refs/tags/v1.2.2.zip`

> **关于 Manager 的 "Install via Git URL" 按钮**：该功能属于高安全等级操作，在默认的 `normal` 安全等级下会被拦（弹出 "only custom nodes from the default channel can be installed" 之类的提示）。若要通过 Manager 的该按钮安装，需要把 comfyui 目录 `user/__manager/config.ini` 里的 `security_level` 改为 `weak` 并重启——**一般用户不建议这么做，用上面的手动克隆 / 下载 ZIP 即可**。

Git 方式为轻量包，抠图依赖见下方；拉取的是 `main` 分支最新代码。

**无论哪种方式，安装后都要重启 ComfyUI**，前端扩展与素材库接口才会加载。

### 抠图依赖（轻量包会自动处理）

> 方式一的完整节点包已内置全部依赖与模型，**开箱即用**。方式二 / 三（Manager / Git 轻量包）使用「扣除背景」时，节点会**自动安装依赖、自动下载模型**，一般无需手动操作。

工作台的「扣除背景」提供两种抠像方式：

| 抠像方式 | 依赖库 | 模型文件 | 大小 | 放置位置 |
|---|---|---|---|---|
| 一键人像抠像（portrait） | `mediapipe` | `selfie_segmenter.tflite` | 约 244 KB | 节点内 `Time-CharStudio/models/background_removal/` |
| 智能抠像（smart） | `transparent-background` | `ckpt_base.pth` | 约 351 MB | 节点内 `Time-CharStudio/models/background_removal/` |

**自动处理怎么工作**（轻量包）：

- **依赖库**：ComfyUI 启动时会在后台检查；第一次用到抠图时，若缺库会用 **ComfyUI 自己的 Python 解释器**自动安装。安装时锁定 torch / torchvision / numpy 的版本，**不会更换你的 CUDA 环境，也不影响其它节点**。
- **模型**：缺模型时会自动从官方源后台下载到节点内 `models/background_removal/`，下载进度会显示在预览提示里。下载完成后再点一次预览即可。
- 自动下载/安装失败（例如网络不通）时，预览会给出下面的手动兜底说明，不会不明原因地失败。

**手动兜底**（仅当自动处理失败时）：

1. 安装依赖库（用 ComfyUI 的 Python，例如便携版 `python_embeded\python.exe -m pip install mediapipe`）：

```text
pip install mediapipe
pip install transparent-background
```

2. 下载对应模型，**放进节点内的 `models/background_removal/` 目录**：

- 一键人像抠像（244 KB）：`https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/1/selfie_segmenter.tflite`
- 智能抠像（约 351 MB）：`https://github.com/plemeri/transparent-background/releases`（下载 `ckpt_base.pth`；GitHub 仓库 `https://github.com/shiguanggougouo/Time-CharStudio` 的 `models/background_removal/` 目录也有镜像可直接下载）。国内网络建议使用加速或代理。

3. 重启 ComfyUI 即可。

> 说明：节点优先读取节点内 `models/background_removal/` 的模型；老版本若曾把 `ckpt_base.pth` 放在用户目录（`~/.transparent-background/`）也仍然兼容，不必迁移。一键人像抠像的 244KB 小模型已随轻量包附带，通常无需下载。

## 素材与工作流目录

角色工坊的图像素材与配套工作流已打包上传至夸克网盘：

**下载：** https://pan.quark.cn/s/13d1f0b3d619

下载后解压，把 `Time_models` 文件夹放到 **ComfyUI 的 `models` 目录**下，最终路径为：

```text
ComfyUI/models/Time_models/CharStudio/
```

`CharStudio/` 下每个文件夹的用途如下，全部保留即可，无需单独配置：

| 文件夹 | 用途 |
|---|---|
| `_metadata/` | 素材索引与元数据：中文名称、分类、姿势角度 / 发色、多视角描述、来源授权与英文词条。分类筛选、汉服角度、多视角切换和英文界面都依赖它，**不要删除**。 |
| `portrait/` | 人像素材（正脸参考、造型图库），对应工作台「人像」通道。 |
| `costume/` | 服装素材（现实 / 卡通 / 二次元 / 汉服等，汉服按正面 / 斜侧 / 侧面 / 背面分视角），对应「服装」通道。 |
| `pose/` | 姿势素材（正面 / 俯视 / 仰视 / 侧面 / 斜侧多角度），`depth/` 子目录为配套深度图，对应「姿势」通道。 |
| `hair/` | 发型素材（长发 / 短发 / 二次元等），对应「发型」通道；远程 CharDB 发型图库也经此通道索引。 |
| `Scene/` | 场景素材（自然、历史、室内、城市户外等），对应「场景」通道；远程 Shisei 场景图库也经此通道索引。 |
| `other/` | 其它参考素材，含 `Lighting/`（时段自然光 / 空间自然光 / 人工光源）和 `Props/`（道具），对应「其它」通道。 |
| `thumbs/` | 缩略图本地缓存，按通道镜像原目录结构（如 `thumbs/costume/Cartoon/`、`thumbs/Scene/`）。首次浏览时自动生成，让素材库秒开；删除后会自动重建，不影响原图。 |

其中 `hair/`、`Scene/` 的本地文件夹同时用于存放你自己的素材；内置发型与场景主要由 `_metadata` 索引的远程图库提供，联网时自动加载。

网盘包里同时附带了配套工作流（`.json`）：把它们放到 **ComfyUI 的 `user/default/workflows` 目录**，重启或刷新页面后即可在工作流列表中打开。

素材根目录默认跟随 ComfyUI 自己的 `models` 目录（Windows / Linux / macOS 都适用），不用改代码。如果放在别的位置，打开工作台，点「重置筛选」右侧的齿轮按钮即可设置，不要手改 `nodes.py`。`_metadata` 的来源与授权说明见该目录内的 `资料来源与授权说明.txt`。

缩略图缓存结构：

```text
CharStudio/thumbs/Scene/
CharStudio/thumbs/other/Lighting/
CharStudio/thumbs/hair/
CharStudio/thumbs/costume/Cartoon/
CharStudio/thumbs/costume/anime/
CharStudio/thumbs/pose/animepose/
```

用户自定义素材放在 `CharStudio/自定义/<类别>/`，工作台内上传的图片也保存在这里。放好后重启 ComfyUI，素材库中即可看到人像、服装、姿势、发型、场景、光线六类参考图。

## 功能展示

### 素材库：六类参考一站备齐

素材库内置人像、服装、姿势、发型、场景、光线六类参考图，支持分类筛选、关键词搜索、多视角切换，以及每类独立随机。

<p align="center">
  <img src="docs/screenshots/02-library-person.jpg" width="48%" alt="人像素材库">
  <img src="docs/screenshots/03-library-costume.jpg" width="48%" alt="服装素材库">
</p>
<p align="center"><b>人像</b>：正脸参考、造型图库　·　<b>服装</b>：现实 / 卡通 / 二次元 / 汉服</p>

<p align="center">
  <img src="docs/screenshots/04-library-pose.jpg" width="48%" alt="姿势素材库">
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
