/*
 * Copyright (c) 2026 shiguanggougouo
 * Licensed under the Time image / Time CharStudio Personal Use License (see LICENSE).
 * Use is permitted; modifying or redistributing as another node/package
 * without prior written permission is prohibited.
 * https://github.com/shiguanggougouo/Time-CharStudio
 */

import { app } from "/scripts/app.js";

const CATS = [
  ["person", "人像"], ["clothing", "服装"], ["pose", "姿势"],
  ["hairstyle", "发型"], ["scene", "场景"], ["other", "其它素材"],
];
let galleryCache = null;
const escapeHTML = value => String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
// A full-frame rect ([0,0,1,1]) is "no crop" — it is the default selection the
// crop editor starts with, not a real user crop. Treating it as an active crop
// made every freshly added item (e.g. person) show a crop box on every open.
function isEffectiveCrop(item) {
  if (!item || item.cropEnabled === false) return false;
  const r = item.rect;
  if (!Array.isArray(r) || r.length !== 4) return false;
  const [x, y, w, h] = r.map(Number);
  if (![x, y, w, h].every(Number.isFinite)) return false;
  if (x <= 0.001 && y <= 0.001 && w >= 0.999 && h >= 0.999) return false;
  return true;
}
function itemPreviewUrl(item, lane) {
  if (lane === "pose" && item?.depth) {
    const selectedView = item.views?.find(view => view.path === item.path);
    if (selectedView?.depthUrl) return selectedView.depthUrl;
    const stem = String(item.path || "").split(/[\\/]/).pop().replace(/\.[^.]+$/, "");
    return `/posewear/asset?path=${encodeURIComponent(`pose/depth/${stem}.webp`)}`;
  }
  if (!isEffectiveCrop(item)) return item?.imageUrl || item?.url || "";
  // Prefer the small thumbnail for on-screen cards; imageUrl is the full-size
  // source used by the node/editor, not by the gallery previews.
  return item?.previewUrl || item?.url || item?.imageUrl || "";
}
const effectPreviewUrls = new WeakMap();
const effectPreviewSeqMap = new WeakMap();
const imageDimensionCache = new Map();
function showSourceDimensions(card, lane, item) {
  const label = card.querySelector(".tc-preview-dimensions");
  if (!label || !item?.path) return;
  const key = JSON.stringify([lane, item.path, item.depth, item.cropEnabled, item.rect]);
  card.dataset.dimensionKey = key;
  label.textContent = "读取原图尺寸…";
  let request = imageDimensionCache.get(key);
  if (!request) {
    request = fetch("/posewear/image-dimensions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ lane, item }) })
      .then(response => { if (!response.ok) throw new Error(`HTTP ${response.status}`); return response.json(); })
      .catch(error => { imageDimensionCache.delete(key); throw error; });
    imageDimensionCache.set(key, request);
  }
  request.then(size => {
    if (!card.isConnected || card.dataset.dimensionKey !== key) return;
    label.textContent = size.width && size.height ? `${size.width} × ${size.height}` : "尺寸不可用";
  }).catch(() => {
    if (card.isConnected && card.dataset.dimensionKey === key) label.textContent = "尺寸读取失败";
  });
}
function showEffectPreview(image, item, lane) {
  const signature = JSON.stringify({ lane, path: item.path, rect: item.rect, cropEnabled: item.cropEnabled, mirror: item.mirror, depth: item.depth, effects: item.effects });
  if (image.dataset.effectPreviewSignature === signature) return;
  image.dataset.effectPreviewSignature = signature;
  const sequence = (effectPreviewSeqMap.get(image) || 0) + 1;
  effectPreviewSeqMap.set(image, sequence);
  image.classList.add("pw-effect-loading");
  fetch("/posewear/effect-preview", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ lane, item }) })
    .then(response => { if (!response.ok) throw new Error(`HTTP ${response.status}`); return response.blob(); })
    .then(blob => {
      const url = URL.createObjectURL(blob);
      if (!image.isConnected || effectPreviewSeqMap.get(image) !== sequence) { URL.revokeObjectURL(url); return; }
      const prior = effectPreviewUrls.get(image);
      image.onload = () => { image.classList.remove("pw-effect-loading"); if (prior) URL.revokeObjectURL(prior); image.onload = null; };
      image.onerror = () => { image.classList.remove("pw-effect-loading"); URL.revokeObjectURL(url); image.onerror = null; };
      effectPreviewUrls.set(image, url);
      image.src = url;
    })
    .catch(() => { if (image.isConnected && effectPreviewSeqMap.get(image) === sequence) image.classList.remove("pw-effect-loading"); });
}
const ZH_EN = {
  "Time・角色工坊": "Time CharStudio", "▦ 素材库": "▦ Library", "✧ 创作台": "✧ Studio", "♧ 我的⌄": "♧ My⌄",
  "版权致谢": "Credits",
  "素材识别路径": "Asset library path", "素材目录需包含 portrait / costume / pose / hair / Scene / other / thumbs / _metadata 子文件夹，结构与下载的素材包一致。": "The asset folder must contain portrait / costume / pose / hair / Scene / other / thumbs / _metadata subfolders, matching the downloaded asset pack.", "当前路径": "Current path", "恢复默认路径": "Restore default", "保存并刷新": "Save & refresh", "取消": "Cancel", "默认": "Default", "路径不能为空。": "Path cannot be empty.", "保存失败。": "Could not save.", "已保存，素材库已刷新。": "Saved. Library refreshed.", "恢复默认失败。": "Could not restore default.", "已恢复默认路径。": "Default path restored.", "设置素材识别路径": "Set asset library path",
  "素材浏览": "Browse assets", "素材选择": "Browse assets", "搜索素材名称或编号…": "Search by name or ID…", "加载更多": "Load more", "＋ 上传图片": "＋ Upload image", "文件夹": "Folder", "＋ 添加素材": "＋ Add assets", "＋ 添加文件夹": "＋ Add folder",
  "参考面板": "Reference board", "单击选中，双击素材手动裁剪": "Click to select; double-click to crop", "♡ 收藏组合": "♡ Save preset",
  "← 工作台": "← Studio", "搜索名称、分类或关键词": "Search names, categories, or keywords", "重置筛选": "Reset filters", "☷ 更多筛选": "☷ More filters", "⚙ 分类筛选": "⚙ Filter settings", "⚙ 筛选设置": "⚙ Filter settings", "白模图": "White model", "深度图": "Depth map",
  "预设管理": "Preset manager", "＋ 收藏当前组合": "＋ Save current preset", "组合预设": "Presets", "收藏素材": "Favorite assets", "已选参考图": "Selected references", "打开工作台": "Open Studio", "随机搭配": "Randomize checked", "保存描述和关键词": "Save description and keywords", "已保存关键词": "Description and keywords saved", "保存失败": "Could not save changes", "每次生成随机": "Random on each run", "镜像": "Mirror", "▦ 参考线": "▦ Guides", "◐ 灰度": "◐ Grayscale", "✂ 裁剪": "✂ Crop", "上一个素材": "Previous asset", "下一个素材": "Next asset", "上一个分类": "Previous category", "下一个分类": "Next category",
  "随机": "Random", "未选择": "Not selected", "子目录": "Subdirectory", "全部": "All", "人物": "Person", "服装": "Clothing", "姿势": "Pose", "发型": "Hairstyle", "场景": "Scene", "其它素材": "Other assets",
  "姿态": "Postures", "人物造型": "People & styles", "服饰": "Clothing", "环境与物件": "Scenes & objects", "从左侧选择参考素材": "Select reference assets from the left", "该分类暂无素材。": "No assets in this category.", "当前分类没有匹配素材。": "No matching assets in this category.",
  "手动裁剪": "Crop image", "恢复原图": "Restore original", "自由": "Free", "确认裁剪": "Apply crop", "取消": "Cancel", "确定": "Confirm", "角度": "Angle", "体系": "Set", "类型": "Type", "发长": "Hair length", "季节": "Season", "颜色": "Color", "单品": "Item",
  "正在定位素材…": "Locating asset…", "正在载入分类并定位…": "Loading categories and locating…", "把图片拖到这里，添加到当前文件夹": "Drop images here to add them to the current folder", "还没有收藏组合。先在工作台选好素材，再点“收藏组合”。": "No saved presets yet. Select assets in Studio, then choose Save preset.", "空组合": "Empty preset", "视角": "View",
  "选择随机包含的分类": "Choose categories for random", "设置随机包含的分类": "Set categories for random",
};
Object.assign(ZH_EN, {
  "分区":"Section", "一级分类":"Primary category", "体系":"Pose system", "姿势":"Pose", "姿势分类":"Pose type", "角度":"View angle", "视角":"View", "发色":"Hair color", "发长":"Hair length", "发型":"Hairstyle", "分类":"Category",
  "春季穿搭":"Spring outfits", "夏季穿搭":"Summer outfits", "秋季穿搭":"Autumn outfits", "冬季穿搭":"Winter outfits", "内衣・睡衣":"Lingerie & sleepwear", "性感穿搭":"Sensual outfits", "泳装・度假":"Swimwear & resort", "派对・礼服":"Party & formalwear",
  "春装":"Spring outfits", "夏装":"Summer outfits", "秋装":"Autumn outfits", "冬装":"Winter outfits", "内衣":"Lingerie", "派对":"Party", "泳装":"Swimwear", "性感":"Sensual", "制服与学生装":"Uniforms & schoolwear", "优雅通勤":"Office & commute", "家居服与睡衣":"Loungewear & sleepwear", "哥特洛丽塔与地雷系":"Gothic Lolita & jirai-kei", "运动与社团":"Sports & clubs",
  "现实":"Realistic", "卡通":"Cartoon", "二次元":"Anime", "汉服":"Hanfu", "Shisei 场景":"Shisei scenes", "光线":"Lighting", "光线类型":"Lighting type", "时段自然光":"Natural light by time", "空间自然光":"Natural light by space", "人工光源":"Artificial & practical light", "光位（影棚）":"Studio light positions", "氛围与色彩光":"Mood & colour light", "白天":"Daytime", "城市夜光":"City night", "窗光":"Window light", "户外空间":"Outdoor spaces", "火光":"Flame", "日出日落":"Sunrise & sunset", "色彩":"Colour", "室内灯":"Indoor lamps", "投影与体积光":"Patterns & volume", "夜间":"Night", "影调":"Tonal keys", "主光位":"Key positions", "组合布光":"Combined setups", "光线描述":"Lighting description", "英文光线描述":"English lighting description", "Shisei 场景":"Shisei scenes", "场景类型":"Scene type", "室内":"Interiors", "城市户外":"Urban outdoors", "自然与度假":"Nature & travel", "历史与幻想":"Historical & fantasy", "影棚背景":"Studio sets", "居家":"Home", "公共空间":"Public spaces", "公园、广场与屋顶":"Parks, squares & rooftops", "光线布景":"Light sets", "纹理背景":"Textured backdrops", "无缝背景纸":"Seamless backdrops", "海岸与海岛":"Coasts & islands", "海岸与水边":"Coasts & waterfronts", "滨水":"Waterfronts", "东方古典":"Eastern historical", "西方古典与近代":"Western historical", "奇幻与仙侠":"Fantasy & xianxia", "旅行小镇":"Travel towns", "森林与花木":"Forests & gardens", "山地与雪原":"Mountains & snowfields", "田野与花海":"Fields & flower seas", "沙漠与岩地":"Deserts & rocky terrain", "科幻":"Sci-fi", "交通设施":"Transit", "街道":"Streets", "度假酒店":"Resort hotels", "场景分类":"Scene category", "细分":"Subcategory", "英文名称":"English name", "中文名称":"Chinese name", "英文场景描述":"English scene description", "英文提示词片段":"English prompt clause", "图片许可":"Image license", "许可说明":"License notes", "资源托管":"Image hosting", "图像格式":"Image format", "CC0 1.0 Universal（Shisei 项目声明）":"CC0 1.0 Universal (as stated by Shisei)", "短发":"Short hair", "中发":"Medium hair", "中长发":"Medium-long hair", "长发":"Long hair",
  "人像":"Portrait", "其它":"Other", "收藏":"Favorites", "取消收藏":"Remove from favorites", "使用":"Use", "GHIL 素材":"GHIL asset", "动漫":"Anime", "动漫服装":"Anime outfits", "动画服装":"Anime outfits", "二次元服装":"Anime outfits", "卡通服装":"Cartoon outfits", "二次元发型":"Anime hairstyles",
  "丸子头":"Bun", "低位短双马尾":"Low short twin tails", "低双马尾":"Low twin tails", "低扎长发":"Low-tied long hair", "低马尾":"Low ponytail", "侧丸子头":"Side bun", "侧削短发":"Side-shaved short hair", "侧马尾":"Side ponytail", "侧麻花辫":"Side braid", "内扣波波头":"Inward-curled bob", "凌乱发型":"Messy hairstyle", "半双马尾":"Half-up twin tails", "半扎发":"Half-up hairstyle", "单侧盘发":"Side updo", "单麻花辫":"Single braid", "卷发":"Curly hair", "双丸子头":"Double buns", "双侧扎发":"Double side-tied hair", "双螺旋卷":"Double spiral curls", "双马尾":"Twin tails", "双麻花辫":"Twin braids", "外翘波波头":"Flipped-out bob", "姬发式":"Hime cut", "披肩长发":"Long hair over shoulders", "法式编发":"French braid", "波波头":"Bob", "波浪双马尾":"Wavy twin tails", "狼尾发型":"Wolf cut", "环卷发":"Ringlet curls", "皇冠编发":"Crown braid", "短双马尾":"Short twin tails", "短姬发式":"Short hime cut", "短波波头":"Short bob", "精灵短发":"Pixie cut", "编发马尾":"Braided ponytail", "蓬松马尾":"Voluminous ponytail", "螺旋卷发":"Spiral curls", "超长发":"Extra-long hair", "长卷发":"Long curly hair", "长波浪发":"Long wavy hair", "长直发":"Long straight hair", "马尾":"Ponytail", "高马尾":"High ponytail",
  "全身单人・标准系":"Full body · solo", "上半身单人":"Upper body · solo", "可爱系":"Cute", "坐姿":"Sitting", "站姿":"Standing", "跪立":"Kneeling", "蹲姿":"Squatting", "平视":"Eye-level", "正面":"Front", "俯视":"High angle", "仰视":"Low angle", "侧面":"Side", "斜侧":"Three-quarter", "背面":"Back", "棕发":"Brown hair", "黑发":"Black hair", "金发":"Blonde hair", "粉发":"Pink hair", "银发":"Silver hair",
});
const EN_ZH = Object.entries(ZH_EN).reduce((map, [zh, en]) => { if (!(en in map)) map[en] = zh; return map; }, {});

