# Time CharStudio（Time・角色工坊）

一个本地优先的 ComfyUI 素材工作台节点：六条素材通道（人物、服装、姿势、发型、场景、其它），支持裁剪编辑、每条通道独立随机、预设收藏、多视角素材浏览，并输出六路图像供后续工作流使用。

节点类型：`TimeCharStudio`  
显示名称：`Time・角色工坊`（英文界面 `Time CharStudio`）  
分类：`Time CharStudio`

本项目只含节点代码与前端资源，不包含任何模型或权重文件。

## 安装

- 在 ComfyUI Manager 中搜索 **Time CharStudio** 并安装；
- 或使用 **Install via Git URL**：`https://github.com/shiguanggougouo/Time-CharStudio`；
- 或手动把本目录放到 `ComfyUI/custom_nodes/Time-CharStudio`。

安装后重启 ComfyUI，前端扩展与素材库接口才会加载。

## 素材目录

默认素材根目录为：

```text
ComfyUI/models/Time_models/CharStudio/
```

当前代码默认使用 `H:\Comfyui_win_H3\ComfyUI\models\Time_models\CharStudio`。如果安装在不同机器，请在 `nodes.py` 中修改 `GHIL_ROOT`，然后重启 ComfyUI。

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

## 功能

- 六条素材通道，每条可独立开/关随机选择；
- 素材库支持本地与远程图库，远程缩略图会缓存到上述目录，切换视角无需重复下载；
- 多视角素材可逐个角度选择，双击详情显示当前选中的视角；
- 工作台选中结果会保存到节点，可收藏为预设并在「我的」中载入、改名或删除；
- 六路图像输出可直接连接下游节点。

需要合并六路输出时，请安装同作者的 **Time image** 包，使用其中的 **Time・空值安全批量图像**（节点类型 `TimeCharStudioImageBatch`）。它会跳过未连接或为空的通道；全部为空时输出空值。

## 致谢与许可

场景、灯光等第三方图库版权归原作者所有，节点中已保留来源与致谢信息。本项目代码采用 MIT 许可证，详见 `LICENSE`。
