# 安装与使用

节点目录：`ComfyUI/custom_nodes/Time-CharStudio`。重启 ComfyUI 后，在 `Time CharStudio` 分类中添加「Time・角色工坊」（节点类型 `TimeCharStudio`）。

需要合并多路素材时，请安装 **Time image** 节点包，使用其中的「Time・空值安全批量图像」（节点类型 `TimeCharStudioImageBatch`）。它会跳过未选择素材产生的空输入，合并其余图像；所有输入都为空时输出空值。更换节点后无需修改 Time・角色工坊 的六个输出连接。

节点显示六类已选素材预览、对应分辨率和每类独立的随机开关。开启某一类随机后，每次执行都会从同类图库随机选择一张；六个图像输出可分别接入工作流。

工作台选择、裁剪和随机状态会自动写入节点。点击「♡ 收藏组合」保存组合；顶部「我的」可载入、改名和删除预设。素材库选中会同步替换工作台同类素材。远程素材缩略图会缓存到 `thumbs/` 下的对应目录，切角度优先读本地缓存。

素材根目录默认跟随 ComfyUI 的 `models` 目录，即 `ComfyUI/models/Time_models/CharStudio`；Windows / Linux / macOS 通用。网盘素材包里的 `_metadata/` 提供分类索引，不需要额外安装 `ai-pose-gallery-zh`。在其中按类别放置的自定义素材可直接浏览；从工作台上传的图像保存在 `CharStudio/自定义/<类别>`。换机器或改存放位置时，用工作台里「重置筛选」右侧的齿轮按钮设置，不用改代码。