function makeDialog(node, target = null) {
  const root = document.createElement("div");
  root.className = "pw-overlay";
  root.innerHTML = `<section class="pw-dialog"><header><b>Time・角色工坊</b><nav><button data-tab="assets" class="pw-library-toggle">▦ 素材库</button><button data-tab="studio" class="active">✧ 创作台</button><button data-tab="my">♧ 我的⌄</button></nav><button class="pw-close">×</button><div class="pw-category-menu" hidden></div></header><main class="pw-workbench"><aside class="pw-left"><h2>素材浏览</h2><div class="pw-tabs"></div><input class="pw-search" placeholder="搜索素材名称或编号…"><div class="pw-items"></div><button class="pw-more">加载更多</button><label class="pw-upload">＋ 上传图片<input type="file" accept="image/*" hidden></label></aside><section class="pw-board"><div class="pw-board-head"><b>参考面板</b><span>单击选中，双击素材手动裁剪</span><button class="pw-save-preset">♡ 收藏组合</button></div><div class="pw-cards"></div></section></main><section class="pw-library" hidden><div class="pw-library-toolbar"><button class="pw-back">← 工作台</button><h2 class="pw-library-title">服装</h2><span class="pw-count"></span><button class="pw-more-filters">☷ 更多筛选</button><input class="pw-library-search" placeholder="搜索名称、分类或关键词"><button class="pw-library-reset">重置筛选</button><label class="pw-library-random"><input type="checkbox">每次生成随机</label><button class="pw-random-settings" title="设置随机包含的分类">⚙ 分类筛选</button></div><div class="pw-library-lanes"></div><div class="pw-filter-row"></div><div class="pw-more-filter-panel" hidden></div><div class="pw-library-grid"></div><button class="pw-library-more">加载更多</button></section><section class="pw-my" hidden><div class="pw-library-toolbar"><h2>预设管理</h2><span class="pw-preset-count"></span><button class="pw-new-preset">＋ 收藏当前组合</button></div><div class="pw-preset-list"></div></section></section>`;
  const toolbar = root.querySelector(".pw-library-toolbar"), moreButton = toolbar.querySelector(".pw-more-filters"), settingsButton = toolbar.querySelector(".pw-random-settings"), resetButton = toolbar.querySelector(".pw-library-reset"), searchInput = toolbar.querySelector(".pw-library-search");
  settingsButton.textContent = "⚙ 筛选设置";
  toolbar.insertBefore(settingsButton, searchInput);
  toolbar.insertBefore(resetButton, searchInput);
  const pathButton = document.createElement("button");
  pathButton.className = "pw-path-settings";
  pathButton.title = "设置素材识别路径";
  pathButton.textContent = "⚙";
  toolbar.insertBefore(pathButton, resetButton.nextSibling);
  const poseModeButton = document.createElement("button");
  poseModeButton.type = "button"; poseModeButton.className = "pw-pose-display";
  toolbar.insertBefore(poseModeButton, searchInput);
  const poseAngleRow = document.createElement("div"); poseAngleRow.className = "pw-pose-angle-row";
  root.querySelector(".pw-library .pw-filter-row").after(poseAngleRow);
  document.body.append(root);
  const $ = (s) => root.querySelector(s);
  const settingsKey = "time-cloth-ui-settings-v1";
  let uiSettings = {};
  try { uiSettings = JSON.parse(localStorage.getItem(settingsKey) || "{}"); } catch {}
  let language = uiSettings.language === "en" ? "en" : "zh", theme = uiSettings.theme === "dark" ? "dark" : "light";
  const tools = document.createElement("div"); tools.className = "pw-header-tools";
  tools.innerHTML = `<button class="pw-credits-toggle" type="button">版权致谢</button><button class="pw-language" type="button" aria-label="界面语言"><span data-language="zh">中文</span><span data-language="en">EN</span></button><button class="pw-theme-toggle" type="button"></button><button class="pw-updates-toggle" type="button"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></svg></button><div class="pw-updates-popover" hidden><b></b><div class="pw-updates-body"></div></div>`;
  root.querySelector("header").insertBefore(tools, root.querySelector(".pw-close"));
  const creditsOverlay = document.createElement("div");
  creditsOverlay.className = "pw-credits-overlay";
  creditsOverlay.hidden = true;
  root.append(creditsOverlay);
  const closeCredits = event => {
    event?.preventDefault(); event?.stopPropagation(); event?.stopImmediatePropagation();
    creditsOverlay.hidden = true;
    creditsOverlay.innerHTML = "";
    tools.querySelector(".pw-credits-toggle").focus();
  };
  const openCredits = () => {
    const en = language === "en";
    const copy = en ? {
      title: "Credits & material use", intro: "Time CharStudio is an independently developed ComfyUI teaching and creative tool. It references third-party images and metadata; each asset, dataset and codebase keeps its own license. This notice records sources only and grants no additional rights. Online catalogs bundled here: 64 Shisei scenes, 50 Shisei lighting references, 1,320 cartoon outfits, 440 CharaDB anime outfits, 230 CharaDB hairstyles, 281 CharaDB anime poses, plus local pose/depth/portrait/historical-costume galleries. Thumbnails are cached locally for speed; caching does not change ownership or licensing.",
      sources: [
        ["Pose, depth, realistic clothing and portrait references", "Original creator: ギア (@giaaibusi). The local ai-pose-gallery-zh distribution states that its code is MIT, while its bundled gallery images and source data are outside that license and marked non-commercial. Verify the exact source terms before public or commercial redistribution.", [["Pose gallery", "https://ai-pose-gallery.pages.dev/"], ["Depth gallery", "https://ai-pose-depth-gallery.pages.dev/"], ["Costume gallery", "https://ai-costume-gallery.pages.dev/"], ["Portrait gallery", "https://ai-portrait-gallery.pages.dev/"]]],
        ["Shisei scenes (64) and lighting references (50)", "Catalog and thumbnails are read from Shisei's online scene and lighting galleries; the image files are not bundled with Time CharStudio. The Shisei project dedicates its original images and own data to the public domain under CC0 1.0; its code is Apache 2.0. Credit is retained here as a courtesy — check the upstream notice for the current scope of these two galleries.", [["Scene gallery", "https://shisei.indaloop.app/scene/"], ["Lighting gallery", "https://shisei.indaloop.app/light/"], ["Shisei image license (CC0 1.0)", "https://github.com/wquguru/shisei/blob/main/LICENSE-images"], ["Shisei code license (Apache 2.0)", "https://github.com/wquguru/shisei/blob/main/LICENSE"]]],
        ["Historical Chinese clothing (Shisei, 57)", "Source: wquguru/shisei. Its images and own data are CC0 1.0. Note that Shisei's own pose list is credited to ai-pose-gallery by ギア (@giaaibusi) and is not covered by CC0 — that attribution is preserved here.", [["Shisei project and license", "https://github.com/wquguru/shisei"], ["Shisei NOTICE", "https://github.com/wquguru/shisei/blob/main/NOTICE"]]],
        ["Cartoon / anime clothing (1,320)", "Original creator: ギア (@giaaibusi). Creative works, editing and reference use are allowed under the source notice; bulk downloading (including automated tools), image redistribution, reposting and resale are prohibited. Do not use to depict real people or minors.", [["Original gallery and rules", "https://ai-costume-anime-gallery.pages.dev/"]]],
        ["CharaDB anime clothing (440), hairstyles (230) and poses (281)", "Original creator: たき AI (@taki_auto). The images are NOT MIT/CC0 and are provided free to use without credit as reference material only: do not redistribute, repost or resell them (original or edited), and do not use them to depict real people or minors. Tags/prompts/app code are CC0/commercial-use OK, but that does not grant image redistribution rights. The images were generated with JANKU v4 (NoobAI-XL / Illustrious); the base-model terms (NoobAI-XL 1.0 / Fair AI Public License 1.0-SD) also apply.", [["CharaDB original", "https://charadb-2fi.pages.dev/"], ["Image, tag and code license", "https://github.com/taki-ttt/charadb/blob/main/LICENSE"]]],
        ["Index, translations and category references", "The local catalog and Chinese index are provided by ai-pose-gallery-zh; its MIT license applies to code only, not third-party images or data. The added CharaDB hair and pose index uses the source's CC0 tag metadata; category wording for the clothing catalogs also references Deeyu's independent Chinese pages.", [["ai-pose-gallery-zh source and license", "https://github.com/anhao/ai-pose-gallery-zh"], ["CharaDB public tag data (CC0)", "https://github.com/taki-ttt/charadb/blob/main/data/items_public.json"], ["CharaDB Chinese catalog", "https://deeyu.github.io/ai-costume-gallery-zh/anime/"], ["Cartoon clothing Chinese catalog", "https://deeyu.github.io/ai-costume-gallery-zh/costume-anime/"]]],
        ["User-added local images", "Images added by users are not covered by the upstream licenses listed above. Before publishing or sharing a library that includes them, confirm you have permission to use and redistribute each image.", []],
      ],
      use: "Teaching or educational use does not override these terms. This node does not claim ownership of third-party assets or grant rights to distribute them. Share the node code without bundling restricted image files or datasets; check each upstream license and retain applicable notices before publishing.", close: "Close",
    } : {
      title: "版权致谢与素材使用说明", intro: "Time・角色工坊 是独立开发的 ComfyUI 教学与创作节点，引用了第三方图片和元数据。图片、数据集和代码各自适用不同许可；本页只记录来源，不额外授予使用权。内置在线索引：Shisei 场景 64 个、Shisei 光线参考 50 个、卡通服装 1,320 套、CharaDB 二次元服装 440 套、CharaDB 发型 230 款、CharaDB 二次元姿势 281 个，另有本地姿势／深度图／人像／历代服装图库。缩略图已在本地缓存以加快加载；缓存不改变素材归属或许可。",
      sources: [
        ["姿势、深度图、写实服装与人像参考", "原作者：ギア（@giaaibusi）。本机 ai-pose-gallery-zh 发行说明将其代码标为 MIT，但图库图片和来源数据不包含在该许可内，并注明不得用于商业用途。公开或商业分发前，请逐项核对具体来源条款。", [["姿势库原站", "https://ai-pose-gallery.pages.dev/"], ["深度图库原站", "https://ai-pose-depth-gallery.pages.dev/"], ["服装库原站", "https://ai-costume-gallery.pages.dev/"], ["人像库原站", "https://ai-portrait-gallery.pages.dev/"]]],
        ["Shisei 场景（64）与光线参考（50）", "场景和光线的索引与缩略图从 Shisei 在线图库读取，图片文件不打包进 Time・角色工坊。Shisei 项目将其原创图片和自有数据按 CC0 1.0 贡献到公有领域，代码采用 Apache 2.0；此处保留作者与来源致谢，具体范围以源站和项目当前说明为准。", [["场景库", "https://shisei.indaloop.app/scene/"], ["光线库", "https://shisei.indaloop.app/light/"], ["Shisei 图片许可（CC0 1.0）", "https://github.com/wquguru/shisei/blob/main/LICENSE-images"], ["Shisei 代码许可（Apache 2.0）", "https://github.com/wquguru/shisei/blob/main/LICENSE"]]],
        ["中国历代服装（Shisei，57）", "来源：wquguru/shisei。该项目将其图片及自有数据按 CC0 1.0 释出；但 Shisei 自带的姿势列表署名来自 ギア（@giaaibusi）的 ai-pose-gallery，不在 CC0 范围内，此处保留该署名。", [["Shisei 项目与许可", "https://github.com/wquguru/shisei"], ["Shisei NOTICE", "https://github.com/wquguru/shisei/blob/main/NOTICE"]]],
        ["卡通／动画服装（1,320 套）", "原作者：ギア（@giaaibusi）。来源说明允许作品创作、编辑和参考使用；禁止批量下载（含工具自动获取）、图片再分发、转载和转售；不得用于表现真人或未成年人。", [["动画服装原站与规则", "https://ai-costume-anime-gallery.pages.dev/"]]],
        ["CharaDB 二次元服装（440）、发型（230）与姿势（281）", "原作者：たき AI（@taki_auto）。图片不是 MIT/CC0，仅作为参考资料免费使用，无需署名：不得再分发、转载或转售原图及加工图，不得用于表现真人或未成年人，也不能把素材图直接作为作品出售。来源的标签／提示词／应用代码为 CC0、可商用，但不代表图片可再分发。图片由 JANKU v4（NoobAI-XL / Illustrious）生成，基础模型条款（NoobAI-XL 1.0 / Fair AI Public License 1.0-SD）同样适用。", [["CharaDB 原站", "https://charadb-2fi.pages.dev/"], ["图片、标签与代码许可", "https://github.com/taki-ttt/charadb/blob/main/LICENSE"]]],
        ["索引、翻译与分类参考", "本机目录索引和中文数据来自 ai-pose-gallery-zh；其 MIT 许可仅适用于代码，不覆盖第三方图片和数据。新增 CharaDB 发型与姿势索引使用来源的 CC0 标签元数据；服装分类中文名称也参考 Deeyu 独立整理的中文页面。", [["ai-pose-gallery-zh 项目与许可", "https://github.com/anhao/ai-pose-gallery-zh"], ["CharaDB 公开标签数据（CC0）", "https://github.com/taki-ttt/charadb/blob/main/data/items_public.json"], ["CharaDB 中文目录", "https://deeyu.github.io/ai-costume-gallery-zh/anime/"], ["卡通服装中文目录", "https://deeyu.github.io/ai-costume-gallery-zh/costume-anime/"]]],
        ["用户自行添加的本地图片", "这些图片不属于上方列出的上游许可范围。公开或分享包含这些图片的素材库前，请确认自己已获得每张图片的使用和再分发授权。", []],
      ],
      use: "教学或教育用途不改变上述条款。本节点不主张第三方素材权利，也不因展示来源而授予分发权。分享节点代码时请勿把受限图片或数据集打包进去；发布前逐项核对上游许可并保留适用声明。", close: "关闭",
    };
    const linkMarkup = links => links.map(([label, url]) => `<a href="${url}" target="_blank" rel="noopener noreferrer">${escapeHTML(label)} ↗</a>`).join("");
    creditsOverlay.innerHTML = `<section class="pw-credits-dialog" role="dialog" aria-modal="true" aria-labelledby="pw-credits-title"><header><h2 id="pw-credits-title">${copy.title}</h2><button type="button" data-credits-close aria-label="${copy.close}">×</button></header><p class="pw-credits-intro">${copy.intro}</p><div class="pw-credits-sources">${copy.sources.map(([title, detail, links]) => `<article><h3>${title}</h3><p>${detail}</p><div>${linkMarkup(links)}</div></article>`).join("")}</div><p class="pw-credits-use">${copy.use}</p></section>`;
    creditsOverlay.hidden = false;
    creditsOverlay.querySelector("[data-credits-close]").addEventListener("click", closeCredits);
    creditsOverlay.onclick = event => { if (event.target === creditsOverlay) closeCredits(event); };
    creditsOverlay.onkeydown = event => { if (event.key === "Escape") closeCredits(event); };
    creditsOverlay.tabIndex = -1; creditsOverlay.focus();
  };
  tools.querySelector(".pw-credits-toggle").addEventListener("click", openCredits);
  const LOCALE_OBSERVER_OPTIONS = { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["placeholder", "title"] };
  let localeObserver = null;
  let localeObserving = false;
  function localizeUI() {
    // Pause observation while rewriting the DOM: localizeUI's own writes must
    // not feed back into the observer. Writing the same string to a text node
    // still emits a characterData mutation, so an identity translation would
    // otherwise loop forever and freeze the whole page.
    const wasObserving = localeObserving;
    if (wasObserving) localeObserver.disconnect();
    try {
      const dict = language === "en" ? ZH_EN : EN_ZH;
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      let textNode;
      while ((textNode = walker.nextNode())) {
        const value = textNode.nodeValue, trimmed = value.trim();
        if (dict[trimmed] && dict[trimmed] !== trimmed) textNode.nodeValue = value.replace(trimmed, dict[trimmed]);
        else if (language === "en") {
          const count = trimmed.match(/^共\s*(\d+)\s*项$/); if (count) textNode.nodeValue = value.replace(trimmed, `${count[1]} items`);
          const presets = trimmed.match(/^(\d+)\s*个组合$/); if (presets) textNode.nodeValue = value.replace(trimmed, `${presets[1]} presets`);
        } else {
          const count = trimmed.match(/^(\d+)\s*items$/); if (count) textNode.nodeValue = value.replace(trimmed, `共 ${count[1]} 项`);
          const presets = trimmed.match(/^(\d+)\s*presets$/); if (presets) textNode.nodeValue = value.replace(trimmed, `${presets[1]} 个组合`);
        }
      }
      for (const element of root.querySelectorAll("[placeholder], [title]")) for (const attr of ["placeholder", "title"]) {
        const value = element.getAttribute(attr); if (value && dict[value] && value !== dict[value]) element.setAttribute(attr, dict[value]);
      }
      const setText = (selector, value) => { const element = $(selector); if (element.textContent !== value) element.textContent = value; };
      const setTitle = (selector, value) => { const element = $(selector); if (element.title !== value) element.title = value; };
      root.querySelectorAll(".pw-language [data-language]").forEach(option => option.classList.toggle("active", option.dataset.language === language));
      setTitle(".pw-language", language === "zh" ? "界面语言：中文" : "Interface language: English");
      setText(".pw-theme-toggle", theme === "dark" ? "☾" : "☼");
      setTitle(".pw-theme-toggle", language === "zh" ? (theme === "dark" ? "切换浅色" : "切换深色") : (theme === "dark" ? "Switch to light theme" : "Switch to dark theme"));
      setTitle(".pw-updates-toggle", language === "zh" ? "最新更新" : "Latest updates");
      setText(".pw-updates-popover b", language === "zh" ? "最新更新" : "Latest updates");
      const updatesBody = $(".pw-updates-popover .pw-updates-body");
      if (updatesBody) {
        const html = language === "zh"
          ? `<section class="pw-update-entry"><h4>Time・角色工坊 v1.3.0 更新</h4><p>· 物料与界面细节优化，管理器可正常安装更新\n· 合规改写：依赖交给 ComfyUI Manager 统一安装，不再在运行时偷偷装库，兼容 Registry 审核\n· 模型按需下载：不再随包附带大模型，首次使用时后台自动下载，包体大幅减小\n· 特别感谢「程序媛之友」在本项目开发中给予的大量帮助</p></section>`
            + `<div class="pw-updates-history-label">历史版本</div>`
            + `<section class="pw-update-entry"><h4>Time・角色工坊 v1.2 更新</h4><p>· 抠图开箱即用：完整包已内置依赖库与全部模型，解压拷进 custom_nodes 就能用，不用敲命令、不用手动下载\n· 一键人像抠像模型随节点附带；智能抠像的库与大模型也在完整包里一次备齐\n· 跨 Python 版本兼容：优先用随包库，加载失败自动回退到你已装的库，Windows 常见 Python 版本都支持\n· 轻量包运行时自动安装依赖、自动下载模型，并锁定核心库版本不伤你的 CUDA 环境\n· 缺依赖时弹出中文分步指引，明确告诉你装什么、放哪、怎么重启，不再甩英文报错</p></section>`
            + `<section class="pw-update-entry"><h4>Time・角色工坊 v1.1 更新</h4><p>· 素材路径支持手动指定：换盘、跨平台、改存放位置，工作台里点一下就能切换，不用改代码\n· 随机逻辑全面修正：分类筛选真正生效，随机搭配、逐条随机、重置筛选都按你选的分类走\n· 白模姿态素材已剔除 NSFW 内容，可放心使用\n· 裁剪体验优化：默认干净打开，裁剪框与启用状态随预设记忆，开关状态一眼可辨</p></section>`
            + `<section class="pw-update-entry"><h4>Time・角色工坊 v1.0 正式发布</h4><p>· 六轨参考一站备齐：人像 / 服装 / 姿势 / 发型 / 场景 / 光线\n· 缩略图本地缓存，素材库秒开；双击裁剪、多视角切换随手就来\n· 随机搭配 + 收藏组合，灵感不等待；六路图像输出直接接入工作流\n· 中英双语、明暗主题、素材来源透明可查，用得顺手也用得放心</p></section>`
          : `<section class="pw-update-entry"><h4>Time CharStudio v1.3.0 update</h4><p>· Asset and UI refinements, installable and updatable normally via Manager\n· Registry-compliant rewrite: dependencies are installed centrally by ComfyUI-Manager\n· Models download on demand: no large models ship in the package - they are fetched in the background on first use, keeping the archive small\n· Special thanks to 程序媛之友 for all the generous help throughout this project</p></section>`
            + `<div class="pw-updates-history-label">History</div>`
            + `<section class="pw-update-entry"><h4>Time CharStudio v1.2 update</h4><p>· Cutout works out of the box: the full bundle packs all libraries and models - unzip into custom_nodes and go, no commands or manual downloads\n· The portrait model ships with the node; smart-cutout's library and large checkpoint are bundled in the full package too\n· Cross-Python compatibility: bundled libraries load first and fall back to your installed copies if needed - works across common Windows Python versions\n· Lightweight packages auto-install dependencies and auto-download models at runtime, pinning core libs so your CUDA setup stays intact\n· Missing dependencies now show a clear step-by-step guide: what to install, where to put it, and when to restart - no more cryptic errors</p></section>`
            + `<section class="pw-update-entry"><h4>Time CharStudio v1.1 update</h4><p>· Set the asset root by hand: switch drives, platforms or folders right in the studio - no code edits needed\n· Randomizer fixed: category filters now really apply, from random combos to per-lane shuffle and reset\n· NSFW images removed from white-model pose assets, safe to use with confidence\n· Cropping refined: opens clean by default, remembers your crop box and enabled state with each preset</p></section>`
            + `<section class="pw-update-entry"><h4>Time CharStudio v1.0 is here!</h4><p>· Six asset lanes in one place: portrait, costume, pose, hair, scene and lighting\n· Locally cached thumbnails keep the library instant, with crop editing and multi-view browsing one click away\n· Random combos and saved presets spark ideas fast; six image outputs plug straight into your workflow\n· Bilingual UI, light and dark themes, and clear source credits - create with confidence</p></section>`;
        if (updatesBody.innerHTML !== html) updatesBody.innerHTML = html;
      }
      root.classList.toggle("pw-theme-dark", theme === "dark");
    } finally {
      if (wasObserving && root.isConnected) localeObserver.observe(root, LOCALE_OBSERVER_OPTIONS);
    }
  }
  localizeUI();
  localeObserver = new MutationObserver(() => localizeUI());
  localeObserver.observe(root, LOCALE_OBSERVER_OPTIONS);
  localeObserving = true;
  let liveSyncTimer = null;
  let isClosing = false;
  const closeDialog = () => {
    if (isClosing) return;
    isClosing = true;
    try { persist(); } catch (error) { console.warn("Time CharStudio close sync failed", error); }
    finally { localeObserver.disconnect(); localeObserving = false; if (liveSyncTimer) clearInterval(liveSyncTimer); if (node.__timeClothRefreshDialog) node.__timeClothRefreshDialog = null; root.remove(); }
  };
  $(".pw-language").onclick = () => {
    language = language === "zh" ? "en" : "zh";
    localStorage.setItem(settingsKey, JSON.stringify({ language, theme }));
    localizeUI();
    if (!library.hidden) renderLibrary();
    if (!workbench.hidden) { renderItems(); renderCards(); }
    if (!my.hidden) { renderFavorites(); renderPresets(); }
  };
  $(".pw-theme-toggle").onclick = () => { theme = theme === "light" ? "dark" : "light"; localStorage.setItem(settingsKey, JSON.stringify({ language, theme })); localizeUI(); };
  $(".pw-updates-toggle").onclick = () => { $(".pw-updates-popover").hidden = !$(".pw-updates-popover").hidden; };
  const widget = name => node.widgets?.find(w => w.name === name);
  const slots = Object.fromEntries(CATS.map(([id]) => [id, null]));
  const cropPresets = {};
  const presetStorageKey = "time-cloth-compositions-v1";
  const favoriteStorageKey = "time-cloth-favorites-v1";
  const storageKey = `time-cloth-node-${node.id}`;
  let localState = {};
  let savedSelection = {};
  try {
    localState = JSON.parse(localStorage.getItem(storageKey) || "{}");
    let saved = JSON.parse(widget("selection_json")?.value || "{}");
    if (!Object.keys(saved).length) saved = localState.selection_json ? JSON.parse(localState.selection_json) : localState;
    savedSelection = saved;
    for (const [id] of CATS) if (saved[id]) slots[id] = saved[id];
    if (saved.__cropPresets && typeof saved.__cropPresets === "object") Object.assign(cropPresets, saved.__cropPresets);
    if (saved.__randomFlags && typeof saved.__randomFlags === "object") for (const [id] of CATS) {
      const randomWidget = widget(`random_${id}`); if (randomWidget) randomWidget.value = !!saved.__randomFlags[id];
    }
  } catch {}
let active = "clothing", assets = {}, page = 0, libraryFilters = {}, libraryFacetFilters = {}, librarySubFilter = "", libraryPage = 0, focusPath = "", moreFiltersOpen = false, replacingLane = "", libraryFavoritesOnly = false, poseDisplayDepth = false, poseAngleFilter = String(savedSelection.__poseAngleFilter || "正面"), hairColorFilter = String(savedSelection.__hairColorFilter || "棕发"), hanfuViewFilter = String(savedSelection.__hanfuViewFilter || "正面");
  const primarySelections = { ...(savedSelection.__randomPrimary || {}) };
  const libraryScopes = { ...(savedSelection.__libraryScopes || {}) };
  const libraryRandomPaths = { ...(savedSelection.__randomPaths || {}) };
  const hanfuCardViews = { ...(savedSelection.__hanfuCardViews || {}) };
  const randomCategories = {};
  const uploadFolders = {};
  const uploadLocations = {};
  let galleryFolders = {};
  let galleryFolderLocations = {};
  if (savedSelection.__randomCategories && typeof savedSelection.__randomCategories === "object") Object.assign(randomCategories, savedSelection.__randomCategories);
  let focusedLane = CATS.find(([id]) => slots[id])?.[0] || "";
  const tabs = $(".pw-tabs"), items = $(".pw-items"), cards = $(".pw-cards");
  tabs.innerHTML = CATS.map(([id, label]) => `<button data-cat="${id}">${label}</button>`).join("");
  const menu = $(".pw-category-menu");
  const library = $(".pw-library");
  const my = $(".pw-my");
  const workbench = $(".pw-workbench");
  const myTabs = document.createElement("div"); myTabs.className = "pw-my-tabs";
  myTabs.innerHTML = `<button data-my-view="presets" class="active">组合预设</button><button data-my-view="favorites">收藏素材</button>`;
  my.insertBefore(myTabs, my.querySelector(".pw-preset-list"));
  const favoritesList = document.createElement("div"); favoritesList.className = "pw-favorites-list"; favoritesList.hidden = true; my.append(favoritesList);
  myTabs.addEventListener("click", e => { const button = e.target.closest("[data-my-view]"); if (button) setMyView(button.dataset.myView); });
  const dropHint = document.createElement("div"); dropHint.className = "pw-drop-hint"; dropHint.textContent = "把图片拖到这里，添加到当前文件夹"; dropHint.hidden = true; library.append(dropHint);
  function setNavTab(tab) { root.querySelectorAll("header nav button").forEach(button => button.classList.toggle("active", button.dataset.tab === tab)); }

  function renderCards() {
    cards.innerHTML = CATS.filter(([id]) => slots[id]).map(([id, label]) => {
      const item = slots[id];
      return `<article class="pw-card ${focusedLane === id ? "selected" : ""}" data-card="${id}"><div class="pw-card-image"><img loading="lazy" class="${item.mirror ? "pw-mirrored" : ""}" src="${itemPreviewUrl(item, id)}" alt="${label}"><button type="button" class="pw-card-delete" data-remove="${id}" title="删除${label}素材">×</button></div><b>${label}</b><small class="pw-resolution" data-resolution="${id}"></small><div class="pw-card-tools"><button type="button" data-replace="${id}" title="替换：重新选择素材">↻</button><button type="button" data-mirror="${id}" class="${item.mirror ? "active" : ""}" title="镜像：水平翻转图像">⇄</button>${id === "pose" ? `<button type="button" data-pose-mode class="${item.depth ? "active" : ""}" title="${item.depth ? "深度图：单击切回白模图" : "白模图：单击切到深度图"}">${item.depth ? "◒" : "◐"}</button>` : ""}<button type="button" data-crop-toggle="${id}" class="${isEffectiveCrop(item) ? "active" : ""}" title="裁剪：打开裁剪设置">✂</button><button type="button" data-background="${id}" class="${item.effects?.removeBackground?.enabled ? "active" : ""}" title="扣除背景：设置方式、强度或浅灰底">▧</button><button type="button" data-color="${id}" class="${item.effects?.color?.enabled ? "active" : ""}" title="调色：自然饱和度、亮度、对比度、曝光">◐</button></div></article>`;
    }).join("") || "<p class='pw-empty'>从左侧选择参考素材</p>";
    cards.querySelectorAll(".pw-card img").forEach(img => img.addEventListener("load", () => {
      const id = img.closest("[data-card]").dataset.card, item = slots[id];
      const w = item?.cropWidth || img.naturalWidth, h = item?.cropHeight || img.naturalHeight;
      const label = cards.querySelector(`[data-resolution="${id}"]`);
      if (label) label.textContent = w && h ? `${w} × ${h}` : "";
    }, { once: true }));
    cards.querySelectorAll(".pw-card").forEach(card => {
      const id = card.dataset.card, item = slots[id];
      if (item?.effects?.removeBackground?.enabled || item?.effects?.color?.enabled) {
        const image = card.querySelector("img"); image.classList.remove("pw-mirrored"); image.style.transform = "";
        showEffectPreview(image, item, id);
      }
    });
  }
  function persist() {
    const selectedItems = Object.fromEntries(Object.entries(slots).filter(([, v]) => v));
    selectedItems.__cropPresets = cropPresets;
    selectedItems.__randomFlags = Object.fromEntries(CATS.map(([id]) => [id, !!widget(`random_${id}`)?.value]));
    selectedItems.__randomCategories = randomCategories;
    selectedItems.__randomPrimary = primarySelections;
    selectedItems.__libraryScopes = libraryScopes;
    selectedItems.__randomPaths = libraryRandomPaths;
    selectedItems.__hanfuCardViews = hanfuCardViews;
    selectedItems.__randomFavorites = Object.fromEntries(CATS.map(([id]) => [id, readFavorites().filter(item => item.lane === id).map(item => item.path)]));
    selectedItems.__poseAngleFilter = poseAngleFilter;
    selectedItems.__hairColorFilter = hairColorFilter;
    selectedItems.__hanfuViewFilter = hanfuViewFilter;
    const selection = JSON.stringify(selectedItems);
    const values = { selection_json: selection };
    for (const [name, value] of Object.entries(values)) {
      const w = widget(name); if (w) { w.value = value; w.callback?.(value); }
    }
    try { localStorage.setItem(storageKey, JSON.stringify(values)); } catch {}
    node.setDirtyCanvas(true, true);
    renderNodePreview(node);
  }
  function selectAsset(asset, lane) {
    const item = { ...asset, basePath: asset.path, x: 50, y: 50, zoom: 100, cropEnabled: asset.cropEnabled === true };
    const selectedView = item.views?.find(view => view.path === item.currentView) || item.views?.[0];
    if (selectedView) { item.path = selectedView.path; item.url = selectedView.thumb; item.imageUrl = selectedView.url; item.depth = !!slots.pose?.depth; }
    // "应用到之后选择的X" preset semantics:
    // - preset exists (box was ticked at confirm time) -> later assets in this lane inherit that crop box
    // - no preset (box unticked)                       -> later assets start from the full original frame
    // Unticking the box in the crop editor deletes the preset, so a stale box can be cleared for good.
    const preset = readCropPreset(cropPresets[lane]);
    if (preset) {
      item.rect = [...preset.rect];
      item.cropEnabled = preset.cropEnabled;
      item.previewUrl = cropPreviewUrl(item);
    } else {
      delete item.rect;
      delete item.previewUrl;
      delete item.cropWidth;
      delete item.cropHeight;
      item.cropEnabled = false;
    }
    return item;
  }
  function normalizeLegacyPoseSelection() {
    const current = slots.pose;
    if (!current?.path || !/[\\/]pose[\\/]depth[\\/]/i.test(current.path)) return false;
    const stem = current.path.split(/[\\/]/).pop().replace(/\.[^.]+$/, "").toLowerCase();
    const asset = (assets.pose || []).find(item => item.views?.some(view => view.path.split(/[\\/]/).pop().replace(/\.[^.]+$/, "").toLowerCase() === stem));
    if (!asset) return false;
    const view = asset.views.find(option => option.path.split(/[\\/]/).pop().replace(/\.[^.]+$/, "").toLowerCase() === stem) || asset.views[0];
    asset.currentView = view.path;
    slots.pose = selectAsset(asset, "pose");
    return true;
  }
  function cropPreviewUrl(item) {
    if (!item.rect) return item.url;
    const params = new URLSearchParams({ path: item.path, rect: item.rect.join(",") });
    return `/posewear/crop-preview?${params}`;
  }
  function openCropEditor(item, onConfirm, lane = active) {
    const overlay = document.createElement("div"); overlay.className = "pw-crop-editor";
    overlay.innerHTML = `<section class="pw-crop-dialog"><header><b>裁剪设置</b><span class="pw-crop-dims"></span><button class="pw-crop-close">×</button></header><div class="pw-crop-body"><nav class="pw-ratios"><button class="pw-restore" type="button">恢复原图</button>${["自由", "1:1", "2:3", "3:2", "3:4", "4:3", "9:16", "16:9", "21:9", "1:2", "2:1"].map((r, i) => `<button data-ratio="${r}" class="${i === 0 ? "active" : ""}">${r}</button>`).join("")}</nav><div class="pw-crop-stage"><div class="pw-crop-surface"><img draggable="false"></div></div></div><footer><label class="pw-crop-apply"><input type="checkbox" ${readCropPreset(cropPresets[lane]) ? "checked" : ""}><span>应用到之后选择的${CATS.find(c => c[0] === lane)?.[1] || "同类"}</span></label><label class="pw-effect-enable"><input type="checkbox" ${isEffectiveCrop(item) ? "checked" : ""}><span>启用裁剪效果</span></label><span class="pw-crop-help">拖动选区移动，拖边或角点调整</span><button class="pw-crop-confirm">确认</button></footer></section>`;
    root.append(overlay);
    const img = overlay.querySelector("img"), surface = overlay.querySelector(".pw-crop-surface"), selection = document.createElement("div");
    selection.className = "pw-crop-selection";
    for (const h of ["n", "s", "e", "w", "nw", "ne", "sw", "se"]) { const s = document.createElement("i"); s.dataset.handle = h; s.className = `pw-handle pw-${h}`; selection.append(s); }
    surface.append(selection);
    img.src = item.imageUrl || item.url;
    let ratioName = "自由", rect = null, drag = null, natural = { w: 0, h: 0 };
    const aspect = () => ratioName === "自由" ? 0 : Number(ratioName.split(":")[0]) / Number(ratioName.split(":")[1]);
    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    const update = () => {
      if (!rect || !natural.w) return;
      const l = clamp(rect.x, 0, natural.w - 1), t = clamp(rect.y, 0, natural.h - 1);
      const r = clamp(rect.x + rect.w, l + 1, natural.w), b = clamp(rect.y + rect.h, t + 1, natural.h);
      rect = { x: l, y: t, w: r - l, h: b - t };
      for (const [key, value] of [["left", l / natural.w], ["top", t / natural.h], ["width", rect.w / natural.w], ["height", rect.h / natural.h]]) selection.style[key] = `${value * 100}%`;
      const colorLayer = surface.querySelector(".pw-crop-color");
      if (colorLayer) colorLayer.style.clipPath = `inset(${t / natural.h * 100}% ${(natural.w - r) / natural.w * 100}% ${(natural.h - b) / natural.h * 100}% ${l / natural.w * 100}%)`;
      overlay.querySelector(".pw-crop-dims").textContent = `${Math.round(rect.w)} × ${Math.round(rect.h)} px  ·  原图 ${natural.w} × ${natural.h} px`;
    };
    const point = e => { const b = surface.getBoundingClientRect(); return { x: (e.clientX - b.left) / b.width * natural.w, y: (e.clientY - b.top) / b.height * natural.h }; };
    img.onload = () => {
      natural = { w: img.naturalWidth, h: img.naturalHeight };
      if (!surface.querySelector(".pw-crop-color")) {
        const colorLayer = img.cloneNode(); colorLayer.className = "pw-crop-color"; colorLayer.removeAttribute("draggable"); colorLayer.setAttribute("aria-hidden", "true"); surface.insertBefore(colorLayer, selection);
      }
      const stage = overlay.querySelector(".pw-crop-stage"), scale = Math.min((stage.clientWidth - 30) / natural.w, (stage.clientHeight - 30) / natural.h);
      surface.style.width = `${natural.w * scale}px`; surface.style.height = `${natural.h * scale}px`;
      const saved = item.rect;
      rect = Array.isArray(saved) && saved.length === 4 ? { x: saved[0] * natural.w, y: saved[1] * natural.h, w: saved[2] * natural.w, h: saved[3] * natural.h } : { x: 0, y: 0, w: natural.w, h: natural.h };
      update();
    };
    overlay.querySelector(".pw-ratios").addEventListener("click", e => {
      if (e.target.closest(".pw-restore")) {
        ratioName = "自由"; rect = { x: 0, y: 0, w: natural.w, h: natural.h };
        overlay.querySelectorAll("[data-ratio]").forEach(b => b.classList.toggle("active", b.dataset.ratio === "自由"));
        update(); return;
      }
      const button = e.target.closest("[data-ratio]"); if (!button || !natural.w) return;
      ratioName = button.dataset.ratio; overlay.querySelectorAll("[data-ratio]").forEach(b => b.classList.toggle("active", b === button));
      if (aspect()) { const ar = aspect(), w = Math.min(natural.w, natural.h * ar), h = w / ar; rect = { x: (natural.w - w) / 2, y: (natural.h - h) / 2, w, h }; }
      update();
    });
    surface.addEventListener("pointerdown", e => {
      if (e.button !== 0 || !natural.w) return;
      e.preventDefault(); surface.setPointerCapture(e.pointerId);
      const p = point(e), handleEl = e.target.closest("[data-handle]"), handle = handleEl?.dataset.handle || "";
      const inside = p.x >= rect.x && p.x <= rect.x + rect.w && p.y >= rect.y && p.y <= rect.y + rect.h;
      drag = { mode: handle ? "resize" : inside ? "move" : "draw", handle, start: p, base: { ...rect } };
      if (drag.mode === "draw") rect = { x: p.x, y: p.y, w: 1, h: 1 };
    });
    surface.addEventListener("pointermove", e => {
      if (!drag) return;
      const p = point(e), d = drag, ar = aspect();
      if (d.mode === "move") rect = { ...d.base, x: clamp(d.base.x + p.x - d.start.x, 0, natural.w - d.base.w), y: clamp(d.base.y + p.y - d.start.y, 0, natural.h - d.base.h) };
      else if (d.mode === "draw") { let w = Math.abs(p.x - d.start.x), h = Math.abs(p.y - d.start.y); if (ar) { w = Math.min(Math.max(w, h * ar), natural.w, natural.h * ar); h = w / ar; } rect = { x: p.x < d.start.x ? d.start.x - w : d.start.x, y: p.y < d.start.y ? d.start.y - h : d.start.y, w, h }; }
      else {
        let x1 = d.base.x, y1 = d.base.y, x2 = x1 + d.base.w, y2 = y1 + d.base.h;
        if (d.handle.includes("w")) x1 = clamp(p.x, 0, x2 - 1); if (d.handle.includes("e")) x2 = clamp(p.x, x1 + 1, natural.w);
        if (d.handle.includes("n")) y1 = clamp(p.y, 0, y2 - 1); if (d.handle.includes("s")) y2 = clamp(p.y, y1 + 1, natural.h);
        if (ar) { const w = Math.min(x2 - x1, (y2 - y1) * ar); if (d.handle.includes("w")) x1 = x2 - w; else x2 = x1 + w; const h = w / ar; if (d.handle.includes("n")) y1 = y2 - h; else y2 = y1 + h; }
        rect = { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
      }
      update();
    });
    const stopDrag = () => { drag = null; }; surface.addEventListener("pointerup", stopDrag); surface.addEventListener("pointercancel", stopDrag);
    const close = confirm => {
      if (confirm && natural.w && rect) {
        item.rect = [rect.x / natural.w, rect.y / natural.h, rect.w / natural.w, rect.h / natural.h];
        item.cropEnabled = true;
        item.cropWidth = Math.round(rect.w); item.cropHeight = Math.round(rect.h);
        item.previewUrl = cropPreviewUrl(item);
        const applyPreset = !!overlay.querySelector(".pw-crop-apply input").checked;
        item.cropEnabled = !!overlay.querySelector(".pw-effect-enable input").checked;
        // Reflect the checkbox honestly: ticking saves the preset, unticking
        // removes it, so a stale preset can no longer keep overriding the crop.
        if (applyPreset) cropPresets[lane] = { rect: [...item.rect], cropEnabled: item.cropEnabled };
        else delete cropPresets[lane];
        onConfirm?.();
      }
      if (confirm && !rect) item.cropEnabled = false;
      overlay.remove();
    };
    overlay.querySelector(".pw-crop-confirm").onclick = () => close(true);
    overlay.querySelector(".pw-crop-close").onclick = () => close(false);
    overlay.addEventListener("dblclick", e => { if (e.target === surface || e.target === img) close(true); });
    overlay.addEventListener("keydown", e => { if (e.key === "Enter") close(true); if (e.key === "Escape") close(false); }); overlay.tabIndex = -1; overlay.focus();
  }
  function renderItems() {
    page = 0;
    tabs.querySelectorAll("button").forEach(b => b.classList.toggle("active", b.dataset.cat === active));
    drawItems();
  }
  function drawItems() {
    const query = $(".pw-search").value.trim().toLowerCase();
    const list = (assets[active] || []).filter(a => !query || a.name.toLowerCase().includes(query) || a.path.toLowerCase().includes(query));
    const limit = (page + 1) * 80;
    items.innerHTML = list.slice(0, limit).map(a => {
      const view = a.views?.find(option => option.path === a.currentView) || a.views?.[0];
      const src = view
        ? (active === "pose" && slots.pose?.depth ? (view.depthUrl || view.url || view.thumb) : (view.thumb || view.url || a.url))
        : a.url;
      return `<button class="pw-item ${slots[active]?.basePath === a.path || slots[active]?.path === a.path ? "selected" : ""}" data-path="${a.path.replaceAll('"', '&quot;')}"><img loading="lazy" src="${src}"><span>${a.name}</span></button>`;
    }).join("") || "<p class='pw-empty'>当前分类没有匹配素材。</p>";
    $(".pw-more").hidden = list.length <= limit;
  }
  function firstSubFacet(lane) { return randomFacetFor(lane); }
  function folderValue(lane, folder) { return lane === "clothing" && folder.toLowerCase() === "hanfu" ? "汉服" : folder; }
  function categoryCounts(lane) {
    const counts = new Map(), firstFacet = firstSubFacet(lane);
    const primary = primaryFacet(lane), chosenPrimary = libraryFilters[primary] || "";
    for (const item of assets[lane] || []) {
      if (chosenPrimary && !(item.facets?.[primary] || []).includes(chosenPrimary)) continue;
      const values = firstFacet ? (item.facets?.[firstFacet] || []) : [item.category || "未分类"];
      for (const category of values) counts.set(category, (counts.get(category) || 0) + 1);
    }
    for (const folder of galleryFolders[lane] || []) {
      if (chosenPrimary && folder !== chosenPrimary && !(lane === "clothing" && folder.toLowerCase() === "hanfu" && chosenPrimary === "汉服")) continue;
      const value = folderValue(lane, folder);
      if (!counts.has(value)) counts.set(value, 0);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  }
  const localized = value => {
    const text = String(value ?? "");
    if (language !== "en") return EN_ZH[text] || text;
    if (ZH_EN[text]) return ZH_EN[text];
    const hairColors = text.match(/^(\d+)\s*种发色$/);
    if (hairColors) return `${hairColors[1]} hair colors`;
    // Card descriptions combine translated catalog terms with separators.
    if (/[·・]/.test(text)) return text.split(/(\s*[·・]\s*)/).map(part => /[·・]/.test(part) ? " · " : (ZH_EN[part.trim()] || part)).join("");
    return text;
  };
  const assetDisplayName = asset => language === "en" && asset?.nameEn ? asset.nameEn : localized(asset?.name);

  // Turn the backend's structured missing-model error into a friendly,
  // step-by-step guide. Raw English exceptions used to confuse installers.
  function formatPreviewError(message) {
    const text = String(message ?? "");
    // Background auto-setup in progress: show a friendly "please wait" note.
    const pending = "__PW_PENDING__";
    if (text.includes(pending)) {
      const parts = text.slice(text.indexOf(pending) + pending.length).split("|").map(p => (p || "").trim());
      const note = parts[2] || (language === "en" ? "Preparing cutout components, please retry shortly." : "正在准备抠图组件，请稍后重试");
      return note;
    }
    const marker = "__PW_MISSING_MODEL__";
    if (!text.includes(marker)) return `预览失败：${text}`;
    const raw = text.slice(text.indexOf(marker) + marker.length).replace(/^preview render failed:\s*/, "").replace(/^\|/, "").trim();
    const [key, path, url, installHint] = raw.split("|").map(p => (p || "").trim());
    const displayPath = path || (key === "smart" ? "Time-CharStudio/models/background_removal/ckpt_base.pth" : "Time-CharStudio/models/background_removal/selfie_segmenter.tflite");
    if (language === "en") {
      const what = key === "smart" ? "Smart cutout (transparent-background)" : "One-click portrait cutout (MediaPipe)";
      return `Preview failed: ${what} is not ready. 1) Install: ${installHint || "see below"}. 2) Download the model from ${url || "the official source"} and place it at: ${displayPath}. Then restart ComfyUI.`;
    }
    const what = key === "smart" ? "智能抠像（transparent-background）" : "一键人像抠像（MediaPipe）";
    return `预览失败：${what}尚未准备好。请 1) 安装依赖：${installHint || "见下方说明"}；2) 从 ${url || "官方地址"} 下载模型，放到：${displayPath}；然后重启 ComfyUI。`;
  }
  function primaryFacet(lane) { return ({ person: "分区", clothing: "一级分类", pose: "体系", hairstyle: "一级分类", scene: "文件夹", other: "文件夹" })[lane] || "分类"; }
  function readFavorites() { try { const value = JSON.parse(localStorage.getItem(favoriteStorageKey) || "[]"); return Array.isArray(value) ? value : []; } catch { return []; } }
  function writeFavorites(value) { try { localStorage.setItem(favoriteStorageKey, JSON.stringify(value)); } catch {} }
  function favoriteAsset(asset, lane) {
    const saved = readFavorites(), index = saved.findIndex(item => item.path === asset.path);
    if (index >= 0) saved.splice(index, 1); else saved.unshift({ ...asset, lane });
    writeFavorites(saved); persist(); renderLibrary(); renderFavorites();
  }
  function isFavorite(path) { return readFavorites().some(item => item.path === path); }
  function assetCardMarkup(asset, lane) {
    const selected = focusPath === asset.path || slots[lane]?.path === asset.path || slots[lane]?.basePath === asset.path;
    const view = asset.views?.find(option => option.path === asset.currentView) || asset.views?.[0];
    const imageUrl = lane === "pose" ? (poseDisplayDepth ? (view?.depthThumbUrl || view?.depthUrl || view?.thumb) : (view?.thumb || asset.url)) : (view?.thumb || asset.url);
    const viewStrip = asset.views?.length ? `<div class="pw-view-strip">${asset.views.map((option, index) => `<button type="button" data-asset-view="${escapeHTML(option.path)}" data-view-index="${index}" class="${option.path === view?.path ? "active" : ""}" title="${escapeHTML(localized(option.angle))}" aria-label="${escapeHTML(localized(option.angle))}"><img loading="lazy" src="${escapeHTML(lane === "pose" && poseDisplayDepth ? (option.depthThumbUrl || option.depthUrl || option.thumb) : (option.thumb || option.url))}"><small>${escapeHTML(localized(option.angle))}</small></button>`).join("")}</div>` : "";
    return `<article class="pw-library-card ${selected ? "selected" : ""}" data-library-path="${escapeHTML(asset.path)}" data-library-lane="${lane}"><div class="pw-library-image"><img loading="lazy" src="${escapeHTML(imageUrl)}" alt="${escapeHTML(assetDisplayName(asset))}"><button class="pw-library-favorite ${isFavorite(asset.path) ? "is-favorite" : ""}" type="button" title="${isFavorite(asset.path) ? "取消收藏" : "收藏素材"}">${isFavorite(asset.path) ? "♥" : "♡"}</button><button class="pw-library-use" type="button">${localized("使用")}</button></div><div class="pw-library-card-text"><b>${escapeHTML(assetDisplayName(asset))}</b><span>${escapeHTML(localized(asset.description || asset.category || "GHIL 素材"))}</span>${viewStrip}</div></article>`;
  }
  function renderCategoryMenu() {
    const groups = [["姿态", ["pose"]], ["人物造型", ["person", "hairstyle"]], ["服饰", ["clothing"]], ["环境与物件", ["scene", "other"]]];
    menu.innerHTML = groups.map(([title, lanes]) => `<section><b>${title}</b>${lanes.map(id => {
      const label = CATS.find(c => c[0] === id)[1];
      return `<button data-open-cat="${id}"><span>${label}</span><small>${(assets[id] || []).length}</small></button>`;
    }).join("")}</section>`).join("");
  }
  function restoreLibraryScope(lane) {
    active = lane;
    const remembered = libraryScopes[lane] || {};
    libraryFilters = {};
    const rememberedPrimary = remembered.primary ?? primarySelections[lane];
    if (rememberedPrimary) libraryFilters[primaryFacet(lane)] = rememberedPrimary;
    primarySelections[lane] = rememberedPrimary || "";
    libraryFacetFilters = Object.fromEntries(Object.entries(remembered.facets || {}).filter(([, values]) => Array.isArray(values) && values.length));
    librarySubFilter = remembered.sub ? encodeURIComponent(JSON.stringify(remembered.sub)) : "";
    libraryFavoritesOnly = !!remembered.favoritesOnly;
    libraryPage = 0;
    $(".pw-library-title").textContent = CATS.find(c => c[0] === lane)?.[1] || lane;
    $(".pw-library-search").value = remembered.query || "";
  }
  function openLibrary(lane) {
    restoreLibraryScope(lane);
    if (lane === "pose") poseDisplayDepth = !!slots.pose?.depth;
    renderItems();
    workbench.hidden = true; library.hidden = false; menu.hidden = true;
    setNavTab("assets");
    renderLibrary();
    void refreshLane(lane);
  }
  function renderLibrary() {
    const laneAssets = assets[active] || [];
    if (active === "pose") delete libraryFacetFilters["角度"];
    poseModeButton.hidden = active !== "pose";
    poseModeButton.textContent = localized(poseDisplayDepth ? "深度图" : "白模图");
    poseModeButton.classList.toggle("active", poseDisplayDepth);
    const primaryValue = libraryFilters[primaryFacet(active)] || "";
    const showHairColors = active === "hairstyle" && primaryValue === "二次元";
    const showHanfuViews = active === "clothing" && primaryValue === "汉服";
    poseAngleRow.hidden = !(active === "pose" || showHairColors || showHanfuViews);
    if (active === "pose") poseAngleRow.innerHTML = ["全部", "正面", "俯视", "仰视", "侧面", "斜侧"].map(angle => `<button type="button" data-pose-angle="${angle}" class="${poseAngleFilter === angle ? "active" : ""}">${localized(angle)}</button>`).join("");
    else if (showHairColors) poseAngleRow.innerHTML = `<b>${localized("发色")}</b>${["全部", "棕发", "黑发", "金发", "粉发", "银发"].map(color => `<button type="button" data-library-view="hairstyle" data-view="${color}" class="${hairColorFilter === color ? "active" : ""}">${localized(color)}</button>`).join("")}`;
    else if (showHanfuViews) poseAngleRow.innerHTML = `<b>${localized("视角")}</b>${["全部", "正面", "斜侧", "侧面", "背面"].map(angle => `<button type="button" data-library-view="clothing" data-view="${angle}" class="${hanfuViewFilter === angle ? "active" : ""}">${localized(angle)}</button>`).join("")}`;
    const allowedRandomCategories = randomCategories[active];
    const randomFacet = firstSubFacet(active);
    const scopeIncludes = value => !Array.isArray(allowedRandomCategories) || allowedRandomCategories.includes("*") || allowedRandomCategories.includes(value);
    const all = !Array.isArray(allowedRandomCategories) || allowedRandomCategories.includes("*")
      ? laneAssets
      : laneAssets.filter(asset => (asset.facets?.[randomFacet] || []).some(value => allowedRandomCategories.includes(value)) || (allowedRandomCategories.includes("收藏") && isFavorite(asset.path)));
    $(".pw-library-lanes").innerHTML = CATS.map(([lane, label]) => `<button data-library-lane="${lane}" class="${active === lane ? "active" : ""}">${label}<small>${(assets[lane] || []).length}</small></button>`).join("");
    $(".pw-library-random input").checked = !!widget(`random_${active}`)?.value;
    const primary = primaryFacet(active), primaryCounts = new Map();
    for (const asset of all) for (const value of asset.facets?.[primary] || (asset.category ? [asset.category] : [])) primaryCounts.set(value, (primaryCounts.get(value) || 0) + 1);
    for (const folder of galleryFolders[active] || []) {
      const value = folderValue(active, folder);
      if (scopeIncludes(value) && !primaryCounts.has(value)) primaryCounts.set(value, 0);
    }
    const primaryOptions = [{ name: "全部", count: all.length }, ...[...primaryCounts.entries()].sort((a, b) => b[1] - a[1]).map(([name, count]) => ({ name, count }))];
    const facetNames = [...new Set([...all.flatMap(a => Object.keys(a.facets || {})), randomFacet])].filter(name => name && name !== primary);
    const primaryScopedAssets = all.filter(asset => !primaryValue || (asset.facets?.[primary] || [asset.category]).includes(primaryValue));
    if (active === "hairstyle") delete libraryFacetFilters["发色"];
    const filterFacets = facetNames.filter(name => name !== "子目录" && !(active === "person" && name === "发型") && !(active === "pose" && name === "角度") && !(active === "hairstyle" && name === "发色"));
    const morePanel = $(".pw-more-filter-panel");
    morePanel.hidden = !moreFiltersOpen;
    morePanel.innerHTML = filterFacets.map(facet => {
      const counts = new Map();
      for (const asset of primaryScopedAssets) for (const value of asset.facets?.[facet] || []) counts.set(value, (counts.get(value) || 0) + 1);
      if (facet === randomFacet) for (const folder of galleryFolders[active] || []) {
        const value = folderValue(active, folder);
        const matchesPrimary = !primaryValue || value === primaryValue;
        if (matchesPrimary && scopeIncludes(value) && !counts.has(value)) counts.set(value, 0);
      }
      const selected = libraryFacetFilters[facet] || [];
      if (selected.length && !selected.some(value => counts.has(value))) delete libraryFacetFilters[facet];
      const activeValues = libraryFacetFilters[facet] || [];
      if (!counts.size) return "";
      return `<section class="pw-more-filter-group"><b>${escapeHTML(localized(facet))}</b><div><button data-more-facet="${escapeHTML(facet)}" data-more-value="" class="${activeValues.length ? "" : "active"}">${localized("全部")}</button>${[...counts.entries()].sort((a, b) => b[1] - a[1]).map(([value, count]) => `<button data-more-facet="${escapeHTML(facet)}" data-more-value="${escapeHTML(value)}" class="${activeValues.includes(value) ? "active" : ""}">${escapeHTML(localized(value))}<small>${count}</small></button>`).join("")}</div></section>`;
    }).join("");
    $(".pw-more-filters").classList.toggle("active", moreFiltersOpen || Object.values(libraryFacetFilters).some(values => values.length));
    const selectedSub = librarySubFilter ? JSON.parse(decodeURIComponent(librarySubFilter)) : null;
    const folderFacets = facetNames.filter(facet => ["文件夹", "子目录"].includes(facet));
    const subOptions = folderFacets.map(facet => {
      const counts = new Map();
      for (const asset of all) for (const value of asset.facets?.[facet] || []) counts.set(value, (counts.get(value) || 0) + 1);
      if (!counts.size) return "";
      return `<optgroup label="${escapeHTML(localized(facet))}">${[...counts.entries()].sort((a, b) => b[1] - a[1]).map(([name, count]) => `<option value="${encodeURIComponent(JSON.stringify([facet, name]))}">${escapeHTML(localized(name))} (${count})</option>`).join("")}</optgroup>`;
    }).join("");
    const favoriteCount = all.filter(asset => isFavorite(asset.path)).length;
    $(".pw-filter-row").innerHTML = `<div class="pw-primary-categories">${primaryOptions.map(option => `<button data-filter-primary="${escapeHTML(option.name === "全部" ? "" : option.name)}" class="${(libraryFilters[primary] || "") === (option.name === "全部" ? "" : option.name) ? "active" : ""}">${escapeHTML(localized(option.name))}<small>${option.count}</small></button>`).join("")}<button data-filter-favorites="true" class="${libraryFavoritesOnly ? "active" : ""}">${localized("收藏")}<small>${favoriteCount}</small></button></div><div class="pw-subcategory-picker">${folderFacets.length ? `<label>${localized("文件夹")}<select class="pw-subcategory-select"><option value="">${localized("全部")}</option>${subOptions}</select></label>` : ""}<button class="pw-add-folder" type="button">＋ 添加文件夹</button><label class="pw-add-assets">＋ 添加素材<input class="pw-add-assets-input" type="file" accept="image/*" multiple hidden></label></div>`;
    const subSelect = $(".pw-subcategory-select");
    if (selectedSub && subSelect) subSelect.value = encodeURIComponent(JSON.stringify(selectedSub));
    const query = $(".pw-library-search").value.trim().toLowerCase();
    const filtered = all.filter(a => (!libraryFavoritesOnly || isFavorite(a.path)) && (!primaryValue || (a.facets?.[primary] || [a.category]).includes(primaryValue)) && (!selectedSub || (a.facets?.[selectedSub[0]] || []).includes(selectedSub[1])) && Object.entries(libraryFacetFilters).every(([facet, selected]) => !selected.length || selected.some(value => (a.facets?.[facet] || []).includes(value))) && (active !== "pose" || !poseAngleFilter || poseAngleFilter === "全部" || a.views?.some(view => view.angle === poseAngleFilter)) && (!query || `${a.name} ${a.nameEn || ""} ${a.category} ${a.description || ""} ${a.keywords || ""} ${Object.values(a.facets || {}).flat().join(" ")} ${a.path}`.toLowerCase().includes(query)));
    const scopedItems = filtered.filter(a =>
      (active !== "hairstyle" || primaryValue !== "二次元" || hairColorFilter === "全部" || a.views?.some(view => view.angle === hairColorFilter)) &&
      (active !== "clothing" || primaryValue !== "汉服" || hanfuViewFilter === "全部" || a.views?.some(view => view.angle === hanfuViewFilter))
    );
    const randomPaths = [];
    for (const asset of scopedItems) {
      const viewFilter = active === "pose" ? poseAngleFilter
        : active === "hairstyle" && primaryValue === "二次元" ? hairColorFilter
        : active === "clothing" && primaryValue === "汉服" ? hanfuViewFilter : "";
      if (asset.views?.length && viewFilter) {
        const matchingViews = viewFilter === "全部" && active === "clothing" && primaryValue === "汉服"
          ? [asset.views.find(view => view.path === asset.currentView) || asset.views[0]]
          : viewFilter === "全部" ? asset.views : asset.views.filter(view => view.angle === viewFilter);
        randomPaths.push(...matchingViews.map(view => view.path));
      } else randomPaths.push(asset.path);
    }
    libraryScopes[active] = {
      primary: primaryValue,
      facets: Object.fromEntries(Object.entries(libraryFacetFilters).filter(([, values]) => values.length).map(([facet, values]) => [facet, [...values]])),
      sub: selectedSub,
      favoritesOnly: libraryFavoritesOnly,
      query: $(".pw-library-search").value.trim(),
    };
    primarySelections[active] = primaryValue;
    libraryRandomPaths[active] = [...new Set(randomPaths)];
    persist();
    $(".pw-count").textContent = `共 ${scopedItems.length} 项`;
    const limit = (libraryPage + 1) * 60;
    $(".pw-library-grid").innerHTML = scopedItems.slice(0, limit).map(a => assetCardMarkup(a, active)).join("") || "<p class='pw-empty'>该分类暂无素材。</p>";
    $(".pw-library-more").hidden = scopedItems.length <= limit;
  }
  function focusTargetInLibrary() {
    const found = (assets[active] || []).find(item => item.path === focusPath);
    if (found && slots[active]?.path !== found.path) { slots[active] = selectAsset(found, active); focusedLane = active; renderCards(); persist(); }
    libraryFilters = {}; libraryFacetFilters = {}; librarySubFilter = ""; moreFiltersOpen = false;
    $(".pw-library-search").value = "";
    const foundIndex = found ? (assets[active] || []).findIndex(item => item.path === found.path) : -1;
    libraryPage = foundIndex >= 0 ? Math.floor(foundIndex / 60) : 0;
    renderLibrary();
    let card = [...$(".pw-library-grid").querySelectorAll("[data-library-path]")].find(el => el.dataset.libraryPath === focusPath);
    if (!found) {
      const name = focusPath.split(/[\\/]/).pop() || "正在定位素材…";
      const url = `/posewear/asset?${new URLSearchParams({ path: focusPath })}`;
      $(".pw-count").textContent = "正在定位素材…";
      $(".pw-library-grid").innerHTML = `<button class="pw-library-card selected" data-library-path="${focusPath.replaceAll('"', '&quot;')}"><img src="${url}"><b>${name}</b><span>正在载入分类并定位…</span></button>`;
    }
    card?.scrollIntoView({ block: "center", behavior: "smooth" });
  }
  function readPresets() {
    try { const value = JSON.parse(localStorage.getItem(presetStorageKey) || "[]"); return Array.isArray(value) ? value : []; }
    catch { return []; }
  }
  function writePresets(values) { try { localStorage.setItem(presetStorageKey, JSON.stringify(values)); } catch {} }
  function renderPresets() {
    const saved = readPresets();
    $(".pw-preset-count").textContent = `${saved.length} 个组合`;
    $(".pw-preset-list").innerHTML = saved.map(p => {
      const images = CATS.filter(([id]) => p.selection?.[id]).map(([id, label]) => `<div><img src="${p.selection[id].previewUrl || p.selection[id].url}" alt=""><small>${label}</small></div>`).join("");
      return `<article class="pw-preset" data-preset="${p.id}"><div class="pw-preset-info"><b>${p.name}</b><small>${new Date(p.updatedAt || p.createdAt).toLocaleString()} · ${CATS.filter(([id]) => p.selection?.[id]).length} 类素材</small><div class="pw-preset-images">${images || "<span>空组合</span>"}</div></div><div class="pw-preset-actions"><button data-load-preset="${p.id}">载入</button><button data-rename-preset="${p.id}">改名</button><button data-delete-preset="${p.id}">删除</button></div></article>`;
    }).join("") || "<p class='pw-empty'>还没有收藏组合。先在工作台选好素材，再点“收藏组合”。</p>";
  }
  function renderFavorites() {
    const saved = readFavorites();
    favoritesList.innerHTML = saved.map(item => assetCardMarkup(item, item.lane || "clothing")).join("") || "<p class='pw-empty'>还没有收藏素材。到素材库悬停卡片并点爱心即可收藏。</p>";
  }
  function setMyView(view) {
    myTabs.querySelectorAll("button").forEach(button => button.classList.toggle("active", button.dataset.myView === view));
    $(".pw-preset-list").hidden = view !== "presets";
    favoritesList.hidden = view !== "favorites";
    if (view === "favorites") renderFavorites(); else renderPresets();
  }
  function syncFavoriteCopies(asset) {
    writeFavorites(readFavorites().map(item => item.path === asset.path ? { ...item, description: asset.description, keywords: asset.keywords } : item));
    renderFavorites();
  }
  function applyAsset(asset, lane, returnToStudio = false) {
    slots[lane] = selectAsset(asset, lane); focusedLane = lane;
    renderCards(); renderItems(); persist();
    if (returnToStudio) { library.hidden = true; my.hidden = true; workbench.hidden = false; setNavTab("studio"); }
  }
  function paletteFromImage(image) {
    try {
      const canvas = document.createElement("canvas"), size = 56;
      canvas.width = size; canvas.height = size;
      const context = canvas.getContext("2d", { willReadFrequently: true });
      context.drawImage(image, 0, 0, size, size);
      const pixels = context.getImageData(0, 0, size, size).data, bins = new Map();
      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i + 3] < 100) continue;
        const r = pixels[i] >> 4, g = pixels[i + 1] >> 4, b = pixels[i + 2] >> 4;
        const key = `${r},${g},${b}`; bins.set(key, (bins.get(key) || 0) + 1);
      }
      const colors = [...bins.entries()].sort((a, b) => b[1] - a[1]).map(([key]) => key.split(",").map(v => Number(v) * 16 + 8));
      const chosen = [];
      for (const color of colors) {
        if (chosen.every(other => Math.abs(color[0] - other[0]) + Math.abs(color[1] - other[1]) + Math.abs(color[2] - other[2]) > 55)) chosen.push(color);
        if (chosen.length === 5) break;
      }
      return chosen.map(rgb => `#${rgb.map(v => Math.max(0, Math.min(255, v)).toString(16).padStart(2, "0")).join("").toUpperCase()}`);
    } catch { return []; }
  }
  async function openAssetDetail(asset, lane = active, viewPath = null) {
    const previousDetail = root.querySelector(".pw-detail-overlay");
    const returnView = previousDetail?.__returnView || {
      libraryHidden: library.hidden, workbenchHidden: workbench.hidden, myHidden: my.hidden,
      tab: root.querySelector("header nav button.active")?.dataset.tab || "assets",
    };
    previousDetail?.remove();
    const overlay = document.createElement("section"); overlay.className = "pw-detail-overlay";
    overlay.__returnView = returnView;
    const laneLabel = CATS.find(([id]) => id === lane)?.[1] || lane;
    // Resolve which view this detail is for: an explicit viewPath (clicking a
    // specific thumbnail) wins, then the asset's currentView, then the first.
    const detailView = asset.views?.find(view => view.path === (viewPath || asset.currentView))
      || asset.views?.[0] || null;
    const detailPath = detailView?.path || asset.path;
    const fullImageUrl = `/posewear/asset?${new URLSearchParams({ path: detailPath })}`;
    const sourceLink = asset.sourceUrl ? ` · <a href="${escapeHTML(asset.sourceUrl)}" target="_blank" rel="noopener noreferrer">源站</a>` : "";
    const detailViewStrip = asset.views?.length > 1 ? `<div class="pw-detail-view-strip">${asset.views.map(view => `<button type="button" data-detail-view="${escapeHTML(view.path)}" class="${view.path === detailPath ? "active" : ""}" title="${escapeHTML(localized(view.angle || ""))}"><img loading="lazy" src="${escapeHTML(view.thumb || view.url || "")}"><small>${escapeHTML(localized(view.angle || "视角"))}</small></button>`).join("")}</div>` : "";
    overlay.innerHTML = `<div class="pw-detail-image"><button class="pw-detail-image-close" type="button" aria-label="关闭素材详情并返回素材库">×</button><div class="pw-detail-stage"><img src="${escapeHTML(fullImageUrl)}" alt="${escapeHTML(assetDisplayName(asset))}"></div><div class="pw-detail-guides" hidden><i></i><i></i></div><div class="pw-detail-nav"><button data-detail-prev type="button" title="上一个素材">‹</button><button data-detail-next type="button" title="下一个素材">›</button><button data-detail-up type="button" title="上一个分类">⌃</button><button data-detail-down type="button" title="下一个分类">⌄</button></div><div class="pw-detail-view-tools"><button data-detail-zoom type="button">1×</button><button data-detail-mirror type="button">⇄ 镜像</button><button data-detail-guides type="button">▦ 参考线</button><button data-detail-gray type="button">◐ 灰度</button></div></div><aside class="pw-detail-info"><small class="pw-detail-eyebrow">${escapeHTML(laneLabel)} · 素材详情</small><h2>${escapeHTML(assetDisplayName(asset))}</h2><p class="pw-detail-category">${escapeHTML(localized(asset.category || "自定义素材"))} · ${escapeHTML(detailPath.split(/[\\/]/).pop() || "")}${sourceLink}</p>${detailViewStrip}<div class="pw-detail-size">正在读取素材信息…</div><section class="pw-detail-block"><div class="pw-detail-block-title"><b>提取配色</b><span>点击复制</span></div><div class="pw-detail-palette"></div></section><section class="pw-detail-block"><div class="pw-detail-block-title"><b>中文描述 / 关键词</b></div><textarea class="pw-detail-description-edit" placeholder="中文描述 / 关键词"></textarea></section><section class="pw-detail-block"><div class="pw-detail-block-title"><b>英文提示词 · PROMPT</b></div><textarea class="pw-detail-prompt-edit" placeholder="英文关键词 / Prompt"></textarea></section><button class="pw-detail-save-meta" type="button">保存描述和关键词</button><p class="pw-detail-raw"></p><section class="pw-detail-metadata"><b>素材元数据</b><dl></dl></section><div class="pw-detail-actions"><button class="pw-detail-use" type="button">使用此素材</button><button class="pw-detail-favorite" type="button">♡ 收藏</button><a href="${escapeHTML(fullImageUrl)}" download>下载原图</a></div><section class="pw-detail-similar"><b>相似推荐</b><div></div></section></aside></section>`;
    root.querySelector(".pw-dialog").append(overlay);
    overlay.tabIndex = 0; overlay.focus();
    const image = overlay.querySelector(".pw-detail-image img");
    const favoriteButton = overlay.querySelector(".pw-detail-favorite");
    let zoom = 1, mirrored = false, grayscale = false, panX = 0, panY = 0;
    const imageFrame = overlay.querySelector(".pw-detail-image"), imageStage = overlay.querySelector(".pw-detail-stage");
    imageFrame.title = "拖动或滚动条平移 · 普通滚轮滚动画面 · Ctrl/Shift+滚轮缩放";
    const panBounds = () => {
      const width = imageFrame.clientWidth, height = imageFrame.clientHeight;
      const fit = image.naturalWidth && image.naturalHeight ? Math.min(width / image.naturalWidth, height / image.naturalHeight) : 1;
      const contentWidth = image.naturalWidth * fit, contentHeight = image.naturalHeight * fit;
      // Leave a small, intentional movement range at fit size too. Beyond fit,
      // the bounds follow the actual contained image, not the full img element.
      return {
        x: Math.max(width * 0.2, (contentWidth * zoom - width) / 2),
        // Extra vertical travel clears the floating bottom toolbar and lets the
        // image's true edge move fully into view when zoomed.
        y: Math.max(height * 0.3, (contentHeight * zoom - height) / 2 + height * 0.25),
      };
    };
    const updateView = () => {
      const bounds = panBounds();
      panX = Math.max(-bounds.x, Math.min(bounds.x, panX)); panY = Math.max(-bounds.y, Math.min(bounds.y, panY));
      image.style.transform = `translate(${panX}px, ${panY}px) ${mirrored ? "scaleX(-1) " : ""}scale(${zoom})`;
      image.style.filter = grayscale ? "grayscale(1)" : "none";
      overlay.querySelector("[data-detail-zoom]").textContent = `${zoom}×`;
      overlay.querySelector("[data-detail-mirror]").classList.toggle("active", mirrored);
      overlay.querySelector("[data-detail-guides]").classList.toggle("active", !overlay.querySelector(".pw-detail-guides").hidden);
      overlay.querySelector("[data-detail-gray]").classList.toggle("active", grayscale);
    };
    image.draggable = false;
    imageFrame.addEventListener("pointerdown", event => {
      if (event.button !== 0 || event.target.closest("button")) return;
      imageFrame.setPointerCapture(event.pointerId); image.classList.add("is-panning");
      imageFrame.dataset.panStartX = String(event.clientX - panX); imageFrame.dataset.panStartY = String(event.clientY - panY);
      event.preventDefault();
    });
    imageFrame.addEventListener("pointermove", event => {
      if (!imageFrame.hasPointerCapture(event.pointerId)) return;
      panX = event.clientX - Number(imageFrame.dataset.panStartX); panY = event.clientY - Number(imageFrame.dataset.panStartY); updateView();
    });
    const stopPan = event => { if (imageFrame.hasPointerCapture(event.pointerId)) imageFrame.releasePointerCapture(event.pointerId); image.classList.remove("is-panning"); };
    imageFrame.addEventListener("pointerup", stopPan); imageFrame.addEventListener("pointercancel", stopPan);
    const zoomAt = (nextZoom, clientX = imageFrame.getBoundingClientRect().left + imageFrame.clientWidth / 2, clientY = imageFrame.getBoundingClientRect().top + imageFrame.clientHeight / 2) => {
      nextZoom = Math.max(1, Math.min(4, nextZoom));
      const rect = imageFrame.getBoundingClientRect();
      const localX = (clientX - rect.left - rect.width / 2 - panX) / zoom;
      const localY = (clientY - rect.top - rect.height / 2 - panY) / zoom;
      panX = clientX - rect.left - rect.width / 2 - localX * nextZoom;
      panY = clientY - rect.top - rect.height / 2 - localY * nextZoom;
      zoom = nextZoom; updateView();
    };
    imageFrame.addEventListener("wheel", event => {
      if (!event.ctrlKey && !event.shiftKey) return;
      event.preventDefault(); zoomAt(zoom + (event.deltaY < 0 ? 0.2 : -0.2), event.clientX, event.clientY);
    }, { passive: false });
    const paintFavorite = () => { favoriteButton.textContent = isFavorite(asset.path) ? "♥ 已收藏" : "♡ 收藏"; favoriteButton.classList.toggle("is-favorite", isFavorite(asset.path)); };
    paintFavorite();
    const closeDetail = event => {
      event?.preventDefault(); event?.stopPropagation(); event?.stopImmediatePropagation();
      overlay.remove();
      library.hidden = returnView.libraryHidden;
      workbench.hidden = returnView.workbenchHidden;
      my.hidden = returnView.myHidden;
      setNavTab(returnView.tab);
    };
    const detailCloseButton = overlay.querySelector(".pw-detail-image-close");
    detailCloseButton.addEventListener("pointerdown", event => { event.stopPropagation(); }, true);
    detailCloseButton.addEventListener("click", closeDetail, true);
    overlay.addEventListener("click", event => { if (event.target === overlay) closeDetail(event); });
    overlay.addEventListener("keydown", event => { if (event.key === "Escape") closeDetail(event); });
    favoriteButton.onclick = () => { favoriteAsset(asset, lane); paintFavorite(); };
    overlay.querySelector(".pw-detail-use").onclick = () => { if (detailPath) asset.currentView = detailPath; applyAsset(asset, lane); closeDetail(); };
    const detailStrip = overlay.querySelector(".pw-detail-view-strip");
    if (detailStrip) detailStrip.addEventListener("click", e => {
      const button = e.target.closest("[data-detail-view]"); if (!button) return;
      e.preventDefault(); e.stopPropagation();
      const nextPath = button.dataset.detailView;
      if (nextPath !== detailPath) void openAssetDetail(asset, lane, nextPath);
    });
    overlay.querySelector("[data-detail-zoom]").onclick = () => { zoomAt(zoom >= 4 ? 1 : Math.min(4, zoom + 1)); if (zoom === 1) panX = panY = 0; updateView(); };
    overlay.querySelector("[data-detail-mirror]").onclick = () => { mirrored = !mirrored; updateView(); };
    overlay.querySelector("[data-detail-guides]").onclick = () => { const guides = overlay.querySelector(".pw-detail-guides"); guides.hidden = !guides.hidden; updateView(); };
    overlay.querySelector("[data-detail-gray]").onclick = () => { grayscale = !grayscale; updateView(); };
    const currentItems = assets[lane] || [];
    const showSibling = (offset, categoryDirection = 0) => {
      if (!currentItems.length) return;
      if (categoryDirection) {
        const categories = [...new Set(currentItems.map(item => item.category || "未分类"))];
        const index = categories.indexOf(asset.category || "未分类");
        const category = categories[(Math.max(0, index) + categoryDirection + categories.length) % categories.length];
        const next = currentItems.find(item => (item.category || "未分类") === category);
        if (next) void openAssetDetail(next, lane);
      } else {
        const pool = asset.category ? currentItems.filter(item => item.category === asset.category) : currentItems;
        const index = pool.findIndex(item => item.path === asset.path);
        const next = pool[(index + offset + pool.length) % pool.length];
        if (next) void openAssetDetail(next, lane);
      }
    };
    overlay.querySelector("[data-detail-prev]").onclick = () => showSibling(-1);
    overlay.querySelector("[data-detail-next]").onclick = () => showSibling(1);
    overlay.querySelector("[data-detail-up]").onclick = () => showSibling(0, -1);
    overlay.querySelector("[data-detail-down]").onclick = () => showSibling(0, 1);
    overlay.addEventListener("keydown", e => { const keys = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }; const command = keys[e.key]; if (!command) return; e.preventDefault(); showSibling(command[0], command[1]); });
    overlay.querySelector(".pw-detail-similar div").innerHTML = currentItems.filter(item => item.path !== asset.path && item.category === asset.category).slice(0, 8).map(item => `<button data-similar-path="${escapeHTML(item.path)}"><img src="${escapeHTML(item.url)}" alt="${escapeHTML(assetDisplayName(item))}"><small>${escapeHTML(assetDisplayName(item))}</small></button>`).join("");
    overlay.querySelector(".pw-detail-similar div").addEventListener("click", e => { const button = e.target.closest("[data-similar-path]"); const item = currentItems.find(value => value.path === button?.dataset.similarPath); if (item) void openAssetDetail(item, lane); });
    image.onload = () => {
      updateView();
      const size = overlay.querySelector(".pw-detail-size"); size.textContent = `${image.naturalWidth} × ${image.naturalHeight} px · ${detailPath.split(/[\\/]/).pop()}`;
      const colors = paletteFromImage(image);
      overlay.querySelector(".pw-detail-palette").innerHTML = colors.map(color => `<button data-color="${color}" title="点击复制 ${color}"><i style="background:${color}"></i><small>${color}</small></button>`).join("") || "<span>暂无配色</span>";
    };
    overlay.querySelector(".pw-detail-palette").addEventListener("click", e => { const color = e.target.closest("[data-color]")?.dataset.color; if (color) navigator.clipboard?.writeText(color); });
    try {
      const info = await (await fetch(`/posewear/asset-info?${new URLSearchParams({ lane, path: detailPath })}`)).json();
      const details = info.details || {};
      const english = info.keywords !== undefined ? info.keywords : (details["英文关键词"] || details.prompt || details.english_prompt || asset.keywords || "");
      const chinese = info.description !== undefined ? info.description : (details["描述"] || details["中文描述"] || details.description || asset.description || (details["关键词"] || []).join(" · ") || "");
      overlay.querySelector(".pw-detail-size").textContent = `${info.width || image.naturalWidth} × ${info.height || image.naturalHeight} px · ${detailPath.split(/[\\/]/).pop()}`;
      overlay.querySelector(".pw-detail-description-edit").value = chinese;
      overlay.querySelector(".pw-detail-prompt-edit").value = english;
      overlay.querySelector(".pw-detail-raw").textContent = "";
      const saveMetaButton = overlay.querySelector(".pw-detail-save-meta");
      saveMetaButton.onclick = async () => {
        const description = overlay.querySelector(".pw-detail-description-edit").value;
        const keywords = overlay.querySelector(".pw-detail-prompt-edit").value;
        saveMetaButton.disabled = true;
        try {
          const response = await fetch("/posewear/asset-info", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ lane, path: asset.path, description, keywords }) });
          if (!response.ok) throw new Error(await response.text());
          asset.description = description; asset.keywords = keywords;
          syncFavoriteCopies(asset); renderLibrary();
          saveMetaButton.textContent = language === "zh" ? "已保存关键词" : "Description and keywords saved";
          window.setTimeout(() => { if (saveMetaButton.isConnected) saveMetaButton.textContent = language === "zh" ? "保存描述和关键词" : "Save description and keywords"; }, 1600);
        } catch (error) { saveMetaButton.textContent = `${language === "zh" ? "保存失败" : "Could not save changes"}: ${error.message}`; }
        finally { saveMetaButton.disabled = false; }
      };
      const skip = new Set(["英文关键词", "关键词", "描述", "中文描述", "检索", "缩略图", "预览图", "原图", "thumb", "preview", "full"]);
      overlay.querySelector(".pw-detail-metadata dl").innerHTML = Object.entries(details).filter(([key, value]) => !skip.has(key) && value !== "" && value != null).map(([key, value]) => `<div><dt>${escapeHTML(localized(key))}</dt><dd>${escapeHTML(Array.isArray(value) ? value.map(localized).join(" · ") : typeof value === "object" ? JSON.stringify(value) : localized(value))}</dd></div>`).join("") || "<dd>没有更多元数据</dd>";
    } catch { overlay.querySelector(".pw-detail-size").textContent = `${image.naturalWidth || "—"} × ${image.naturalHeight || "—"} px · ${asset.path.split(/[\\/]/).pop()}`; }
  }
  function savePreset() {
    const name = window.prompt(language === "zh" ? "给这个素材组合起个名字：" : "Name this preset:", language === "zh" ? "我的组合" : "My preset");
    if (name === null) return;
    const selected = Object.fromEntries(Object.entries(slots).filter(([, v]) => v));
    selected.__cropPresets = { ...cropPresets };
    selected.__randomFlags = Object.fromEntries(CATS.map(([id]) => [id, !!widget(`random_${id}`)?.value]));
    selected.__randomCategories = { ...randomCategories };
    selected.__libraryScopes = { ...libraryScopes };
    selected.__randomPaths = { ...libraryRandomPaths };
    selected.__hanfuCardViews = { ...hanfuCardViews };
    selected.__randomPrimary = { ...primarySelections };
    selected.__poseAngleFilter = poseAngleFilter;
    selected.__hairColorFilter = hairColorFilter;
    selected.__hanfuViewFilter = hanfuViewFilter;
    const saved = readPresets(), now = new Date().toISOString();
    saved.unshift({ id: globalThis.crypto?.randomUUID?.() || String(Date.now()), name: name.trim() || "未命名组合", createdAt: now, updatedAt: now, selection: selected });
    writePresets(saved); renderPresets();
  }
  function openRandomCategoryDialog() {
    const categories = categoryCounts(active).map(([name]) => name);
    const choices = [...categories, "收藏"];
    const saved = randomCategories[active];
    const checked = new Set(Array.isArray(saved) && !saved.includes("*") ? saved : choices);
    const modal = document.createElement("div"); modal.className = "pw-random-overlay";
    modal.innerHTML = `<section class="pw-random-dialog"><h2>选择随机包含的分类</h2><label class="pw-random-all"><input type="checkbox"><b>全部</b></label><div class="pw-random-options"></div></section>`;
    root.append(modal);
    const options = modal.querySelector(".pw-random-options"), allBox = modal.querySelector(".pw-random-all input");
    const syncAll = () => {
      allBox.checked = choices.length > 0 && choices.every(value => checked.has(value));
      allBox.indeterminate = checked.size > 0 && !allBox.checked;
    };
    const draw = () => {
      options.innerHTML = choices.map(name => `<label class="pw-random-option"><input type="checkbox" data-random-category="${name.replaceAll('"', '&quot;')}" ${checked.has(name) ? "checked" : ""}><span>${escapeHTML(localized(name))}${name === "收藏" ? ` (${(assets[active] || []).filter(asset => isFavorite(asset.path)).length})` : ""}</span></label>`).join("") || `<p>${localized("当前分类没有可筛选的目录。")}</p>`;
      syncAll();
    };
    const save = () => { randomCategories[active] = choices.length > 0 && choices.every(value => checked.has(value)) ? ["*"] : [...checked]; persist(); if (!library.hidden) renderLibrary(); };
    draw();
    allBox.addEventListener("change", () => {
      checked.clear(); if (allBox.checked) choices.forEach(x => checked.add(x));
      options.querySelectorAll("[data-random-category]").forEach(input => { input.checked = checked.has(input.dataset.randomCategory); });
      syncAll(); save();
    });
    options.addEventListener("change", e => {
      const input = e.target.closest("[data-random-category]"); if (!input) return;
      if (input.checked) checked.add(input.dataset.randomCategory); else checked.delete(input.dataset.randomCategory);
      syncAll(); save();
    });
    const close = () => { modal.remove(); if (!library.hidden) renderLibrary(); };
    modal.addEventListener("click", e => { if (e.target === modal) close(); });
    modal.addEventListener("keydown", e => { if (e.key === "Escape") close(); });
    modal.tabIndex = -1; modal.focus();
  }
  async function openAssetRootDialog() {
    let info;
    try {
      info = await (await fetch("/posewear/asset-root")).json();
    } catch (error) {
      info = { path: "", default: "", dirs: {}, error: String(error) };
    }
    const dirNames = {
      portrait: "人像", costume: "服装", pose: "姿势", hair: "发型",
      Scene: "场景", other: "其它素材", thumbs: "缩略图缓存", _metadata: "数据索引",
    };
    const renderDirs = state => Object.entries(dirNames).map(([key, label]) => {
      const ok = Boolean(state.dirs?.[key]);
      return `<span class="pw-root-dir ${ok ? "ok" : "missing"}">${ok ? "✓" : "✗"} ${escapeHTML(label)}</span>`;
    }).join("");
    const modal = document.createElement("div");
    modal.className = "pw-random-overlay";
    modal.innerHTML = `<section class="pw-root-dialog">
      <h2>${localized("素材识别路径")}</h2>
      <p class="pw-root-hint">${localized("素材目录需包含 portrait / costume / pose / hair / Scene / other / thumbs / _metadata 子文件夹，结构与下载的素材包一致。")}</p>
      <label class="pw-root-label">${localized("当前路径")}<input class="pw-root-input" spellcheck="false" value="${escapeHTML(info.path || "")}"></label>
      <div class="pw-root-dirs">${renderDirs(info)}</div>
      <p class="pw-root-status" hidden></p>
      <div class="pw-root-actions">
        <button class="pw-root-reset">${localized("恢复默认路径")}</button>
        <button class="pw-root-save">${localized("保存并刷新")}</button>
        <button class="pw-root-cancel">${localized("取消")}</button>
      </div>
      <p class="pw-root-default">${localized("默认")}: ${escapeHTML(info.default || "")}</p>
    </section>`;
    root.append(modal);
    const input = modal.querySelector(".pw-root-input");
    const dirs = modal.querySelector(".pw-root-dirs");
    const status = modal.querySelector(".pw-root-status");
    const showStatus = (message, ok) => {
      status.hidden = false;
      status.textContent = message;
      status.className = `pw-root-status ${ok ? "ok" : "error"}`;
    };
    const applyInfo = data => {
      input.value = data.path || "";
      dirs.innerHTML = renderDirs(data);
    };
    const close = () => { modal.remove(); if (!library.hidden) renderLibrary(); };
    modal.querySelector(".pw-root-cancel").addEventListener("click", close);
    modal.addEventListener("click", e => { if (e.target === modal) close(); });
    modal.addEventListener("keydown", e => { if (e.key === "Escape") close(); });
    modal.querySelector(".pw-root-save").addEventListener("click", async () => {
      const value = input.value.trim();
      if (!value) return showStatus(localized("路径不能为空。"), false);
      try {
        const response = await fetch("/posewear/asset-root", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ path: value }),
        });
        const data = await response.json();
        if (!response.ok || !data.ok) {
          showStatus(data.error || localized("保存失败。"), false);
          if (data.dirs) dirs.innerHTML = renderDirs(data);
          return;
        }
        galleryCache = null;
        applyInfo(data);
        showStatus(localized("已保存，素材库已刷新。"), true);
        if (!library.hidden) renderLibrary();
      } catch (error) {
        showStatus(String(error), false);
      }
    });
    modal.querySelector(".pw-root-reset").addEventListener("click", async () => {
      try {
        const response = await fetch("/posewear/asset-root", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "reset" }),
        });
        const data = await response.json();
        if (!response.ok || !data.ok) return showStatus(data.error || localized("恢复默认失败。"), false);
        galleryCache = null;
        applyInfo(data);
        showStatus(localized("已恢复默认路径。"), true);
        if (!library.hidden) renderLibrary();
      } catch (error) {
        showStatus(String(error), false);
      }
    });
    modal.tabIndex = -1;
    modal.focus();
  }

  function loadPreset(id) {
    const preset = readPresets().find(p => p.id === id); if (!preset) return;
    for (const [lane] of CATS) slots[lane] = preset.selection?.[lane] || null;
    poseAngleFilter = String(preset.selection?.__poseAngleFilter || "正面");
    for (const lane of Object.keys(cropPresets)) delete cropPresets[lane];
    Object.assign(cropPresets, preset.selection?.__cropPresets || {});
    for (const lane of Object.keys(randomCategories)) delete randomCategories[lane];
    Object.assign(randomCategories, preset.selection?.__randomCategories || {});
    for (const lane of Object.keys(libraryScopes)) delete libraryScopes[lane];
    Object.assign(libraryScopes, preset.selection?.__libraryScopes || {});
    for (const lane of Object.keys(libraryRandomPaths)) delete libraryRandomPaths[lane];
    Object.assign(libraryRandomPaths, preset.selection?.__randomPaths || {});
    for (const path of Object.keys(hanfuCardViews)) delete hanfuCardViews[path];
    Object.assign(hanfuCardViews, preset.selection?.__hanfuCardViews || {});
    for (const asset of assets.clothing || []) {
      const savedView = hanfuCardViews[asset.path];
      if (asset.category === "汉服" && asset.views?.some(view => view.path === savedView)) asset.currentView = savedView;
    }
    for (const lane of Object.keys(primarySelections)) delete primarySelections[lane];
    Object.assign(primarySelections, preset.selection?.__randomPrimary || {});
    hairColorFilter = String(preset.selection?.__hairColorFilter || "棕发");
    hanfuViewFilter = String(preset.selection?.__hanfuViewFilter || "正面");
    for (const [lane] of CATS) { const w = widget(`random_${lane}`); if (w) w.value = !!preset.selection?.__randomFlags?.[lane]; }
    focusedLane = CATS.find(([lane]) => slots[lane])?.[0] || "";
    renderCards(); renderItems(); persist(); my.hidden = true; workbench.hidden = false;
    root.querySelectorAll("header nav button").forEach(b => b.classList.toggle("active", b.dataset.tab === "studio"));
    renderNodePreview(node);
  }
  async function refreshLane(lane = active) {
    try {
      const data = await (await fetch(`/posewear/assets?lane=${encodeURIComponent(lane)}`)).json();
      if (data.translations && typeof data.translations === "object") {
        Object.assign(ZH_EN, data.translations);
        for (const [zh, en] of Object.entries(data.translations)) if (!(en in EN_ZH)) EN_ZH[en] = zh;
        localizeUI();
        if (!library.hidden) renderLibrary();
      }
      const incoming = data.assets?.[lane] || [];
      const incomingFolders = data.folders?.[lane] || [];
      const incomingFolderLocations = data.folderLocations?.[lane] || {};
      const previousViews = new Map((assets[lane] || []).map(asset => [asset.path, asset.currentView]));
      for (const asset of incoming) if (previousViews.has(asset.path)) asset.currentView = previousViews.get(asset.path);
      if (lane === "clothing") for (const asset of incoming) if (asset.category === "汉服" && asset.views?.length) {
        const savedView = hanfuCardViews[asset.path] || previousViews.get(asset.path);
        if (savedView && asset.views.some(view => view.path === savedView)) asset.currentView = savedView;
      }
      if (lane === "hairstyle" || lane === "clothing") for (const asset of incoming) if (!asset.currentView && asset.views?.length) {
        const target = lane === "hairstyle" ? (hairColorFilter === "全部" ? "棕发" : hairColorFilter) : asset.category === "汉服" ? (hanfuViewFilter === "全部" ? "正面" : hanfuViewFilter) : "";
        asset.currentView = asset.views.find(view => view.angle === target)?.path || asset.views[0].path;
      }
      if (lane === "pose") for (const asset of incoming) if (!asset.currentView) {
        const targetAngle = poseAngleFilter === "全部" ? "正面" : poseAngleFilter;
        asset.currentView = asset.views?.find(view => view.angle === targetAngle)?.path || asset.views?.[0]?.path;
      }
      const signature = value => JSON.stringify((value || []).map(a => [a.path, a.category, a.facets, a.description, a.keywords]));
      if (Object.hasOwn(assets, lane) && signature(assets[lane]) === signature(incoming) && JSON.stringify(galleryFolders[lane] || []) === JSON.stringify(incomingFolders) && JSON.stringify(galleryFolderLocations[lane] || {}) === JSON.stringify(incomingFolderLocations)) return;
      assets[lane] = incoming;
      galleryFolders[lane] = incomingFolders;
      galleryFolderLocations[lane] = incomingFolderLocations;
      galleryCache ||= {}; galleryCache[lane] = incoming;
      if (lane === "pose" && normalizeLegacyPoseSelection()) { renderCards(); persist(); }
      renderCategoryMenu();
      if (!workbench.hidden && library.hidden && my.hidden && lane === active) renderItems();
      if (!library.hidden && lane === active) {
        const primary = primaryFacet(lane), currentPrimary = libraryFilters[primary];
        if (currentPrimary && !incoming.some(a => (a.facets?.[primary] || [a.category]).includes(currentPrimary))) delete libraryFilters[primary];
        if (librarySubFilter) {
          try { const [facet, value] = JSON.parse(decodeURIComponent(librarySubFilter)); if (!incoming.some(a => (a.facets?.[facet] || []).includes(value))) librarySubFilter = ""; } catch { librarySubFilter = ""; }
        }
        renderLibrary();
      }
    } catch {}
  }
  async function createLibraryFolder() {
    const name = prompt(language === "zh" ? "新文件夹名称" : "New folder name");
    if (!name?.trim()) return;
    let created = false;
    try {
      const response = await fetch(`/posewear/folder/${active}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: name.trim() }) });
      const data = await response.json(); if (!response.ok) throw new Error(data.message || data.error || "folder creation failed");
      created = true;
      assets[active] = data.assets || []; if (galleryCache) galleryCache[active] = assets[active];
      galleryFolders[active] = data.folders || [...new Set([...(galleryFolders[active] || []), name.trim()])];
      galleryFolderLocations[active] = data.folderLocations || { ...(galleryFolderLocations[active] || {}), [name.trim()]: "gallery-root" };
      const value = folderValue(active, name.trim()), subfacet = firstSubFacet(active);
      libraryFilters[primaryFacet(active)] = value; primarySelections[active] = value; libraryFacetFilters[subfacet] = [value];
      uploadFolders[active] = name.trim();
      uploadLocations[active] = "gallery-root";
      librarySubFilter = "";
      const scope = randomCategories[active]; if (Array.isArray(scope) && !scope.includes("*") && !scope.includes(value)) randomCategories[active] = [...scope, value];
      libraryPage = 0; renderLibrary(); persist();
    } catch (error) {
      if (!created) alert((language === "zh" ? "创建文件夹失败：" : "Could not create folder: ") + error);
      else { console.error("文件夹已创建，但界面刷新失败", error); void refreshLane(active); }
    }
  }
  async function uploadLibraryFiles(fileList) {
    const files = [...(fileList || [])].filter(file => /\.(png|jpe?g|webp|bmp)$/i.test(file.name));
    if (!files.length) return;
    let folder = "我的", location = "custom";
    try {
      if (librarySubFilter) {
        const [facet, value] = JSON.parse(decodeURIComponent(librarySubFilter));
        if (facet === "文件夹" || facet === "子目录") {
          folder = value;
          if ((galleryFolders[active] || []).includes(value)) location = galleryFolderLocations[active]?.[value] || "gallery-custom";
        }
      } else if (uploadFolders[active]) { folder = uploadFolders[active]; location = uploadLocations[active] || "gallery-custom"; }
      else {
        const selected = libraryFilters[primaryFacet(active)];
        const localFolder = (galleryFolders[active] || []).find(name => folderValue(active, name) === selected);
        if (localFolder) { folder = localFolder; location = galleryFolderLocations[active]?.[localFolder] || "gallery-custom"; }
      }
    } catch {}
    const form = new FormData(); for (const file of files) form.append("images", file, file.name);
    try {
      const response = await fetch(`/posewear/upload/${active}?folder=${encodeURIComponent(folder)}&location=${location}`, { method: "POST", body: form });
      const data = await response.json(); if (!response.ok) throw new Error(data.error || data.message || "upload failed");
      assets[active] = data.assets || [];
      if (galleryCache) galleryCache[active] = assets[active];
      if (data.folders) galleryFolders[active] = data.folders;
      if (data.folderLocations) galleryFolderLocations[active] = data.folderLocations;
      focusPath = data.uploaded_paths?.[0] || "";
      libraryFilters = {};
      if (location === "gallery-root" || location === "gallery-custom") {
        const value = folderValue(active, folder); libraryFilters[primaryFacet(active)] = value; primarySelections[active] = value; libraryFacetFilters[firstSubFacet(active)] = [value];
      } else {
        const folderFacet = folder.includes("/") ? "子目录" : "文件夹";
        librarySubFilter = encodeURIComponent(JSON.stringify([folderFacet, folder]));
      }
      libraryPage = 0;
      const uploadedName = focusPath.split(/[\\/]/).pop() || "";
      $(".pw-library-search").value = uploadedName.replace(/\.[^.]+$/, "");
      renderLibrary();
      [...$(".pw-library-grid").querySelectorAll("[data-library-path]")].find(card => card.dataset.libraryPath === focusPath)?.scrollIntoView({ block: "center", behavior: "smooth" });
    } catch (error) { alert((language === "zh" ? "添加素材失败：" : "Could not add assets: ") + error); }
  }
  tabs.addEventListener("click", e => { const button = e.target.closest("[data-cat]"); if (button) { active = button.dataset.cat; renderItems(); void refreshLane(active); } });
  items.addEventListener("click", e => {
    const button = e.target.closest("[data-path]"); if (!button) return;
    const item = (assets[active] || []).find(a => a.path === button.dataset.path); if (!item) return;
    if (slots[active]?.path !== item.path) slots[active] = selectAsset(item, active);
    focusedLane = active; items.querySelectorAll(".pw-item").forEach(b => b.classList.toggle("selected", b === button)); renderCards(); persist();
  });
  items.addEventListener("dblclick", e => {
    const button = e.target.closest("[data-path]"); if (!button) return;
    const item = slots[active]; if (item) openCropEditor(item, () => { renderCards(); renderItems(); persist(); });
  });
  $(".pw-search").addEventListener("input", () => { page = 0; drawItems(); });
  $(".pw-more").addEventListener("click", () => { page++; drawItems(); });
  $(".pw-library-toggle").addEventListener("click", () => {
    menu.hidden = true; my.hidden = true; workbench.hidden = true; library.hidden = false;
    restoreLibraryScope(active); setNavTab("assets"); renderLibrary(); void refreshLane(active);
  });
  menu.addEventListener("click", e => {
    const button = e.target.closest("[data-open-cat]");
    if (button) openLibrary(button.dataset.openCat);
  });
  $(".pw-back").addEventListener("click", () => { replacingLane = ""; library.hidden = true; workbench.hidden = false; setNavTab("studio"); });
  $(".pw-filter-row").addEventListener("click", e => {
    if (e.target.closest(".pw-add-folder")) { void createLibraryFolder(); return; }
    if (e.target.closest("[data-filter-favorites]")) { libraryFavoritesOnly = !libraryFavoritesOnly; libraryPage = 0; renderLibrary(); return; }
    const button = e.target.closest("[data-filter-primary]"); if (!button) return;
    const value = button.dataset.filterPrimary;
    if (value) {
      libraryFilters[primaryFacet(active)] = value; primarySelections[active] = value;
      uploadFolders[active] = (galleryFolders[active] || []).find(name => folderValue(active, name) === value) || "";
      uploadLocations[active] = uploadFolders[active] ? (galleryFolderLocations[active]?.[uploadFolders[active]] || "gallery-custom") : "";
    } else { delete libraryFilters[primaryFacet(active)]; delete primarySelections[active]; uploadFolders[active] = ""; uploadLocations[active] = ""; }
    libraryPage = 0; renderLibrary(); persist();
  });
  $(".pw-filter-row").addEventListener("change", e => {
    if (!e.target.matches(".pw-subcategory-select")) return;
    librarySubFilter = e.target.value; libraryPage = 0; renderLibrary();
  });
  poseAngleRow.addEventListener("click", e => {
    const button = e.target.closest("[data-pose-angle]"); if (!button) return;
    poseAngleFilter = button.dataset.poseAngle;
    const targetAngle = poseAngleFilter === "全部" ? "正面" : poseAngleFilter;
    for (const asset of assets.pose || []) {
      const view = asset.views?.find(option => option.angle === targetAngle);
      if (view) asset.currentView = view.path;
    }
    const selected = slots.pose;
    if (selected) {
      const asset = (assets.pose || []).find(item => item.path === (selected.basePath || selected.path));
      if (asset?.currentView) {
        const replacement = selectAsset(asset, "pose");
        replacement.depth = !!selected.depth;
        slots.pose = replacement;
      }
    }
    page = 0; libraryPage = 0; renderItems(); renderLibrary(); persist();
    renderCards();
  });
  poseAngleRow.addEventListener("click", e => {
    const button = e.target.closest("[data-library-view]"); if (!button) return;
    const lane = button.dataset.libraryView, value = button.dataset.view;
    if (lane === "hairstyle") hairColorFilter = value;
    if (lane === "clothing") hanfuViewFilter = value;
    const targetValue = value === "全部" ? (lane === "hairstyle" ? "棕发" : "正面") : value;
    for (const asset of assets[lane] || []) {
      const view = asset.views?.find(option => option.angle === targetValue);
      if (view) {
        asset.currentView = view.path;
        if (lane === "clothing" && asset.category === "汉服") hanfuCardViews[asset.path] = view.path;
      }
    }
    const selected = slots[lane];
    if (selected) {
      const asset = (assets[lane] || []).find(item => item.path === (selected.basePath || selected.path) || item.views?.some(view => view.path === selected.path));
      if (asset?.currentView) slots[lane] = selectAsset(asset, lane);
    }
    page = 0; libraryPage = 0; renderItems(); renderLibrary(); persist(); renderCards();
  });
  $(".pw-filter-row").addEventListener("change", e => {
    if (e.target.matches(".pw-add-assets-input")) { void uploadLibraryFiles(e.target.files); e.target.value = ""; }
  });
  $(".pw-more-filters").addEventListener("click", () => { moreFiltersOpen = !moreFiltersOpen; renderLibrary(); });
  $(".pw-more-filter-panel").addEventListener("click", e => {
    const button = e.target.closest("[data-more-facet]"); if (!button) return;
    const facet = button.dataset.moreFacet, value = button.dataset.moreValue;
    if (!value) delete libraryFacetFilters[facet];
    else if (libraryFacetFilters[facet]?.includes(value)) delete libraryFacetFilters[facet];
    else libraryFacetFilters[facet] = [value];
    libraryPage = 0; renderLibrary();
  });
  $(".pw-library-reset").addEventListener("click", () => {
    libraryFilters = {}; delete primarySelections[active]; libraryFacetFilters = {}; librarySubFilter = ""; libraryFavoritesOnly = false; libraryPage = 0;
    // Also clear the random scope stored in selection_json. renderLibrary() rewrites
    // libraryScopes / libraryRandomPaths, but nobody resets randomCategories, so the
    // node random buttons keep filtering an empty pool after a "reset".
    randomCategories[active] = ["*"];
    delete libraryRandomPaths[active];
    $(".pw-library-search").value = "";
    persist();
    renderLibrary();
  });
  $(".pw-library-lanes").addEventListener("click", e => {
    const button = e.target.closest("[data-library-lane]"); if (button) openLibrary(button.dataset.libraryLane);
  });
  $(".pw-library-random input").addEventListener("change", e => {
    const w = widget(`random_${active}`); if (w) { w.value = e.target.checked; w.callback?.(w.value); }
    persist();
  });
  $(".pw-random-settings").addEventListener("click", openRandomCategoryDialog);
  pathButton.addEventListener("click", openAssetRootDialog);
  poseModeButton.addEventListener("click", () => { poseDisplayDepth = !poseDisplayDepth; if (slots.pose) slots.pose.depth = poseDisplayDepth; renderItems(); renderLibrary(); renderCards(); persist(); });
  $(".pw-library-search").addEventListener("input", () => { libraryPage = 0; renderLibrary(); });
  $(".pw-library-more").addEventListener("click", () => { libraryPage++; renderLibrary(); });
  library.addEventListener("dragover", e => { if ([...e.dataTransfer.types].includes("Files")) { e.preventDefault(); library.classList.add("pw-drop-active"); dropHint.hidden = false; } });
  library.addEventListener("dragleave", e => { if (!library.contains(e.relatedTarget)) { library.classList.remove("pw-drop-active"); dropHint.hidden = true; } });
  library.addEventListener("drop", e => { if (!e.dataTransfer.files?.length) return; e.preventDefault(); library.classList.remove("pw-drop-active"); dropHint.hidden = true; void uploadLibraryFiles(e.dataTransfer.files); });
  const libraryGrid = $(".pw-library-grid");
  libraryGrid.addEventListener("click", e => {
    const viewButton = e.target.closest("[data-asset-view]");
    if (viewButton) {
      e.preventDefault(); e.stopPropagation();
      const card = viewButton.closest("[data-library-path]");
      const lane = card?.dataset.libraryLane || active;
      const viewPath = viewButton.dataset.assetView;
      const viewIndex = Number(viewButton.dataset.viewIndex);
      // Prefer an asset that actually owns this view: flat duplicates can share
      // the same first-view path but carry no `views`, which used to make every
      // angle button silently do nothing.
      const item = (assets[lane] || []).find(asset => asset.views?.some(view => view.path === viewPath))
        || (assets[lane] || []).find(asset => asset.path === card?.dataset.libraryPath && asset.views?.length)
        || (assets[lane] || []).find(asset => asset.path === card?.dataset.libraryPath);
      const view = item?.views?.[viewIndex]?.path === viewPath ? item.views[viewIndex] : item?.views?.find(option => option.path === viewPath);
      if (!card || !item || !view) return;

      item.currentView = view.path;
      if (lane === "clothing" && item.views?.length) {
        hanfuCardViews[item.path] = view.path;
        hanfuViewFilter = "全部";
      }
      // A view click is also a selection: immediately update both the library
      // hero image and the matching workbench slot, independent of category labels.
      slots[lane] = selectAsset(item, lane);
      focusedLane = lane; focusPath = item.path;
      const preview = card.querySelector(".pw-library-image > img");
      // The grid card is only ~140px wide: use the thumbnail instead of the
      // full-size image, otherwise every angle click re-downloads a large file.
      if (preview) preview.src = lane === "pose" && poseDisplayDepth
        ? (view.depthThumbUrl || view.depthUrl || view.thumb || view.url)
        : (view.thumb || view.url);
      card.querySelectorAll("[data-asset-view]").forEach(option => option.classList.toggle("active", option === viewButton));
      libraryGrid.querySelectorAll(".pw-library-card").forEach(option => option.classList.toggle("selected", option === card));
      if (lane === "clothing" && item.views?.length) renderLibrary();
      renderItems(); renderCards(); persist();
      return;
    }
    const button = e.target.closest("[data-library-path]"); if (!button) return;
    const item = (assets[active] || []).find(a => a.path === button.dataset.libraryPath); if (!item) return;
    if (e.target.closest(".pw-library-favorite")) { e.preventDefault(); e.stopPropagation(); favoriteAsset(item, active); return; }
    if (e.target.closest(".pw-library-use") || replacingLane === active) { replacingLane = ""; applyAsset(item, active, true); return; }
    if (slots[active]?.path !== item.path) slots[active] = selectAsset(item, active);
    focusedLane = active; focusPath = item.path;
    $(".pw-library-grid").querySelectorAll(".pw-library-card").forEach(card => card.classList.toggle("selected", card === button));
    renderCards(); renderItems(); persist();
  });
  $(".pw-library-grid").addEventListener("dblclick", e => {
    if (e.target.closest(".pw-library-favorite, .pw-library-use")) return;
    const button = e.target.closest("[data-library-path]"); if (!button) return;
    // If the double-click landed on a specific angle thumbnail, open that view;
    // otherwise honour the view currently selected on the card.
    const viewButton = e.target.closest("[data-asset-view]");
    const item = (assets[active] || []).find(a => a.path === button.dataset.libraryPath && a.views?.length)
      || (assets[active] || []).find(a => a.path === button.dataset.libraryPath);
    if (item) openAssetDetail(item, active, viewButton?.dataset.assetView || item.currentView || null);
  });
  favoritesList.addEventListener("click", e => {
    const card = e.target.closest("[data-library-path]"); if (!card) return;
    const item = readFavorites().find(a => a.path === card.dataset.libraryPath); if (!item) return;
    if (e.target.closest(".pw-library-favorite")) { e.preventDefault(); e.stopPropagation(); favoriteAsset(item, item.lane || "clothing"); return; }
    if (e.target.closest(".pw-library-use")) { applyAsset(item, item.lane || "clothing", true); my.hidden = true; return; }
  });
  favoritesList.addEventListener("dblclick", e => {
    if (e.target.closest(".pw-library-favorite, .pw-library-use")) return;
    const card = e.target.closest("[data-library-path]"); if (!card) return;
    const item = readFavorites().find(a => a.path === card.dataset.libraryPath); if (item) openAssetDetail(item, item.lane || "clothing");
  });
  $(".pw-save-preset").addEventListener("click", savePreset);
  $(".pw-new-preset").addEventListener("click", savePreset);
  $(".pw-preset-list").addEventListener("click", e => {
    const load = e.target.closest("[data-load-preset]");
    if (load) { loadPreset(load.dataset.loadPreset); return; }
    const rename = e.target.closest("[data-rename-preset]");
    if (rename) {
      const saved = readPresets(), preset = saved.find(p => p.id === rename.dataset.renamePreset); if (!preset) return;
      const name = window.prompt(language === "zh" ? "修改组合名称：" : "Rename preset:", preset.name); if (name === null) return;
      preset.name = name.trim() || preset.name; preset.updatedAt = new Date().toISOString(); writePresets(saved); renderPresets(); return;
    }
    const remove = e.target.closest("[data-delete-preset]");
    if (remove) { writePresets(readPresets().filter(p => p.id !== remove.dataset.deletePreset)); renderPresets(); }
  });
  cards.addEventListener("click", e => {
    const remove = e.target.closest("[data-remove]"), mirror = e.target.closest("[data-mirror]"), replace = e.target.closest("[data-replace]"), poseMode = e.target.closest("[data-pose-mode]"), cropToggle = e.target.closest("[data-crop-toggle]"), background = e.target.closest("[data-background]"), color = e.target.closest("[data-color]");
    const control = remove || mirror || replace || poseMode || cropToggle || background || color;
    if (!control) return;
    e.preventDefault(); e.stopPropagation();
    const id = control.dataset.remove || control.dataset.mirror || control.dataset.replace || control.dataset.cropToggle || control.dataset.background || control.dataset.color || (poseMode ? "pose" : "");
    if (remove) { slots[id] = null; if (focusedLane === id) focusedLane = ""; renderCards(); renderItems(); persist(); }
    else if (mirror) { slots[id].mirror = !slots[id].mirror; renderCards(); persist(); }
    else if (replace) { replacingLane = id; openLibrary(id); }
    else if (poseMode) { slots.pose.depth = !slots.pose.depth; renderItems(); renderCards(); persist(); }
    else if (cropToggle) openCropEditor(slots[id], () => { focusedLane = id; renderCards(); persist(); }, id);
    else if (background) openNodeBackgroundDialog(node, id, selection => { slots[id] = selection[id]; renderCards(); persist(); });
    else if (color) openNodeColorDialog(node, id, selection => { slots[id] = selection[id]; renderCards(); persist(); });
  });
  cards.addEventListener("click", e => {
    const card = e.target.closest("[data-card]"); if (!card || e.target.closest(".pw-card-tools")) return;
    focusedLane = card.dataset.card; root.dataset.crop = focusedLane;
    cards.querySelectorAll(".pw-card").forEach(c => c.classList.toggle("selected", c === card));
  });
  cards.addEventListener("dblclick", e => {
    const card = e.target.closest("[data-card]"); if (!card) return;
    const item = slots[card.dataset.card]; if (item) openCropEditor(item, () => { focusedLane = card.dataset.card; renderCards(); persist(); }, card.dataset.card);
  });
  root.querySelector(".pw-upload input").addEventListener("change", async e => {
    const file = e.target.files?.[0]; if (!file) return;
    const form = new FormData(); form.append("image", file);
    try {
      const item = await (await fetch(`/posewear/upload/${active}`, { method: "POST", body: form })).json();
      slots[active] = selectAsset(item, active); focusedLane = active; await refreshLane(active); renderCards(); persist();
    } catch (err) { alert("上传失败：" + err); }
    e.target.value = "";
  });
  root.querySelector(".pw-close").addEventListener("click", e => { e.preventDefault(); e.stopImmediatePropagation(); closeDialog(); }, true);
  root.querySelectorAll("header nav [data-tab=studio]").forEach(b => b.onclick = () => {
    root.querySelectorAll("header nav button").forEach(x => x.classList.toggle("active", x === b));
    menu.hidden = true; library.hidden = true; my.hidden = true; workbench.hidden = false; renderItems(); renderCards();
  });
  root.querySelectorAll("header nav [data-tab=my]").forEach(b => b.onclick = () => {
    root.querySelectorAll("header nav button").forEach(x => x.classList.toggle("active", x === b));
    menu.hidden = true; workbench.hidden = true; library.hidden = true; my.hidden = false; setMyView("presets");
  });
  root.addEventListener("click", e => { if (e.target === root) closeDialog(); });
  liveSyncTimer = setInterval(() => {
    if (!root.isConnected) { clearInterval(liveSyncTimer); return; }
    if (!library.hidden || (!workbench.hidden && my.hidden)) void refreshLane(active);
  }, 15000);
  // Called after a queued run re-picks "random on each run" assets, so the
  // already-open Studio board reflects the same assets the node rendered.
  node.__timeClothRefreshDialog = () => {
    let latest = {};
    try { latest = JSON.parse(widget("selection_json")?.value || "{}"); } catch {}
    for (const [id] of CATS) if (latest[id]) slots[id] = { ...latest[id] };
    if (!workbench.hidden) { renderCards(); }
    else if (!library.hidden) renderLibrary();
  };
  renderCards();
  if (target?.lane) {
    active = target.lane; focusPath = target.path || ""; workbench.hidden = true; my.hidden = true; library.hidden = false;
    setNavTab("assets"); $(".pw-library-title").textContent = CATS.find(([id]) => id === active)?.[1] || active;
    $(".pw-library-search").value = ""; librarySubFilter = "";
    if (!galleryCache?.[active]) { libraryFilters = {}; renderLibrary(); focusTargetInLibrary(); }
    else { assets = galleryCache; focusTargetInLibrary(); }
    const focusAndOpenCrop = () => {
      focusTargetInLibrary();
      if (target.action !== "crop") return;
      const asset = (assets[active] || []).find(item => item.path === target.path || item.views?.some(view => view.path === target.path));
      if (!asset) return;
      if (asset.views?.some(view => view.path === target.path)) asset.currentView = target.path;
      const cropItem = selectAsset(asset, active);
      let nodeSelection = {}; try { nodeSelection = JSON.parse(widget("selection_json")?.value || "{}"); } catch {}
      const previousItem = nodeSelection[active];
      if (previousItem?.path === target.path) Object.assign(cropItem, { rect: previousItem.rect, cropEnabled: previousItem.cropEnabled, effects: previousItem.effects, mirror: previousItem.mirror });
      openCropEditor(cropItem, () => { slots[active] = cropItem; focusedLane = active; renderCards(); persist(); }, active);
    };
    if (galleryCache?.[active] && target.action !== "crop") focusTargetInLibrary();
    void refreshLane(active).then(focusAndOpenCrop);
  } else void refreshLane(active);
}

function renderNodePreview(node, actual = null) {
  const root = node.__timeClothPreview;
  if (!root) return;
  let selected = {};
  try { selected = JSON.parse(node.widgets?.find(w => w.name === "selection_json")?.value || "{}"); } catch {}
  const actualMap = new Map((actual || []).map(x => [x.lane, x]));
  root.querySelectorAll(".tc-preview-card").forEach(card => {
    const lane = card.dataset.lane, saved = selected[lane] || {}, output = actualMap.get(lane);
    card.dataset.path = output?.path || saved.path || "";
    const checkbox = card.querySelector("input[type=checkbox]"), randomWidget = node.widgets?.find(w => w.name === `random_${lane}`);
    checkbox.checked = !!randomWidget?.value;
    const outputParams = output?.path ? new URLSearchParams({ path: output.path }) : null;
    const useCrop = isEffectiveCrop({ rect: output?.rect || saved.rect, cropEnabled: saved.cropEnabled });
    if (outputParams && useCrop) outputParams.set("rect", (output?.rect || saved.rect).join(","));
    const src = outputParams ? `${useCrop ? "/posewear/crop-preview" : "/posewear/asset"}?${outputParams}` : itemPreviewUrl(saved, lane);
    const img = card.querySelector("img"), empty = card.querySelector(".tc-preview-empty"), dims = card.querySelector(".tc-preview-dimensions");
    if (src) {
      img.hidden = false; empty.hidden = true;
      const previewItem = { ...saved, path: output?.path || saved.path, rect: output?.rect || saved.rect, mirror: output?.mirror ?? saved.mirror };
      if (previewItem.effects?.removeBackground?.enabled || previewItem.effects?.color?.enabled) {
        img.style.transform = "";
        showEffectPreview(img, previewItem, lane);
      } else {
        img.style.transform = previewItem.mirror ? "scaleX(-1)" : "";
        effectPreviewSeqMap.set(img, (effectPreviewSeqMap.get(img) || 0) + 1);
        img.classList.remove("pw-effect-loading"); delete img.dataset.effectPreviewSignature;
        const oldUrl = effectPreviewUrls.get(img); if (oldUrl) { URL.revokeObjectURL(oldUrl); effectPreviewUrls.delete(img); }
        img.src = src;
      }
      const cropOn = isEffectiveCrop({ rect: output?.rect || saved.rect, cropEnabled: saved.cropEnabled });
      const w = output?.width || (cropOn ? saved.cropWidth : 0), h = output?.height || (cropOn ? saved.cropHeight : 0);
      if (w && h) dims.textContent = `${w} × ${h}`;
      else showSourceDimensions(card, lane, { ...saved, path: output?.path || saved.path, rect: output?.rect || saved.rect, mirror: output?.mirror ?? saved.mirror });
    } else { img.removeAttribute("src"); img.hidden = true; empty.hidden = false; dims.textContent = "—"; }
  });
}

// Crop presets used to be plain [x,y,w,h] arrays; new ones also keep the enable
// flag so "apply to later selections" restores both the rect and the on/off state.
function readCropPreset(value) {
  if (Array.isArray(value) && value.length === 4) return { rect: [...value], cropEnabled: true }; // legacy
  if (value && Array.isArray(value.rect) && value.rect.length === 4) return { rect: [...value.rect], cropEnabled: value.cropEnabled !== false };
  return null;
}

// Shared random-scope matching for the node buttons and the library.
// "Filter settings" stores values of firstSubFacet(lane) (clothing -> "分类",
// pose -> "姿势分类"), NOT asset.category (which is the primary facet).
const RANDOM_FACET = { person: "发长", clothing: "分类", pose: "姿势分类", hairstyle: "发型", scene: "分类", other: "分类" };
const TC_FAVORITES_KEY = "time-cloth-favorites-v1";
function randomFacetFor(lane) { return RANDOM_FACET[lane] || "文件夹"; }
function randomFavoritePaths(selected, lane) {
  const paths = new Set(Array.isArray(selected?.__randomFavorites?.[lane]) ? selected.__randomFavorites[lane] : []);
  try {
    const saved = JSON.parse(localStorage.getItem(TC_FAVORITES_KEY) || "[]");
    if (Array.isArray(saved)) for (const item of saved) if (item?.path && (!item.lane || item.lane === lane)) paths.add(item.path);
  } catch {}
  return paths;
}
function matchesRandomCategories(asset, lane, categories, selected) {
  // Missing / empty / ["*"] means "no restriction". An empty array is treated
  // as "all" so unchecking every box can never silently kill the random buttons.
  if (!Array.isArray(categories) || !categories.length || categories.includes("*")) return true;
  const facet = randomFacetFor(lane);
  const values = asset?.facets?.[facet] || [];
  const candidates = values.length ? values : (asset?.category ? [asset.category] : []);
  if (candidates.some(value => categories.includes(value))) return true;
  return categories.includes("收藏") && randomFavoritePaths(selected, lane).has(asset?.path);
}
// A stale __randomPaths scope (URLs / old absolute paths) must not empty the pool.
function randomScopedPool(pool, lane, selected) {
  const scope = selected?.__randomPaths?.[lane];
  if (!pool.length || !Array.isArray(scope) || !scope.length) return pool;
  const filtered = pool.filter(asset => {
    const views = randomScopeViews(asset, lane, selected);
    return views === null || views.length > 0;
  });
  if (filtered.length) return filtered;
  console.warn(`[Time-CharStudio] ${lane}: 随机路径范围无匹配（${scope.length} 条），已忽略该限制。`);
  try { delete selected.__randomPaths[lane]; } catch {}
  return pool;
}
function reportRandomSkip(lane, selected, total) {
  console.warn(`[Time-CharStudio] 随机跳过 ${lane}：候选池为空（素材共 ${total} 个）。分类=${JSON.stringify(selected?.__randomCategories?.[lane])} 路径范围=${JSON.stringify(selected?.__randomPaths?.[lane])}`);
  try {
    const id = "tc-random-skip-toast";
    let box = document.getElementById(id);
    if (!box) {
      box = document.createElement("div"); box.id = id;
      box.style.cssText = "position:fixed;right:18px;bottom:18px;z-index:99999;max-width:400px;padding:10px 14px;border-radius:8px;background:#3a2a2a;color:#ffd9d9;font:13px/1.6 sans-serif;box-shadow:0 4px 18px rgba(0,0,0,.35);pointer-events:none;transition:opacity .3s";
      document.body.append(box);
    }
    box.textContent = `随机未生效（${lane}）：候选池为空。检查「⚙ 筛选设置」的分类/路径范围，或点「重置筛选」恢复。`;
    box.style.opacity = "1";
    clearTimeout(box._timer);
    box._timer = setTimeout(() => { box.style.opacity = "0"; }, 4000);
  } catch {}
}

async function getNodeAssetPool(node, lane) {
  if (galleryCache?.[lane]?.length) return galleryCache[lane];
  try {
    const data = await (await fetch(`/posewear/assets?lane=${encodeURIComponent(lane)}`)).json();
    galleryCache ||= {}; galleryCache[lane] = data.assets?.[lane] || [];
    return galleryCache[lane];
  } catch { return []; }
}

function saveNodeAsset(node, lane, asset) {
  const widget = node.widgets?.find(w => w.name === "selection_json");
  if (!widget || !asset) return;
  let selected = {};
  try { selected = JSON.parse(widget.value || "{}"); } catch {}
  const item = { ...asset, x: 50, y: 50, zoom: 100 };
  let prior = {}; try { prior = JSON.parse(widget.value || "{}")[lane] || {}; } catch {}
  if (prior.effects) item.effects = prior.effects;
  const preset = readCropPreset(selected.__cropPresets?.[lane]);
  if (preset) {
    item.rect = [...preset.rect];
    item.cropEnabled = preset.cropEnabled;
    item.previewUrl = `/posewear/crop-preview?${new URLSearchParams({ path: item.path, rect: item.rect.join(",") })}`;
  }
  selected[lane] = item;
  widget.value = JSON.stringify(selected); widget.callback?.(widget.value);
  try {
    const key = `time-cloth-node-${node.id}`, state = JSON.parse(localStorage.getItem(key) || "{}");
    state.selection_json = widget.value; localStorage.setItem(key, JSON.stringify(state));
  } catch {}
  node.graph?.change(); node.setDirtyCanvas(true, true); renderNodePreview(node);
}

function persistNodeSelection(node, selected) {
  const widget = node.widgets?.find(w => w.name === "selection_json");
  if (!widget) return;
  widget.value = JSON.stringify(selected); widget.callback?.(widget.value);
  try { const key = `time-cloth-node-${node.id}`, state = JSON.parse(localStorage.getItem(key) || "{}"); state.selection_json = widget.value; localStorage.setItem(key, JSON.stringify(state)); } catch {}
  node.graph?.change(); node.setDirtyCanvas(true, true); renderNodePreview(node);
}

// After a queued run, the backend may have re-picked assets for lanes with
// "random on each run" enabled. Those picks only reached the node preview via
// the ui payload; the selection_json widget / localStorage / open workbench
// still held the pre-run asset, so the Studio looked stale. Write the backend's
// actual picks back into the selection so every view shows the same asset.
function syncRunSelectionToWidget(node, actual) {
  if (!Array.isArray(actual) || !actual.length) return;
  const widget = node.widgets?.find(w => w.name === "selection_json");
  if (!widget) return;
  let selected = {};
  try { selected = JSON.parse(widget.value || "{}"); } catch {}
  let changed = false;
  for (const out of actual) {
    const lane = out?.lane;
    if (!lane || !node.widgets?.find(w => w.name === `random_${lane}`)?.value) continue;
    // selectedPath is the raw picked slot path (before pose depth conversion).
    const picked = out.selectedPath || out.path;
    if (!picked) continue;
    const prev = selected[lane] || {};
    if (prev.path !== picked) {
      prev.path = picked;
      // The workbench card renders from imageUrl/url (see itemPreviewUrl), not
      // from path. Refresh those to the newly picked asset or the board keeps
      // showing the OLD image even though the node preview already updated.
      const remote = /^https?:\/\//i.test(picked);
      const viewUrl = remote ? picked : `/posewear/asset?path=${encodeURIComponent(picked)}`;
      prev.url = viewUrl;
      prev.imageUrl = viewUrl;
      changed = true;
    }
    // A fresh pick has no crop rect unless a crop preset applies; mirror/effects
    // are per-asset and should not leak onto the newly picked asset.
    if (!Array.isArray(out.rect)) { if (prev.rect) { delete prev.rect; changed = true; } if (prev.cropEnabled !== undefined) { delete prev.cropEnabled; changed = true; } }
    selected[lane] = prev;
  }
  if (!changed) return;
  widget.value = JSON.stringify(selected); widget.callback?.(widget.value);
  try { const key = `time-cloth-node-${node.id}`, state = JSON.parse(localStorage.getItem(key) || "{}"); state.selection_json = widget.value; localStorage.setItem(key, JSON.stringify(state)); } catch {}
  node.setDirtyCanvas(true, true);
  // Refresh an open workbench so its Studio cards match the node.
  if (node.__timeClothRefreshDialog) { try { node.__timeClothRefreshDialog(); } catch {} }
}

function openNodeBackgroundDialogLegacy(node, lane, onSave = null) {
  const widget = node.widgets?.find(w => w.name === "selection_json"); if (!widget) return;
  let selected = {}; try { selected = JSON.parse(widget.value || "{}"); } catch {}
  const item = selected[lane]; if (!item) return;
  const effects = { removeBackground: { method: "auto", strength: 0.55, neutralGray: false, ...(item.effects?.removeBackground || {}) } };
  const modal = document.createElement("div"); modal.className = "tc-effect-modal";
  modal.innerHTML = `<section class="tc-effect-dialog tc-effect-dialog-preview"><header><b>扣除背景</b><button type="button" data-effect-close title="关闭">×</button></header><div class="tc-effect-preview"><img data-effect-preview alt="扣除背景预览"><span data-preview-status>正在生成效果预览…</span></div><button class="tc-effect-compare" type="button" data-preview-compare>查看原图</button><label class="tc-effect-main"><input type="checkbox" data-effect-enabled ${effects.removeBackground.enabled ? "checked" : ""}><span>启用扣除背景效果</span></label><label>扣除方式<select data-effect-method><option value="auto" ${effects.removeBackground.method === "auto" ? "selected" : ""}>一键智能扣除</option><option value="edge" ${effects.removeBackground.method === "edge" ? "selected" : ""}>边缘颜色扣除（纯色背景）</option></select></label><label>扣除强度 <output data-strength-value>${Math.round(effects.removeBackground.strength * 100)}%</output><input type="range" min="0" max="100" value="${Math.round(effects.removeBackground.strength * 100)}" data-effect-strength></label><label class="tc-effect-main"><input type="checkbox" data-effect-gray ${effects.removeBackground.neutralGray ? "checked" : ""}><span>移除后铺浅中性灰背景</span></label><p>预览与节点输出使用相同的裁剪、扣背景算法和强度。点击“查看原图”可在当前预览中切换对比。</p><footer><button type="button" data-effect-oneclick>一键扣除背景</button><button type="button" data-effect-save>保存设置</button></footer></section>`;
  document.body.append(modal);
  const strength = modal.querySelector("[data-effect-strength]"), output = modal.querySelector("[data-strength-value]");
  strength.addEventListener("input", () => { output.value = `${strength.value}%`; output.textContent = output.value; });
  const close = () => { clearTimeout(previewTimer); previewRequest++; if (previewUrl) URL.revokeObjectURL(previewUrl); modal.remove(); };
  modal.querySelector("[data-effect-close]").onclick = close;
  modal.addEventListener("click", event => { if (event.target === modal) close(); });
  let compareOriginal = false;
  const preview = modal.querySelector("[data-effect-preview]"), status = modal.querySelector("[data-preview-status]"), compare = modal.querySelector("[data-preview-compare]");
  let previewTimer = 0, previewRequest = 0, previewUrl = "";
  const renderPreview = () => {
    clearTimeout(previewTimer);
    previewTimer = setTimeout(async () => {
      const requestId = ++previewRequest; status.hidden = false; status.textContent = "正在生成效果预览…";
      const previewItem = { ...item, effects: { ...(item.effects || {}), removeBackground: {
        enabled: modal.querySelector("[data-effect-enabled]").checked,
        method: modal.querySelector("[data-effect-method]").value,
        strength: Number(strength.value) / 100,
        neutralGray: modal.querySelector("[data-effect-gray]").checked,
      } } };
      try {
        const response = await fetch("/posewear/effect-preview", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ lane, item: previewItem, original: compareOriginal }) });
        if (!response.ok) throw new Error(await response.text() || `HTTP ${response.status}`);
        const url = URL.createObjectURL(await response.blob());
        if (requestId !== previewRequest || !modal.isConnected) { URL.revokeObjectURL(url); return; }
        const oldUrl = previewUrl; previewUrl = url; preview.onload = () => { status.hidden = true; if (oldUrl) URL.revokeObjectURL(oldUrl); }; preview.onerror = () => { status.hidden = false; status.textContent = "预览加载失败"; URL.revokeObjectURL(url); };
        preview.src = url;
      } catch (error) { if (requestId === previewRequest) status.textContent = formatPreviewError(error.message); }
    }, 180);
  };
  compare.onclick = () => { compareOriginal = !compareOriginal; compare.textContent = compareOriginal ? "查看效果" : "查看原图"; renderPreview(); };
  ["[data-effect-enabled]", "[data-effect-method]", "[data-effect-gray]"].forEach(selector => modal.querySelector(selector).addEventListener("change", renderPreview));
  strength.addEventListener("input", renderPreview);
  modal.querySelector("[data-effect-oneclick]").onclick = () => { modal.querySelector("[data-effect-enabled]").checked = true; modal.querySelector("[data-effect-method]").value = "auto"; strength.value = "55"; output.textContent = "55%"; renderPreview(); };
  renderPreview();
  modal.querySelector("[data-effect-save]").onclick = () => {
    item.effects ||= {};
    item.effects.removeBackground = {
      enabled: modal.querySelector("[data-effect-enabled]").checked,
      method: modal.querySelector("[data-effect-method]").value,
      strength: Number(strength.value) / 100,
      neutralGray: modal.querySelector("[data-effect-gray]").checked,
    };
    if (onSave) onSave(selected); else persistNodeSelection(node, selected); close();
  };
}

function openNodeBackgroundDialog(node, lane, onSave = null) {
  const widget = node.widgets?.find(w => w.name === "selection_json"); if (!widget) return;
  let selected = {}; try { selected = JSON.parse(widget.value || "{}"); } catch {}
  const item = selected[lane]; if (!item) return;
  const old = item.effects?.removeBackground || {};
  const settings = {
    enabled: old.enabled !== false,
    mode: old.mode || (old.method === "auto" || old.method === "edge" ? "smart" : "portrait"),
    strength: Number(old.strength ?? 0.55),
    subjectProtection: Number(old.subjectProtection ?? 0.85),
    neutralGray: !!old.neutralGray,
    strokes: Array.isArray(old.strokes) ? old.strokes.map(stroke => ({ ...stroke, points: (stroke.points || []).map(point => [...point]) })) : [],
  };
  const modal = document.createElement("div"); modal.className = "tc-effect-modal";
  modal.innerHTML = `<section class="tc-effect-dialog tc-effect-dialog-preview tc-background-dialog"><header><b>扣除背景</b><button type="button" data-effect-close title="关闭">×</button></header><div class="tc-effect-preview"><div class="tc-effect-canvas-wrap"><img data-effect-preview alt="扣除背景预览"><canvas data-effect-brush hidden></canvas></div><span data-preview-status>正在生成效果预览…</span></div><button class="tc-effect-compare" type="button" data-preview-compare>查看原图</button><label class="tc-effect-main tc-background-enable"><input type="checkbox" data-effect-enabled ${settings.enabled ? "checked" : ""}><span>启用抠像效果</span></label><div class="tc-background-modes"><button type="button" data-mode="portrait">一键人像抠像</button><button type="button" data-mode="smart">智能抠像</button></div><p data-portrait-note>快速识别人像并去除周围背景，无需调节参数。</p><div data-smart-panel hidden><label>抠像强度 <output data-strength-value>${Math.round(settings.strength * 100)}%</output><input type="range" min="0" max="100" value="${Math.round(settings.strength * 100)}" data-effect-strength></label><label>主体保护 <output data-protect-value>${Math.round(settings.subjectProtection * 100)}%</output><input type="range" min="0" max="100" value="${Math.round(settings.subjectProtection * 100)}" data-subject-protection></label><div class="tc-brush-tools"><button type="button" data-brush="protect" class="active">主体画笔</button><button type="button" data-brush="remove">删除画笔</button><label>笔刷 <output data-brush-value>3%</output><input type="range" min="0.5" max="10" step="0.5" value="3" data-brush-size></label><button type="button" data-brush-undo>撤销笔画</button><button type="button" data-brush-clear>清除笔画</button></div><p>主体画笔标记的区域会保留，删除画笔标记的区域会移除。只需在目标上轻涂一笔，算法会按颜色相似度扩展到整片相连区域（例如涂一下大腿，整条大腿都会起效），半透明笔画即显示涂抹范围；如范围不准，可继续补涂。</p></div><label class="tc-effect-main tc-neutral-gray"><input type="checkbox" data-effect-gray ${settings.neutralGray ? "checked" : ""}><span>移除后铺浅中性灰背景</span></label><footer><button type="button" data-effect-save>保存设置</button></footer></section>`;
  document.body.append(modal);
  const strength = modal.querySelector("[data-effect-strength]"), strengthOutput = modal.querySelector("[data-strength-value]"), protection = modal.querySelector("[data-subject-protection]"), protectionOutput = modal.querySelector("[data-protect-value]");
  const canvas = modal.querySelector("[data-effect-brush]"), wrap = modal.querySelector(".tc-effect-canvas-wrap"), preview = modal.querySelector("[data-effect-preview]"), status = modal.querySelector("[data-preview-status]"), compare = modal.querySelector("[data-preview-compare]");
  let activeMode = settings.mode === "portrait" ? "portrait" : "smart", activeBrush = "protect", currentStroke = null, compareOriginal = false, previewTimer = 0, previewRequest = 0, previewUrl = "", observer = null;
  const close = () => { clearTimeout(previewTimer); previewRequest++; observer?.disconnect(); if (previewUrl) URL.revokeObjectURL(previewUrl); modal.remove(); };
  modal.querySelector("[data-effect-close]").onclick = close;
  modal.addEventListener("click", event => { if (event.target === modal) close(); });
  const syncMode = () => {
    modal.querySelectorAll("[data-mode]").forEach(button => button.classList.toggle("active", button.dataset.mode === activeMode));
    modal.querySelector("[data-smart-panel]").hidden = activeMode !== "smart";
    modal.querySelector("[data-portrait-note]").hidden = activeMode !== "portrait";
    canvas.hidden = activeMode !== "smart" || compareOriginal;
  };
  const paintCanvas = () => {
    const bounds = wrap.getBoundingClientRect(); if (!bounds.width || !bounds.height) return;
    const scale = Math.min(2, window.devicePixelRatio || 1), width = Math.round(bounds.width * scale), height = Math.round(bounds.height * scale);
    if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
    const context = canvas.getContext("2d"); context.setTransform(scale, 0, 0, scale, 0, 0); context.clearRect(0, 0, bounds.width, bounds.height);
    for (const stroke of settings.strokes) {
      if (!stroke.points?.length) continue;
      context.strokeStyle = context.fillStyle = stroke.type === "protect" ? "rgba(39,212,134,0.32)" : "rgba(255,66,94,0.32)";
      context.lineWidth = Math.max(2, Number(stroke.size || 0.03) * bounds.width); context.lineCap = "round"; context.lineJoin = "round";
      const points = stroke.points.map(([x, y]) => [x * bounds.width, y * bounds.height]);
      if (points.length === 1) { context.beginPath(); context.arc(points[0][0], points[0][1], context.lineWidth / 2, 0, Math.PI * 2); context.fill(); }
      else { context.beginPath(); context.moveTo(...points[0]); for (const point of points.slice(1)) context.lineTo(...point); context.stroke(); }
    }
  };
  observer = new ResizeObserver(paintCanvas); observer.observe(wrap);
  const canvasPoint = event => { const rect = canvas.getBoundingClientRect(); return [Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)), Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height))]; };
  const drawSegment = (from, to, stroke) => {
    const rect = canvas.getBoundingClientRect(), context = canvas.getContext("2d");
    context.strokeStyle = context.fillStyle = stroke.type === "protect" ? "rgba(39,212,134,0.32)" : "rgba(255,66,94,0.32)";
    context.lineWidth = Math.max(2, stroke.size * rect.width); context.lineCap = "round"; context.lineJoin = "round";
    context.beginPath(); context.moveTo(from[0] * rect.width, from[1] * rect.height); context.lineTo(to[0] * rect.width, to[1] * rect.height); context.stroke();
  };
  canvas.addEventListener("pointerdown", event => { if (activeMode !== "smart" || compareOriginal) return; event.preventDefault(); canvas.setPointerCapture(event.pointerId); const point = canvasPoint(event); currentStroke = { type: activeBrush, size: Number(modal.querySelector("[data-brush-size]").value) / 100, points: [point] }; settings.strokes.push(currentStroke); drawSegment(point, point, currentStroke); });
  canvas.addEventListener("pointermove", event => { if (!currentStroke || !canvas.hasPointerCapture(event.pointerId)) return; const point = canvasPoint(event), prior = currentStroke.points[currentStroke.points.length - 1]; if (Math.hypot((point[0] - prior[0]) * canvas.clientWidth, (point[1] - prior[1]) * canvas.clientHeight) < 2) return; currentStroke.points.push(point); drawSegment(prior, point, currentStroke); });
  const finishStroke = () => { if (!currentStroke) return; currentStroke = null; renderPreview(); };
  canvas.addEventListener("pointerup", finishStroke); canvas.addEventListener("pointercancel", finishStroke);
  const renderPreview = () => {
    clearTimeout(previewTimer);
    previewTimer = setTimeout(async () => {
      const requestId = ++previewRequest; status.hidden = false; status.textContent = "正在生成效果预览…";
      const previewItem = { ...item, effects: { ...(item.effects || {}), removeBackground: {
        enabled: modal.querySelector("[data-effect-enabled]").checked, mode: activeMode, strength: Number(strength.value) / 100,
        subjectProtection: Number(protection.value) / 100,
        neutralGray: modal.querySelector("[data-effect-gray]").checked, strokes: settings.strokes,
      } } };
      try {
        const response = await fetch("/posewear/effect-preview", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ lane, item: previewItem, original: compareOriginal }) });
        if (!response.ok) throw new Error(await response.text() || `HTTP ${response.status}`);
        const url = URL.createObjectURL(await response.blob());
        if (requestId !== previewRequest || !modal.isConnected) { URL.revokeObjectURL(url); return; }
        const oldUrl = previewUrl; previewUrl = url;
        preview.onload = () => { status.hidden = true; paintCanvas(); if (oldUrl) URL.revokeObjectURL(oldUrl); };
        preview.onerror = () => { status.hidden = false; status.textContent = "预览加载失败"; URL.revokeObjectURL(url); };
        preview.src = url;
      } catch (error) { if (requestId === previewRequest) status.textContent = formatPreviewError(error.message); }
    }, 160);
  };
  compare.onclick = () => { compareOriginal = !compareOriginal; compare.textContent = compareOriginal ? "查看效果" : "查看原图"; syncMode(); renderPreview(); };
  modal.querySelectorAll("[data-mode]").forEach(button => button.onclick = () => { activeMode = button.dataset.mode; syncMode(); renderPreview(); });
  modal.querySelectorAll("[data-brush]").forEach(button => button.onclick = () => { activeBrush = button.dataset.brush; modal.querySelectorAll("[data-brush]").forEach(other => other.classList.toggle("active", other === button)); });
  modal.querySelector("[data-brush-size]").addEventListener("input", event => { modal.querySelector("[data-brush-value]").textContent = `${event.target.value}%`; });
  modal.querySelector("[data-brush-undo]").onclick = () => { settings.strokes.pop(); paintCanvas(); renderPreview(); };
  modal.querySelector("[data-brush-clear]").onclick = () => { settings.strokes = []; paintCanvas(); renderPreview(); };
  strength.addEventListener("input", () => { strengthOutput.textContent = `${strength.value}%`; renderPreview(); });
  protection.addEventListener("input", () => { protectionOutput.textContent = `${protection.value}%`; renderPreview(); });
  modal.querySelector("[data-effect-enabled]").addEventListener("change", renderPreview);
  modal.querySelector("[data-effect-gray]").addEventListener("change", renderPreview);
  syncMode(); renderPreview();
  modal.querySelector("[data-effect-save]").onclick = () => {
    item.effects ||= {};
    item.effects.removeBackground = { enabled: modal.querySelector("[data-effect-enabled]").checked, mode: activeMode, strength: Number(strength.value) / 100, subjectProtection: Number(protection.value) / 100, neutralGray: modal.querySelector("[data-effect-gray]").checked, strokes: settings.strokes };
    if (onSave) onSave(selected); else persistNodeSelection(node, selected); close();
  };
}

function openNodeColorDialog(node, lane, onSave = null) {
  const widget = node.widgets?.find(w => w.name === "selection_json"); if (!widget) return;
  let selected = {}; try { selected = JSON.parse(widget.value || "{}"); } catch {}
  const item = selected[lane]; if (!item) return;
  const color = { enabled: true, vibrance: 100, brightness: 100, contrast: 100, exposure: 0, ...(item.effects?.color || {}) };
  const modal = document.createElement("div"); modal.className = "tc-effect-modal";
  modal.innerHTML = `<section class="tc-effect-dialog tc-effect-dialog-preview"><header><b>调色</b><button type="button" data-effect-close title="关闭">×</button></header><div class="tc-effect-preview"><img data-effect-preview alt="调色预览"><span data-preview-status>正在生成效果预览…</span></div><button class="tc-effect-compare" type="button" data-preview-compare>查看原图</button><label class="tc-effect-main"><input type="checkbox" data-color-enabled ${color.enabled ? "checked" : ""}><span>启用调色效果</span></label>${[["vibrance", "自然饱和度", 0, 200, 100, "%"], ["brightness", "亮度", 0, 200, 100, "%"], ["contrast", "对比度", 0, 200, 100, "%"], ["exposure", "曝光", -2, 2, 0, " EV"]].map(([key, label, min, max, initial, unit]) => `<label>${label} <output data-value="${key}">${color[key]}${unit}</output><input type="range" data-color="${key}" min="${min}" max="${max}" step="${key === "exposure" ? "0.1" : "1"}" value="${color[key] ?? initial}"></label>`).join("")}<footer><button type="button" data-color-reset>重置</button><button type="button" data-effect-save>保存设置</button></footer></section>`;
  document.body.append(modal);
  let previewTimer = 0, previewRequest = 0, previewUrl = "";
  const close = () => { clearTimeout(previewTimer); previewRequest++; if (previewUrl) URL.revokeObjectURL(previewUrl); modal.remove(); }; modal.querySelector("[data-effect-close]").onclick = close;
  modal.addEventListener("click", event => { if (event.target === modal) close(); });
  let compareOriginal = false;
  const preview = modal.querySelector("[data-effect-preview]"), status = modal.querySelector("[data-preview-status]"), compare = modal.querySelector("[data-preview-compare]");
  const renderPreview = () => {
    clearTimeout(previewTimer);
    previewTimer = setTimeout(async () => {
      const requestId = ++previewRequest; status.hidden = false; status.textContent = "正在生成效果预览…";
      const colorSettings = { enabled: modal.querySelector("[data-color-enabled]").checked };
      modal.querySelectorAll("[data-color]").forEach(input => { colorSettings[input.dataset.color] = Number(input.value); });
      const previewItem = { ...item, effects: { ...(item.effects || {}), color: colorSettings } };
      try {
        const response = await fetch("/posewear/effect-preview", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ lane, item: previewItem, original: compareOriginal }) });
        if (!response.ok) throw new Error(await response.text() || `HTTP ${response.status}`);
        const url = URL.createObjectURL(await response.blob());
        if (requestId !== previewRequest || !modal.isConnected) { URL.revokeObjectURL(url); return; }
        const oldUrl = previewUrl; previewUrl = url; preview.onload = () => { status.hidden = true; if (oldUrl) URL.revokeObjectURL(oldUrl); }; preview.onerror = () => { status.hidden = false; status.textContent = "预览加载失败"; URL.revokeObjectURL(url); };
        preview.src = url;
      } catch (error) { if (requestId === previewRequest) status.textContent = formatPreviewError(error.message); }
    }, 160);
  };
  compare.onclick = () => { compareOriginal = !compareOriginal; compare.textContent = compareOriginal ? "查看效果" : "查看原图"; renderPreview(); };
  modal.querySelector("[data-color-enabled]").addEventListener("change", renderPreview);
  modal.querySelectorAll("[data-color]").forEach(input => input.addEventListener("input", () => { const unit = input.dataset.color === "exposure" ? " EV" : "%"; modal.querySelector(`[data-value="${input.dataset.color}"]`).textContent = `${input.value}${unit}`; renderPreview(); }));
  modal.querySelector("[data-color-reset]").onclick = () => { for (const [key, value] of Object.entries({ vibrance: 100, brightness: 100, contrast: 100, exposure: 0 })) { const input = modal.querySelector(`[data-color="${key}"]`); input.value = value; modal.querySelector(`[data-value="${key}"]`).textContent = `${value}${key === "exposure" ? " EV" : "%"}`; } renderPreview(); };
  renderPreview();
  modal.querySelector("[data-effect-save]").onclick = () => {
    item.effects ||= {}; item.effects.color = { enabled: modal.querySelector("[data-color-enabled]").checked, vibrance: Number(modal.querySelector('[data-color="vibrance"]').value), brightness: Number(modal.querySelector('[data-color="brightness"]').value), contrast: Number(modal.querySelector('[data-color="contrast"]').value), exposure: Number(modal.querySelector('[data-color="exposure"]').value) };
    if (onSave) onSave(selected); else persistNodeSelection(node, selected); close();
  };
}

async function moveNodeAsset(node, lane, direction, categoryDirection = 0) {
  const pool = await getNodeAssetPool(node, lane);
  if (!pool.length) return;
  let selected = {};
  try { selected = JSON.parse(node.widgets?.find(w => w.name === "selection_json")?.value || "{}"); } catch {}
  const categories = selected.__randomCategories?.[lane];
  const allowed = asset => matchesRandomCategories(asset, lane, categories, selected);
  const filtered = randomScopedPool(pool.filter(allowed), lane, selected);
  if (!filtered.length) { reportRandomSkip(lane, selected, pool.length); return; }
  const current = selected[lane];
  let next;
  if (categoryDirection) {
    const names = [...new Set(filtered.map(asset => asset.category || "未分类"))];
    if (!names.length) return;
    const index = Math.max(0, names.indexOf(current?.category || "未分类"));
    const nextCategory = names[(index + categoryDirection + names.length) % names.length];
    const group = filtered.filter(asset => (asset.category || "未分类") === nextCategory);
    const currentIndex = group.findIndex(asset => asset.path === current?.path);
    next = group[(currentIndex + 1 + group.length) % group.length];
  } else {
    const group = current?.category ? filtered.filter(asset => asset.category === current.category) : filtered;
    const list = group.length ? group : filtered;
    const currentIndex = list.findIndex(asset => asset.path === current?.path);
    next = list[(currentIndex + direction + list.length) % list.length];
  }
  saveNodeAsset(node, lane, next);
}

async function randomizeNodeAsset(node, lane) {
  const widget = node.widgets?.find(w => w.name === "selection_json");
  if (!widget) return;
  let selected = {};
  try { selected = JSON.parse(widget.value || "{}"); } catch {}
  const poolData = await getNodeAssetPool(node, lane);
  const categories = selected.__randomCategories?.[lane];
  let pool = poolData.filter(asset => matchesRandomCategories(asset, lane, categories, selected));
  pool = randomScopedPool(pool, lane, selected);
  if (lane === "pose") pool = pool.filter(asset => selected.__poseAngleFilter === "全部" || asset.views?.some(view => view.angle === (selected.__poseAngleFilter || "正面")));
  if (lane === "hairstyle" && selected.__hairColorFilter !== "全部") pool = pool.filter(asset => asset.views?.some(view => view.angle === (selected.__hairColorFilter || "棕发")));
  if (lane === "clothing" && selected.__hanfuViewFilter !== "全部") pool = pool.filter(asset => asset.category !== "汉服" || asset.views?.some(view => view.angle === (selected.__hanfuViewFilter || "正面")));
  if (!pool.length) { reportRandomSkip(lane, selected, poolData.length); return; }
  const asset = { ...pool[Math.floor(Math.random() * pool.length)], x: 50, y: 50, zoom: 100, effects: selected[lane]?.effects };
  if (lane === "pose") choosePoseRandomView(asset, selected);
  else chooseGroupedRandomView(asset, lane, selected);
  const preset = readCropPreset(selected.__cropPresets?.[lane]);
  if (preset) {
    asset.rect = [...preset.rect];
    asset.cropEnabled = preset.cropEnabled;
    asset.previewUrl = `/posewear/crop-preview?${new URLSearchParams({ path: asset.path, rect: asset.rect.join(",") })}`;
  }
  selected[lane] = asset;
  widget.value = JSON.stringify(selected); widget.callback?.(widget.value);
  try { const key = `time-cloth-node-${node.id}`, state = JSON.parse(localStorage.getItem(key) || "{}"); state.selection_json = widget.value; localStorage.setItem(key, JSON.stringify(state)); } catch {}
  node.graph?.change(); node.setDirtyCanvas(true, true); renderNodePreview(node);
}

async function randomizeEnabledNodeAssets(node) {
  const widget = node.widgets?.find(w => w.name === "selection_json");
  if (!widget) return;
  const lanes = CATS.map(([lane]) => lane).filter(lane => !!node.widgets?.find(w => w.name === `random_${lane}`)?.value);
  if (!lanes.length) { console.warn("[Time-CharStudio] 随机搭配：没有任何分类勾选「每次生成随机」。"); return; }
  let selected = {};
  try { selected = JSON.parse(widget.value || "{}"); } catch {}
  const pools = await Promise.all(lanes.map(lane => getNodeAssetPool(node, lane)));
  lanes.forEach((lane, index) => {
    const categories = selected.__randomCategories?.[lane];
    let pool = pools[index].filter(asset => matchesRandomCategories(asset, lane, categories, selected));
    pool = randomScopedPool(pool, lane, selected);
    if (lane === "pose") pool = pool.filter(asset => selected.__poseAngleFilter === "全部" || asset.views?.some(view => view.angle === (selected.__poseAngleFilter || "正面")));
    if (lane === "hairstyle" && selected.__hairColorFilter !== "全部") pool = pool.filter(asset => asset.views?.some(view => view.angle === (selected.__hairColorFilter || "棕发")));
    if (lane === "clothing" && selected.__hanfuViewFilter !== "全部") pool = pool.filter(asset => asset.category !== "汉服" || asset.views?.some(view => view.angle === (selected.__hanfuViewFilter || "正面")));
    if (!pool.length) { reportRandomSkip(lane, selected, pools[index].length); return; }
    const asset = { ...pool[Math.floor(Math.random() * pool.length)], x: 50, y: 50, zoom: 100, effects: selected[lane]?.effects };
    if (lane === "pose") choosePoseRandomView(asset, selected);
    else chooseGroupedRandomView(asset, lane, selected);
    const preset = readCropPreset(selected.__cropPresets?.[lane]);
    if (preset) {
      asset.rect = [...preset.rect];
      asset.cropEnabled = preset.cropEnabled;
      asset.previewUrl = `/posewear/crop-preview?${new URLSearchParams({ path: asset.path, rect: asset.rect.join(",") })}`;
    }
    selected[lane] = asset;
  });
  selected.__randomFlags = Object.fromEntries(CATS.map(([lane]) => [lane, !!node.widgets?.find(w => w.name === `random_${lane}`)?.value]));
  widget.value = JSON.stringify(selected); widget.callback?.(widget.value);
  try { const key = `time-cloth-node-${node.id}`, state = JSON.parse(localStorage.getItem(key) || "{}"); state.selection_json = widget.value; localStorage.setItem(key, JSON.stringify(state)); } catch {}
  node.graph?.change(); node.setDirtyCanvas(true, true); renderNodePreview(node);
}

function randomScopeViews(asset, lane, selected) {
  const scope = selected.__randomPaths?.[lane];
  if (!Array.isArray(scope)) return null;
  if (asset.views?.length) return asset.views.filter(view => scope.includes(view.path));
  return scope.includes(asset.path) ? null : [];
}

function choosePoseRandomView(asset, selected) {
  const requestedAngle = selected.__poseAngleFilter || "正面";
  const scopedViews = randomScopeViews(asset, "pose", selected);
  const views = scopedViews || asset.views || [];
  const view = requestedAngle === "全部"
    ? views[Math.floor(Math.random() * views.length)]
    : views.find(option => option.angle === requestedAngle);
  if (!view) return;
  asset.basePath = asset.path;
  asset.currentView = view.path;
  asset.path = view.path;
  asset.url = view.thumb || view.url;
  asset.imageUrl = view.url;
  asset.depth = !!selected.pose?.depth;
}

function chooseGroupedRandomView(asset, lane, selected) {
  const requested = lane === "hairstyle" ? selected.__hairColorFilter || "棕发" : lane === "clothing" && asset.category === "汉服" ? selected.__hanfuViewFilter || "正面" : "";
  if (!requested) return;
  const scopedViews = randomScopeViews(asset, lane, selected);
  const candidateViews = scopedViews || asset.views || [];
  const matchingViews = requested === "全部" ? candidateViews : candidateViews.filter(option => option.angle === requested);
  const view = matchingViews[Math.floor(Math.random() * matchingViews.length)];
  if (!view) return;
  asset.basePath = asset.path;
  asset.currentView = view.path;
  asset.path = view.path;
  asset.url = view.thumb || view.url;
  asset.imageUrl = view.url;
}

function syncNodeRandomFlags(node) {
  const selectedWidget = node.widgets?.find(w => w.name === "selection_json");
  if (!selectedWidget) return;
  let selected = {};
  try { selected = JSON.parse(selectedWidget.value || "{}"); } catch {}
  selected.__randomFlags = Object.fromEntries(CATS.map(([lane]) => [lane, !!node.widgets?.find(w => w.name === `random_${lane}`)?.value]));
  selectedWidget.value = JSON.stringify(selected); selectedWidget.callback?.(selectedWidget.value);
  try {
    const key = `time-cloth-node-${node.id}`, state = JSON.parse(localStorage.getItem(key) || "{}");
    state.selection_json = selectedWidget.value; localStorage.setItem(key, JSON.stringify(state));
  } catch {}
}

app.registerExtension({
  name: "posewear.studio",
  async setup() {
    const style = document.createElement("link"); style.rel = "stylesheet"; style.href = new URL("./posewear.css", import.meta.url); document.head.append(style);
    const polish = document.createElement("link"); polish.rel = "stylesheet"; polish.href = new URL("./posewear-overrides.css", import.meta.url); document.head.append(polish);
  },
  nodeCreated(node) {
    if (node.comfyClass !== "TimeCharStudio") return;
    node.outputs = (node.outputs || []).filter(output => !["prompt", "width", "height"].includes(String(output.name || output.label || "").toLowerCase()));
    const hiddenNames = ["selection_json", "prompt", "width", "height", ...CATS.map(([id]) => `random_${id}`)];
    for (const w of node.widgets || []) if (hiddenNames.includes(w.name)) { w.hidden = true; w.computeSize = () => [0, -4]; }
    const panel = document.createElement("section"); panel.className = "tc-node-panel";
    panel.innerHTML = `<div class="tc-node-toolbar"><b>已选参考图</b><div><button class="tc-randomize-enabled" type="button">随机搭配</button><button class="tc-open-workbench">打开工作台</button></div></div><div class="tc-node-grid">${CATS.map(([id, label]) => `<article class="tc-preview-card" data-lane="${id}"><div class="tc-preview-image" tabindex="0" role="button" aria-label="${label}预览，使用方向键切换素材"><img hidden><span class="tc-preview-empty">未选择</span><button class="tc-preview-random" type="button" title="随机选择${label}">随机</button><div class="tc-preview-arrows"><button type="button" data-move="-1" title="上一个素材">‹</button><button type="button" data-move="1" title="下一个素材">›</button><button type="button" data-category="-1" title="上一个分类">⌃</button><button type="button" data-category="1" title="下一个分类">⌄</button></div></div><div class="tc-preview-meta"><b>${label}</b><small class="tc-preview-dimensions">—</small><label title="每次生成随机"><input type="checkbox">每次生成随机</label></div></article>`).join("")}</div>`;
    node.__timeClothPreview = panel;
    panel.querySelector(".tc-open-workbench").onclick = () => makeDialog(node);
    panel.querySelector(".tc-randomize-enabled").onclick = () => void randomizeEnabledNodeAssets(node);
    panel.addEventListener("click", e => {
      const card = e.target.closest(".tc-preview-card"); if (!card) return;
      const random = e.target.closest(".tc-preview-random"), move = e.target.closest("[data-move]"), category = e.target.closest("[data-category]");
      if (!random && !move && !category) return;
      e.preventDefault(); e.stopPropagation();
      const lane = card.dataset.lane;
      if (random) void randomizeNodeAsset(node, lane);
      else if (move) void moveNodeAsset(node, lane, Number(move.dataset.move));
      else if (category) void moveNodeAsset(node, lane, 0, Number(category.dataset.category));
    });
    panel.addEventListener("change", e => {
      const card = e.target.closest(".tc-preview-card"); if (!card) return;
      const w = node.widgets?.find(x => x.name === `random_${card.dataset.lane}`);
      if (w) { w.value = e.target.checked; w.callback?.(w.value); }
      syncNodeRandomFlags(node);
      node.graph?.change(); node.setDirtyCanvas(true, true);
    });
    panel.addEventListener("dblclick", e => {
      if (e.target.closest(".tc-preview-random, .tc-preview-arrows")) return;
      const card = e.target.closest(".tc-preview-image")?.closest(".tc-preview-card");
      if (card?.dataset.path) makeDialog(node, { lane: card.dataset.lane, path: card.dataset.path });
    });
    panel.addEventListener("keydown", e => {
      const card = e.target.closest(".tc-preview-image")?.closest(".tc-preview-card");
      if (!card) return;
      const commands = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
      const command = commands[e.key]; if (!command) return;
      e.preventDefault(); e.stopPropagation();
      void moveNodeAsset(node, card.dataset.lane, command[0], command[1]);
    });
    const dom = node.addDOMWidget("timecloth_preview", "div", panel, { serialize: false, hideOnZoom: false, getMinHeight: () => 240 });
    // NEVER derive the widget height from a LIVE DOM measurement on every
    // layout pass. `panel.scrollHeight` changes when the browser tab / workflow
    // page is hidden and shown again (the grid is container-query based and
    // images reflow), and LiteGraph grows the node whenever widget
    // contentHeight > bodyHeight — so the node gained a green strip on every
    // page switch. Measure ONCE (lazily) and cache it forever; fall back to
    // the fixed height of the 3-column / 2-row grid in posewear.css.
    let panelH = 0;
    dom.computeSize = width => {
      if (!panelH) {
        const measured = panel.scrollHeight;
        panelH = measured > 240 ? Math.round(measured) + 8 : 480;
      }
      return [width, panelH];
    };
    renderNodePreview(node);
    const executed = node.onExecuted;
    node.onExecuted = function (message) {
      executed?.apply(this, arguments);
      const actual = message?.timecharstudio_selection || [];
      // Write the backend's per-run picks back so the Studio/board and saved
      // workflow stay in sync with what the node actually rendered this run.
      syncRunSelectionToWidget(node, actual);
      renderNodePreview(node, actual);
    };
    const configured = node.onConfigure;
    node.onConfigure = function () {
      configured?.apply(this, arguments);
      for (const lane of CATS.map(([id]) => id)) {
        const w = node.widgets?.find(x => x.name === `random_${lane}`);
        if (w && typeof w.value !== "boolean") w.value = false;
      }
      renderNodePreview(node);
      // Restore a sane height only when the saved size is clearly broken
      // (inflated by the old scrollHeight feedback loop). Never grow it here.
      if (Array.isArray(this.size) && this.size[1] > 1000) {
        this.setSize?.([Math.max(720, this.size[0]), 760]);
      }
    };
    // Force the single measurement now, then set the initial size from the
    // cached value so this node and its widget always agree.
    dom.computeSize(720);
    node.setSize([720, Math.max(390, panelH + 105)]);
    // Warm the local lane cache in the background so the first random/navigation click is immediate.
    for (const [lane] of CATS) void getNodeAssetPool(node, lane);
  },
});
