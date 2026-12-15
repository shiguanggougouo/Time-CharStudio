# Copyright (c) 2026 shiguanggougouo
# Licensed under the Time image / Time CharStudio Personal Use License (see LICENSE).
# Use is permitted; modifying or redistributing as another node/package
# without prior written permission is prohibited.
# https://github.com/shiguanggougouo/Time-CharStudio

"""Local GHIL gallery API used by the Time CharStudio workbench."""
import json
import io
import re
import os
import asyncio
import threading
from functools import lru_cache
from pathlib import Path
from urllib.parse import quote, urlsplit

from aiohttp import web
from PIL import Image
from server import PromptServer

from .nodes import EXTS, LANES, ROOT, asset_metadata_path, asset_root, asset_root_info, catalog_root, reset_asset_root, set_asset_root, _download_external_costume, _download_external_light, _download_external_scene, _external_costume_categories, _external_costume_index, _external_costume_record, _external_light_index, _external_light_record, _external_scene_index, _external_scene_record, _load_image, _open_asset_image, _pose_variant_path, _remote_cache_path
try:
    from . import auto_setup as _auto_setup
except ImportError:  # pragma: no cover
    _auto_setup = None

@PromptServer.instance.routes.get("/posewear/autosetup-status")
async def _autosetup_status(request):
    """Progress of background cutout dependency install / model download."""
    data = _auto_setup.get_status() if _auto_setup else {}
    return web.json_response(data)

_GALLERY = {
    "person": ("portrait", "人像"),
    "clothing": ("costume", "服装"),
    "pose": ("pose", "姿势"),
    "hairstyle": ("hair", "发型"),
    "scene": ("Scene", "场景"),
    "other": ("自定义/其它素材", "其它素材"),
}
_CUSTOM = {"person": "人像", "clothing": "服装", "pose": "姿势", "hairstyle": "发型", "scene": "场景", "other": "其它素材"}
_COLORS = {"黑色", "白色", "棕色", "象牙白", "米色", "灰色", "红色", "金色", "蓝色", "藏青", "银色", "粉色", "绿色", "薄荷", "黄色", "紫色", "橙色", "卡其", "酒红"}
_ITEMS = {"半身裙", "连衣裙", "靴子", "凉鞋", "长筒袜", "吊带", "连裤袜", "开衫", "夹克", "长裤", "高跟鞋", "短裤", "大衣", "文胸", "运动鞋", "衬衫", "针织衫", "泳装", "外套", "牛仔裤", "短裙", "套装"}

_PRIMARY = {"person": "分区", "clothing": "一级分类", "pose": "体系", "hairstyle": "一级分类", "scene": "文件夹", "other": "文件夹"}
_THIRD = {"person": "发长", "clothing": "分类", "pose": "姿势分类", "hairstyle": "发型", "scene": "分类", "other": "分类"}
_INTERNAL_DIRS = {"img", "thumbs", "data", "depth", "nsfw", "18+"}

# ---- Gallery list cache ----------------------------------------------------
# Building a lane's item list rescans the whole asset tree (tens of thousands
# of stat/resolve calls) and parses several large metadata JSONs.  The result
# only changes when files or metadata are added/removed/edited, so we cache it
# per lane and rebuild only when a cheap mtime signature changes.
_GALLERY_CACHE = {}
_GALLERY_CACHE_LOCK = threading.RLock()
_SIGNATURE_TTL = 1.5  # seconds; filesystem edits made outside the UI show up within this window
_SIGNATURE_CACHE = {}


def _tree_signature(root):
    """Cheap fingerprint of a directory tree: relative path + mtime + size.

    Uses os.scandir (no per-entry pathlib.resolve) so it stays fast even for
    thousands of files.  Returns a tuple, or an empty marker if absent.
    """
    root = Path(root)
    if not root.is_dir():
        return ("!",)
    parts = []
    stack = [root]
    try:
        while stack:
            current = stack.pop()
            with os.scandir(current) as entries:
                for entry in entries:
                    try:
                        info = entry.stat(follow_symlinks=False)
                    except OSError:
                        continue
                    parts.append((entry.path[len(str(root)):], info.st_mtime_ns, info.st_size if entry.is_file(follow_symlinks=False) else -1))
                    if entry.is_dir(follow_symlinks=False):
                        stack.append(Path(entry.path))
    except OSError:
        return ("!", os.path.getmtime(root) if root.exists() else 0)
    return tuple(sorted(parts))


def _file_signature(path):
    path = Path(path)
    try:
        stat = path.stat()
        return (stat.st_mtime_ns, stat.st_size)
    except OSError:
        return None


def _gallery_signature(lane):
    """Everything that can change a lane's generated item list."""
    folder_name, custom_name = _GALLERY[lane]
    folder = asset_root() / folder_name
    sig = {
        "tree": _tree_signature(folder),
        "custom": _tree_signature(asset_root() / "自定义" / custom_name),
        "thumbs": _tree_signature(asset_root() / "thumbs" / folder_name),
    }
    # Metadata JSON files consumed by _metadata / external indexes / catalogs.
    data_dir = catalog_root()
    meta_names = {
        "pose": ("pose-zh.json",),
        "clothing": ("costume-zh.json", "costume-gia-anime-zh.json", "costume-shisei-zh.json", "costume-anime-zh.json"),
        "person": ("portrait-zh.json",),
        "hairstyle": (),
    }.get(folder_name.casefold(), ())
    sig["meta"] = tuple(_file_signature(data_dir / name) for name in meta_names)
    sig["asset_meta"] = _file_signature(asset_metadata_path())
    # Local cache of remote catalog thumbnails decides whether URLs point local.
    if lane == "scene":
        sig["cache"] = _tree_signature(asset_root() / "thumbs" / "Scene")
        sig["catalog"] = _file_signature(ROOT / "data" / "shisei-scenes.json")
    elif lane == "other":
        sig["cache"] = _tree_signature(asset_root() / "thumbs" / "other" / "Lighting")
        sig["catalog"] = _file_signature(ROOT / "data" / "shisei-lights.json")
    elif lane in ("clothing", "hairstyle", "pose"):
        sig["cache"] = _tree_signature(asset_root() / "thumbs" / "hair")
        sig["cache2"] = _tree_signature(asset_root() / "thumbs" / "costume")
        if lane == "pose":
            sig["cache3"] = _tree_signature(asset_root() / "thumbs" / "pose" / "animepose")
    return sig


def _gallery_signature_throttled(lane):
    """Recompute the signature at most once per TTL window.

    UI writes invalidate the cache explicitly, so the signature only needs to
    detect out-of-band filesystem changes. Throttling keeps repeated opens a
    pure in-memory hit.
    """
    import time
    now = time.monotonic()
    with _GALLERY_CACHE_LOCK:
        entry = _SIGNATURE_CACHE.get(lane)
        if entry and now - entry[0] < _SIGNATURE_TTL:
            return entry[1]
    sig = _gallery_signature(lane)
    with _GALLERY_CACHE_LOCK:
        _SIGNATURE_CACHE[lane] = (now, sig)
    return sig


def _gallery_items_cached(lane):
    sig = _gallery_signature_throttled(lane)
    with _GALLERY_CACHE_LOCK:
        cached = _GALLERY_CACHE.get(lane)
        if cached and cached[0] == sig:
            return cached[1]
    items = _gallery_items(lane)
    with _GALLERY_CACHE_LOCK:
        _GALLERY_CACHE[lane] = (sig, items)
    return items


def _gallery_folders_cached(lane):
    # Folder list must notice directories created outside the UI (Explorer /
    # Finder / network share), so key it by the same filesystem signature as
    # the item list instead of caching it forever.
    sig = _gallery_signature_throttled(lane)
    with _GALLERY_CACHE_LOCK:
        cached = _GALLERY_CACHE.get(("folders", lane))
        if cached and cached[0] == sig:
            return cached[1]
    folders = _gallery_folders(lane)
    with _GALLERY_CACHE_LOCK:
        _GALLERY_CACHE[("folders", lane)] = (sig, folders)
    return folders


def _invalidate_gallery(lane=None):
    with _GALLERY_CACHE_LOCK:
        if lane is None:
            _GALLERY_CACHE.clear()
            _SIGNATURE_CACHE.clear()
        else:
            _GALLERY_CACHE.pop(lane, None)
            _GALLERY_CACHE.pop(("folders", lane), None)
            _SIGNATURE_CACHE.pop(lane, None)


def _thumbnail_path(path):
    return (asset_root() / "thumbs" / path.resolve().relative_to(asset_root()).with_suffix(".webp")).resolve()


def _ensure_thumbnail(path):
    target = _thumbnail_path(path)
    if target.is_file():
        return target
    target.parent.mkdir(parents=True, exist_ok=True)
    try:
        with Image.open(path) as source:
            image = source.convert("RGB")
            image.thumbnail((360, 480), Image.Resampling.LANCZOS)
            image.save(target, format="WEBP", quality=78, method=4)
        return target
    except (OSError, ValueError):
        return None


def _gallery_folders(lane):
    gallery_name, custom_name = _GALLERY[lane]
    root = asset_root() / gallery_name
    values, locations = [], {}
    if root.is_dir() and "自定义" not in root.relative_to(asset_root()).parts:
        for child in root.iterdir():
            if child.is_dir() and child.name.casefold() not in _INTERNAL_DIRS:
                values.append(child.name)
                locations[child.name] = "gallery-root"
    custom = asset_root() / "自定义" / custom_name
    if custom.is_dir():
        for child in custom.iterdir():
            if child.is_dir():
                values.append(child.name)
                locations[child.name] = "gallery-custom"
    if lane == "other":
        values.append("光线")
        locations["光线"] = "gallery-custom"
    return sorted(set(values), key=str.casefold), locations


def _custom_keywords(stem):
    """Split a user-uploaded filename into (Chinese description, English keywords).

    Convention: ``名字-中文_English`` -> ``("中文", "English")``.
    The part after the first underscore is kept verbatim, so dots such as
    ``Bust.girl`` survive. Older ``名字-中文`` files keep the same text in both
    fields for backward compatibility.
    """
    if "-" not in stem:
        return "", ""
    tail = stem.split("-", 1)[1].strip()
    if not tail:
        return "", ""
    if "_" in tail:
        chinese, english = tail.split("_", 1)
        return chinese.strip(), english.strip()
    return tail, tail


def _asset_entry(path, label, thumb=None, category="", description="", facets=None, keywords="", views=None):
    rel = path.relative_to(asset_root()).as_posix()
    thumb = thumb if thumb and thumb.is_file() else _ensure_thumbnail(path)
    thumb_rel = thumb.relative_to(asset_root()).as_posix() if thumb and thumb.is_file() else rel
    inferred_zh, inferred_en = _custom_keywords(path.stem) if not description and not keywords else ("", "")
    if inferred_zh:
        description = description or inferred_zh
    if inferred_en:
        keywords = keywords or inferred_en
    return {
        "name": label or path.stem,
        "category": category,
        "facets": facets or ({"文件夹": [category]} if category else {}),
        "description": description,
        "keywords": keywords,
        "path": str(path.resolve()),
        "url": "/posewear/asset?path=" + quote(thumb_rel, safe=""),
        "imageUrl": "/posewear/asset?path=" + quote(rel, safe=""),
        "views": views or [],
    }


def _asset_metadata_key(lane, path):
    light = _external_light_record(path) if str(path).startswith("https://") else None
    if light:
        return f"{lane}:shisei-light:{light.get('id', '')}"
    scene = _external_scene_record(path) if str(path).startswith("https://") else None
    if scene:
        return f"{lane}:shisei-scene:{scene.get('id', '')}"
    record = _external_costume_record(path) if str(path).startswith("https://") else None
    if record:
        return f"{lane}:external:{record.get('id', '')}"
    return f"{lane}:{Path(path).resolve().relative_to(asset_root()).as_posix()}"


def _catalog_ref(url):
    """Return a local cached path for a catalogue image when available,

    otherwise an /posewear/asset route pointing at the remote URL so the
    backend downloads and caches it on first use."""
    if not url:
        return url
    if str(url).startswith("https://"):
        cached = _remote_cache_path(url, "catalog")
        if cached.is_file():
            return "/posewear/asset?path=" + quote(cached.relative_to(asset_root()).as_posix(), safe="")
        return "/posewear/asset?path=" + quote(url, safe="")
    return url


def _resolve_asset(raw, allow_plugin=False):
    raw = str(raw or "")
    if raw.startswith("https://"):
        return raw if (_external_costume_record(raw) or _external_scene_record(raw) or _external_light_record(raw)) else None
    candidate = Path(raw)
    path = candidate.resolve() if candidate.is_absolute() else (asset_root() / raw).resolve()
    roots = (asset_root(), ROOT.resolve()) if allow_plugin else (asset_root(),)
    return path if any(root in path.parents for root in roots) else None


def _metadata(folder):
    data_dir = catalog_root()
    if not data_dir.is_dir():
        return {}
    result = {}
    metadata_files = {
        "pose": ("pose-zh.json",),
        "costume": ("costume-zh.json", "costume-gia-anime-zh.json", "costume-shisei-zh.json", "costume-anime-zh.json"),
        "portrait": ("portrait-zh.json",),
    }.get(folder.name.casefold(), ())
    for file in (data_dir / name for name in metadata_files):
        try:
            rows = json.loads(file.read_text(encoding="utf-8-sig"))
        except (OSError, ValueError):
            continue
        if not isinstance(rows, list):
            continue
        for row in rows:
            if isinstance(row, dict) and row.get("id"):
                tags = row.get("标签", [])
                if not isinstance(tags, list):
                    tags = []
                if folder.name.casefold() == "costume":
                    source = str(row.get("source") or "")
                    if source in {"charadb", "gia-anime"}:
                        category, clothing_category = _external_costume_categories(row)
                    else:
                        category = str(row.get("一级分类") or "现实").strip()
                        clothing_category = str(row.get("分类") or "").strip()
                elif folder.name == "pose":
                    category = str(row.get("体系") or "").strip()
                elif folder.name.casefold() == "portrait":
                    category = str(row.get("分区") or "").strip()
                elif folder.name.casefold() == "hair":
                    category = str(row.get("发长") or "").strip()
                else:
                    category = str(row.get("分类") or "").strip()
                if folder.name.casefold() == "costume":
                    source_type = category
                    if source not in {"charadb", "gia-anime"} and str(row.get("分类") or "").strip() == "中国历代":
                        source_type = "汉服"
                    facets = {"一级分类": [source_type], "分类": [clothing_category], "颜色": [x for x in tags if x in _COLORS], "单品": [x for x in tags if x in _ITEMS]}
                elif folder.name.casefold() == "portrait":
                    facets = {"分区": [str(row.get("分区") or "").strip()], "发长": [str(row.get("发长") or "").strip()], "发型": [str(row.get("发型名称") or "").strip()]}
                elif folder.name.casefold() == "hair":
                    facets = {"发长": [str(row.get("发长") or "").strip()], "发型": [str(row.get("发型名称") or "").strip()]}
                    facets["一级分类"] = ["现实"]
                elif folder.name == "pose":
                    facets = {"体系": [str(row.get("体系") or "").strip()], "姿势分类": [str(row.get("分类") or "").strip()], "角度": [str(row.get("角度") or "").strip()]}
                else:
                    facets = {"分类": [category]}
                row_id = str(row["id"])
                raw_search = str(row.get("search") or row.get("检索") or " ".join(map(str, tags)))
                clean_search = raw_search.removeprefix(row_id).strip(" ·|,，;；")
                clean_search = re.sub(r"^(?:[A-Za-z]{1,4}-)?[a-f0-9]{8,}\b\s*", "", clean_search, count=1, flags=re.IGNORECASE).strip(" ·|,，;；")
                if folder.name == "pose":
                    # The pose catalog's search string is ID + Chinese descriptive
                    # labels, not an English prompt. Keep the readable Chinese part
                    # as the description and never expose the ID as a keyword.
                    description = " · ".join(str(row.get(key, "")).strip() for key in ("体系", "分类", "姿势名称") if row.get(key))
                    search = description
                    facets = {"体系": [str(row.get("体系") or "").strip()], "姿势分类": [str(row.get("分类") or "").strip()], "角度": [str(row.get("角度") or "").strip()]}
                    prompt = str(row.get("英文关键词") or row.get("prompt") or row.get("english_prompt") or _translate_terms((row.get("体系"), row.get("分类"), row.get("姿势名称"), row.get("角度"))) or "pose reference")
                elif folder.name.casefold() == "portrait":
                    description = " · ".join(str(row.get(key, "")).strip() for key in ("分区", "发长", "发型名称") if row.get(key))
                    search = description
                    prompt = str(row.get("英文关键词") or row.get("prompt") or row.get("english_prompt") or _translate_terms((row.get("分区"), row.get("发长"), row.get("发型名称"))) or "portrait reference")
                else:
                    description = " · ".join(map(str, tags[:8])) or str(row.get("title") or "")
                    search = clean_search
                    prompt = str(row.get("英文关键词") or row.get("prompt") or row.get("english_prompt") or row.get("关键词") or _translate_terms(tags[:8]))
                detail_row = dict(row)
                if folder.name.casefold() == "costume" and source in {"charadb", "gia-anime"}:
                    detail_row["一级分类"] = category
                    detail_row["分类"] = clothing_category
                result[row_id.casefold()] = {
                    "category": category,
                    "facets": {key: [value for value in values if value] for key, values in facets.items() if any(values)},
                    "name": str(row.get("name_zh") or row.get("title") or row.get("服装名称") or row.get("姿势名称") or row.get("发型名称") or (" · ".join(map(str, tags[:4])) if tags else row["id"])),
                    "description": description,
                    "search": search,
                    "keywords": prompt,
                    "details": detail_row,
                }
    return result


def _gallery_items(lane):
    folder_name, custom_name = _GALLERY[lane]
    folder = asset_root() / folder_name
    items = []
    known_metadata = _metadata(folder)
    # Curated galleries use img/ and thumbs/. Match thumbnails by relative path,
    # never by stem alone: costume has same-named thumbs in Cartoon/ and the
    # real-photo root, and a stem map lets the wrong one win.
    image_dir = folder / "img"
    if not image_dir.is_dir():
        image_dir = folder
    if image_dir.is_dir():
        labels = known_metadata
        thumbs = asset_root() / "thumbs" / folder_name
        thumb_map = {
            p.relative_to(thumbs).with_suffix("").as_posix().casefold(): p
            for p in thumbs.rglob("*")
            if thumbs.is_dir() and p.is_file() and p.suffix.lower() in EXTS
        }
        pose_groups = {}
        seen_pose_groups = set()
        if lane == "pose":
            for info in labels.values():
                detail = info.get("details", {})
                group_key = (detail.get("体系"), detail.get("姿势编号"))
                if all(group_key):
                    pose_groups.setdefault(group_key, []).append(detail)
        for path in sorted(image_dir.rglob("*")):
            relative_parts = {part.casefold() for part in path.relative_to(folder).parts}
            if not path.is_file() or path.suffix.lower() not in EXTS or "depth" in relative_parts or "nsfw" in relative_parts or "18+" in relative_parts:
                continue
            thumb_key = path.relative_to(image_dir).with_suffix("").as_posix().casefold()
            thumb = thumb_map.get(thumb_key)
            info = labels.get(path.stem.casefold(), {})
            details = info.get("details", {})
            if lane == "pose" and details.get("体系") in {"全身单人・性感系", "双人缠绵"}:
                continue
            group_key = (details.get("体系"), details.get("姿势编号")) if lane == "pose" else None
            if group_key and group_key in seen_pose_groups:
                continue
            if group_key:
                seen_pose_groups.add(group_key)
            views = []
            if lane == "pose" and details:
                for view in sorted(pose_groups.get((details.get("体系"), details.get("姿势编号")), []), key=lambda row: (row.get("角度") != "正面", row.get("角度", ""))):
                    view_path = image_dir / Path(str(view.get("原图", ""))).name
                    if view_path.is_file():
                        depth_path = asset_root() / "pose" / "depth" / f"{view_path.stem}.webp"
                        white_thumb = _ensure_thumbnail(view_path)
                        depth_thumb = _ensure_thumbnail(depth_path) if depth_path.is_file() else None
                        white_url = "/posewear/asset?path=" + quote(view_path.relative_to(asset_root()).as_posix(), safe="")
                        thumb_url = "/posewear/asset?path=" + quote(white_thumb.relative_to(asset_root()).as_posix(), safe="") if white_thumb else white_url
                        views.append({"angle": view.get("角度", ""), "path": str(view_path.resolve()), "url": white_url, "thumb": thumb_url, "depthUrl": "/posewear/asset?path=" + quote(depth_path.relative_to(asset_root()).as_posix(), safe="") if depth_path.is_file() else white_url, "depthThumbUrl": "/posewear/asset?path=" + quote(depth_thumb.relative_to(asset_root()).as_posix(), safe="") if depth_thumb else thumb_url})
                if views:
                    path = Path(views[0]["path"])
                    thumb = thumb_map.get(path.relative_to(image_dir).with_suffix("").as_posix().casefold(), thumb)
            items.append(_asset_entry(path, info.get("name", path.stem), thumb, info.get("category", "").strip(), info.get("description", ""), info.get("facets", {}), info.get("keywords", ""), views))

    # The anime costume catalogs contain source URLs and metadata only; images
    # remain hosted by their original providers and are never copied locally.
    if lane == "clothing":
        for info in known_metadata.values():
            details = info.get("details", {}) if isinstance(info.get("details"), dict) else {}
            original = str(details.get("原图") or "")
            if details.get("source") not in {"charadb", "gia-anime"} or not _external_costume_record(original):
                continue
            facets = {key: list(values) for key, values in info.get("facets", {}).items()}
            facets["来源"] = [str(details.get("来源") or details.get("source"))]
            thumb = str(details.get("缩略图") or details.get("预览图") or original)
            items.append({
                "name": info.get("name") or details.get("服装名称") or details.get("id"),
                "category": str(details.get("一级分类") or "二次元"),
                "facets": facets,
                "description": info.get("description", ""),
                "keywords": info.get("keywords", ""),
                "path": original,
                "url": _catalog_ref(thumb),
                "imageUrl": original,
                "source": details.get("来源") or details.get("source"),
                "sourceUrl": details.get("来源地址") or "",
            })

    # CharaDB hairstyle and pose references are served by their original site.
    # Keep only the CC0 metadata index locally; never mirror the image files.
    external_rows = [row for row in _external_costume_index().values() if row.get("catalog")]
    if lane == "scene":
        try:
            scene_catalog = json.loads((ROOT / "data" / "shisei-scenes.json").read_text(encoding="utf-8-sig"))
        except (OSError, ValueError):
            scene_catalog = {}
        scene_categories = {
            row.get("key"): str(row.get("name", {}).get("zh") or row.get("key") or "")
            for row in scene_catalog.get("cats", []) if isinstance(row, dict)
        }
        view_labels = {"eye": "平视", "above": "俯视", "below": "仰视"}
        for details in scene_catalog.get("items", []) if isinstance(scene_catalog, dict) else ():
            if not isinstance(details, dict):
                continue
            views = []
            for view_key, filename in zip(scene_catalog.get("views", []), details.get("v", [])):
                if not filename:
                    continue
                full = f"https://shisei-media.indaloop.app/images/scene/plain/w900/{filename}"
                thumb_remote = f"https://shisei-media.indaloop.app/images/scene/plain/w300/{filename}"
                if not _external_scene_record(full):
                    continue
                # Once cached, serve the thumbnail from thumbs/Scene/w300 directly;
                # otherwise keep the remote URL so the asset route downloads it.
                thumb_file = _remote_cache_path(thumb_remote, "Scene")
                thumb_ref = thumb_file.relative_to(asset_root()).as_posix() if thumb_file.is_file() else thumb_remote
                views.append({
                    "angle": view_labels.get(view_key, view_key), "path": full,
                    "url": "/posewear/asset?path=" + quote(full, safe=""),
                    "thumb": "/posewear/asset?path=" + quote(thumb_ref, safe=""),
                })
            if not views:
                continue
            name = details.get("n", {})
            sub = details.get("sub", {})
            top_category = scene_categories.get(details.get("cat"), "未分类")
            first = views[0]
            facets = {
                "文件夹": ["Shisei 场景"], "场景类型": [top_category],
                "分类": [str(sub.get("zh") or "未分类")],
                "视角": list(dict.fromkeys(view["angle"] for view in views)), "来源": ["Shisei"],
            }
            items.append({
                "name": str(name.get("zh") or details.get("id")), "category": "Shisei 场景",
                "nameEn": str(name.get("en") or details.get("id")),
                "facets": facets,
                "description": f"{top_category} · {sub.get('zh') or '未分类'}",
                "keywords": " ".join((str(name.get("en") or ""), str(sub.get("en") or ""), str(details.get("desc") or ""))).strip(),
                "path": first["path"], "url": first["thumb"], "imageUrl": first["url"], "views": views,
                "source": "Shisei", "sourceUrl": "https://shisei.indaloop.app/scene/",
            })
    elif lane == "other":
        try:
            light_catalog = json.loads((ROOT / "data" / "shisei-lights.json").read_text(encoding="utf-8-sig"))
        except (OSError, ValueError):
            light_catalog = {}
        light_categories = {
            row.get("key"): row.get("name", {})
            for row in light_catalog.get("cats", []) if isinstance(row, dict)
        }
        view_labels = {"front": "正面", "diag": "斜侧", "side": "侧面"}
        for details in light_catalog.get("items", []) if isinstance(light_catalog, dict) else ():
            if not isinstance(details, dict):
                continue
            views = []
            for view_key, filename in zip(light_catalog.get("views", []), details.get("v", [])):
                if not filename:
                    continue
                full = f"https://shisei-media.indaloop.app/images/light/plain/w900/{filename}"
                thumb = f"https://shisei-media.indaloop.app/images/light/plain/w300/{filename}"
                if not _external_light_record(full):
                    continue
                # Serve cached lighting thumbnails from thumbs/other/Lighting/w300;
                # otherwise keep the remote URL so the asset route downloads it once.
                thumb_file = _remote_cache_path(thumb, "Lighting")
                thumb_ref = thumb_file.relative_to(asset_root()).as_posix() if thumb_file.is_file() else thumb
                views.append({
                    "angle": view_labels.get(view_key, view_key), "path": full,
                    "url": "/posewear/asset?path=" + quote(full, safe=""),
                    "thumb": "/posewear/asset?path=" + quote(thumb_ref, safe=""),
                })
            if not views:
                continue
            name, sub = details.get("n", {}), details.get("sub", {})
            category_names = light_categories.get(details.get("cat"), {})
            type_name = str(category_names.get("zh") or "未分类")
            first = views[0]
            facets = {
                "文件夹": ["光线"], "光线类型": [type_name],
                "分类": [str(sub.get("zh") or "未分类")],
                "视角": list(dict.fromkeys(view["angle"] for view in views)), "来源": ["Shisei"],
            }
            items.append({
                "name": str(name.get("zh") or details.get("id")), "nameEn": str(name.get("en") or details.get("id")),
                "category": "光线", "facets": facets,
                "description": f"{type_name} · {sub.get('zh') or '未分类'}",
                "keywords": " ".join((str(name.get("en") or ""), str(sub.get("en") or ""), str(details.get("clause") or ""), str(details.get("desc") or ""))).strip(),
                "path": first["path"], "url": first["thumb"], "imageUrl": first["url"], "views": views,
                "source": "Shisei", "sourceUrl": "https://shisei.indaloop.app/light/",
            })
    elif lane == "hairstyle":
        hair_groups = {}
        for details in external_rows:
            if details.get("catalog") != "hair":
                continue
            group_id = str(details.get("parent") or details.get("id", "").split("-", 1)[0])
            if group_id:
                hair_groups.setdefault(group_id, []).append(details)
        color_order = {"棕发": 0, "黑发": 1, "金发": 2, "粉发": 3, "银发": 4}
        for group in hair_groups.values():
            group.sort(key=lambda row: (color_order.get(str(row.get("发色") or ""), 99), str(row.get("id") or "")))
            details = group[0]
            primary, style = _external_costume_categories(details)
            views = [{
                "angle": str(row.get("发色") or "棕发"), "path": str(row["原图"]),
                "url": str(row["原图"]), "thumb": _catalog_ref(str(row.get("缩略图") or row["原图"])),
            } for row in group if row.get("原图")]
            if not views:
                continue
            colors = list(dict.fromkeys(view["angle"] for view in views))
            facets = {
                "一级分类": [primary], "发型": [style], "发长": [str(details.get("发长") or "其它")],
                "发色": colors, "来源": ["CharaDB"],
            }
            items.append({
                "name": style, "category": primary,
                "facets": facets, "description": f"二次元发型 · {style} · {details.get('发长', '')} · {len(views)}种发色",
                "keywords": " ".join(dict.fromkeys(str(row.get("tags") or "") for row in group)),
                "path": views[0]["path"], "url": views[0]["thumb"], "imageUrl": views[0]["url"], "views": views,
                "source": "charadb", "sourceUrl": details.get("来源地址", ""),
            })
    elif lane == "pose":
        pose_rows = [row for row in external_rows if row.get("catalog") == "pose"]
        children = {}
        for row in pose_rows:
            if row.get("parent"):
                children.setdefault(str(row["parent"]), []).append(row)
        for details in pose_rows:
            if details.get("parent"):
                continue
            group = [details, *children.get(str(details.get("id")), [])]
            views = []
            for row in group:
                original = str(row.get("原图") or "")
                if not original:
                    continue
                views.append({
                    "angle": str(row.get("angle") or "正面"), "path": original,
                    "url": original, "thumb": _catalog_ref(str(row.get("缩略图") or original)),
                })
            if not views:
                continue
            facets = {
                "体系": ["二次元"], "姿势分类": [str(details.get("姿势分类") or "其它")],
                "角度": list(dict.fromkeys(view["angle"] for view in views)), "来源": ["CharaDB"],
            }
            items.append({
                "name": details.get("name_zh") or details.get("id"), "category": "二次元",
                "facets": facets, "description": f"二次元 · {details.get('姿势分类', '')}",
                "keywords": str(details.get("tags") or ""), "path": views[0]["path"],
                "url": views[0]["thumb"], "imageUrl": views[0]["url"], "views": views,
                "source": "charadb", "sourceUrl": details.get("来源地址", ""),
            })

    if lane == "hairstyle":
        for item in items:
            if item.get("source") != "charadb":
                item.setdefault("facets", {}).setdefault("一级分类", ["现实"])

    # Any new top-level category folder beside img/ also appears automatically.
    if folder.is_dir() and "自定义" not in folder.relative_to(asset_root()).parts:
        for category_dir in folder.iterdir():
            if not category_dir.is_dir() or category_dir.name.casefold() in {"img", "thumbs", "data", "depth", "nsfw", "18+"}:
                continue
            category_paths = sorted(category_dir.rglob("*"))
            if lane == "clothing" and category_dir.name.casefold() == "hanfu":
                hanfu_views = {}
                angle_info = {"front": ("正面", 0), "diag": ("斜侧", 1), "side": ("侧面", 2), "back": ("背面", 3)}
                for path in category_paths:
                    if not path.is_file() or path.suffix.lower() not in EXTS:
                        continue
                    match = re.fullmatch(r"costume_(C\d+)_([a-z]+)", path.stem, flags=re.IGNORECASE)
                    if not match or match.group(2).casefold() not in angle_info:
                        continue
                    code, angle_id = match.group(1).upper(), match.group(2).casefold()
                    angle, order = angle_info[angle_id]
                    metadata = known_metadata.get(f"shisei-{code}".casefold(), {})
                    row = metadata.get("details", {}) if isinstance(metadata.get("details"), dict) else {}
                    thumb = _ensure_thumbnail(path)
                    image_url = "/posewear/asset?path=" + quote(path.relative_to(asset_root()).as_posix(), safe="")
                    thumb_url = "/posewear/asset?path=" + quote(thumb.relative_to(asset_root()).as_posix(), safe="") if thumb else image_url
                    hanfu_views.setdefault(code, {"metadata": metadata, "details": row, "views": []})["views"].append({
                        "angle": angle, "order": order, "path": str(path.resolve()), "url": image_url, "thumb": thumb_url,
                    })
                for code, group in sorted(hanfu_views.items()):
                    views = sorted(group["views"], key=lambda view: view["order"])
                    if not views:
                        continue
                    for view in views:
                        view.pop("order", None)
                    metadata = group["metadata"]
                    details = group["details"]
                    facets = {
                        "一级分类": ["汉服"], "分类": ["汉服"],
                        "性别": [tag for tag in details.get("标签", []) if tag in {"男装", "女装"}],
                        "颜色": [tag for tag in details.get("标签", []) if tag in _COLORS],
                        "单品": [tag for tag in details.get("标签", []) if tag in _ITEMS],
                        "朝代": [tag for tag in details.get("标签", []) if tag.endswith(("朝", "代")) or tag in {"夏", "商", "周", "秦", "汉", "唐", "宋", "明", "清"}],
                    }
                    facets = {key: value for key, value in facets.items() if value}
                    first = views[0]
                    items.append({
                        "name": metadata.get("name") or details.get("服装名称") or code,
                        "category": "汉服", "facets": facets,
                        "description": metadata.get("description", ""), "keywords": metadata.get("keywords", ""),
                        "path": first["path"], "url": first["thumb"], "imageUrl": first["url"], "views": views,
                        "source": details.get("来源") or details.get("source", "shisei"),
                        "sourceUrl": details.get("来源地址", ""),
                    })
                continue
            for path in category_paths:
                if path.is_file() and path.suffix.lower() in EXTS:
                    inferred_zh, inferred_en = _custom_keywords(path.stem) if path.stem.casefold() not in known_metadata else ("", "")
                    facets = {_PRIMARY[lane]: [category_dir.name], _THIRD[lane]: [category_dir.name]}
                    items.append(_asset_entry(path, path.stem, category=category_dir.name, description=inferred_zh, keywords=inferred_en, facets=facets))

    # User-added images live in GHIL/自定义/<category>, nested folders are allowed.
    custom_root = asset_root() / "自定义" / custom_name
    if custom_root.is_dir():
        for path in sorted(custom_root.rglob("*")):
            if not path.is_file() or path.suffix.lower() not in EXTS or "thumbs" in path.parts:
                continue
            relative = path.relative_to(custom_root)
            category = relative.parts[0] if len(relative.parts) > 1 else "自定义"
            facets = {_PRIMARY[lane]: [category], _THIRD[lane]: [category], "文件夹": [category]}
            if len(relative.parts) > 2:
                facets["子目录"] = ["/".join(relative.parts[:-1])]
            items.append(_asset_entry(path, path.stem, category=category, facets=facets))
    overrides = _read_asset_metadata()
    for item in items:
        key = _asset_metadata_key(lane, item["path"])
        override = overrides.get(key)
        if isinstance(override, dict):
            if "description" in override:
                item["description"] = override["description"]
            if "keywords" in override:
                item["keywords"] = override["keywords"]
    # A grouped multi-view asset (Hanfu/pose) can collide with a flat entry
    # produced by the generic folder scan: both carry the same first-view
    # path, but only the grouped entry carries `views`. Keep the grouped one,
    # otherwise the UI's path lookup finds the view-less twin and every angle
    # button silently does nothing.
    grouped = {}
    for item in items:
        if item.get("views"):
            grouped.setdefault(str(item["path"]).casefold(), item)
    if grouped:
        items = [
            item for item in items
            if item.get("views") or str(item["path"]).casefold() not in grouped
        ]
    return items


@lru_cache(maxsize=1)
def _english_terms():
    path = catalog_root() / "i18n" / "en" / "terms.json"
    try:
        value = json.loads(path.read_text(encoding="utf-8-sig"))
        return value if isinstance(value, dict) else {}
    except (OSError, ValueError):
        return {}


def _translate_terms(parts):
    """Translate known catalog terms; don't present Chinese search text as English."""
    terms = _english_terms()
    values = [str(part).strip() for part in parts if part and str(part).strip()]
    if not values:
        return ""
    joined = " · ".join(values)
    if joined in terms:
        return str(terms[joined])
    translated = []
    for value in values:
        if value in terms:
            translated.append(str(terms[value]))
            continue
        # Some catalog entries translate a complete phrase while metadata stores
        # its pieces separately. Resolve those known pieces without guessing.
        pieces = [piece.strip() for piece in re.split(r"[・·,，；;（）()]+", value) if piece.strip()]
        known = [str(terms[piece]) for piece in pieces if piece in terms]
        if known:
            translated.extend(known)
    return " · ".join(dict.fromkeys(translated))


def _build_assets_payload(lanes):
    """Synchronous gallery build; always called off the event loop."""
    assets = {lane: _gallery_items_cached(lane) for lane in lanes}
    folders, locations = {}, {}
    for lane in lanes:
        folders[lane], locations[lane] = _gallery_folders_cached(lane)
    return assets, folders, locations


@PromptServer.instance.routes.get("/posewear/assets")
async def list_assets(request):
    selected_lane = request.query.get("lane", "")
    lanes = (selected_lane,) if selected_lane in LANES else LANES
    # The first build scans thousands of files (several seconds). Run it in a
    # worker thread so ComfyUI's event loop / queue stay responsive, and cache
    # the result so subsequent opens are instant.
    assets, folders, locations = await asyncio.to_thread(_build_assets_payload, lanes)
    return web.json_response({"assets": assets, "folders": folders, "folderLocations": locations, "labels": dict(zip(LANES, ("人像", "服装", "姿势", "发型", "场景", "其它素材"))), "translations": _english_terms()})


@PromptServer.instance.routes.post("/posewear/folder/{lane}")
async def create_folder(request):
    lane = request.match_info["lane"]
    if lane not in LANES:
        raise web.HTTPBadRequest(text="unknown lane")
    try:
        payload = await request.json()
    except (ValueError, json.JSONDecodeError):
        raise web.HTTPBadRequest(text="invalid JSON")
    name = str(payload.get("name", "")).strip() if isinstance(payload, dict) else ""
    if not name or name in {".", ".."} or any(char in name for char in "/\\:"):
        raise web.HTTPBadRequest(text="invalid folder name")
    folder = (asset_root() / _GALLERY[lane][0] / name).resolve()
    root = (asset_root() / _GALLERY[lane][0]).resolve()
    if root not in folder.parents:
        raise web.HTTPBadRequest(text="invalid folder name")
    folder.mkdir(parents=True, exist_ok=True)
    _invalidate_gallery(lane)
    assets, folders, locations = await asyncio.to_thread(_build_assets_payload, (lane,))
    return web.json_response({"assets": assets[lane], "folders": folders[lane], "folderLocations": locations[lane]})


def _asset_image_dimensions(path):
    """Read image size off the event loop; remote catalog images may need a download."""
    with _open_asset_image(path) as image:
        return image.size


@PromptServer.instance.routes.get("/posewear/asset-info")
async def get_asset_info(request):
    lane = request.query.get("lane", "")
    if lane not in LANES:
        raise web.HTTPBadRequest(text="unknown lane")
    raw = request.query.get("path", "")
    path = _resolve_asset(raw)
    if not path:
        raise web.HTTPNotFound()
    gallery = asset_root() / _GALLERY[lane][0]
    if isinstance(path, str):
        light = _external_light_record(path)
        if light:
            stored_meta = _read_asset_metadata().get(_asset_metadata_key(lane, path), {})
            try:
                light_data = json.loads((ROOT / "data" / "shisei-lights.json").read_text(encoding="utf-8-sig"))
            except (OSError, ValueError):
                light_data = {}
            category_names = {
                row.get("key"): row.get("name", {})
                for row in light_data.get("cats", []) if isinstance(row, dict)
            }
            names, sub = light.get("n", {}), light.get("sub", {})
            type_names = category_names.get(light.get("cat"), {})
            view_labels = {"front": "正面", "diag": "斜侧", "side": "侧面"}
            width = height = 0
            try:
                width, height = await asyncio.to_thread(_asset_image_dimensions, path)
            except (OSError, ValueError):
                pass
            details = {
                "id": light.get("id", ""), "分类": type_names.get("zh", "未分类"),
                "细分": sub.get("zh", ""), "视角": view_labels.get(light.get("view"), light.get("view", "")),
                "中文名称": names.get("zh", ""), "英文名称": names.get("en", ""),
                "英文光线描述": light.get("desc", ""), "英文提示词片段": light.get("clause", ""),
                "来源": "Shisei · wquguru", "来源地址": "https://shisei.indaloop.app/light/",
                "图片许可": "CC0 1.0 Universal（Shisei 项目声明）",
                "许可说明": "光线参考图由 Shisei 在线源站提供；图片未打包到 Time・角色工坊。",
                "文件名": light.get("filename", Path(urlsplit(path).path).name), "图像格式": "WebP", "资源托管": "Shisei Media（在线）",
            }
            return web.json_response({
                "details": details, "category": "光线",
                "description": stored_meta.get("description", f"{type_names.get('zh') or '未分类'} · {sub.get('zh') or '未分类'}"),
                "keywords": stored_meta.get("keywords", " ".join((str(names.get("en") or ""), str(light.get("clause") or ""))).strip()),
                "width": width, "height": height, "path": path,
            })
        scene = _external_scene_record(path)
        if scene:
            stored_meta = _read_asset_metadata().get(_asset_metadata_key(lane, path), {})
            filename = str(scene.get("filename") or Path(urlsplit(path).path).name)
            names, sub = scene.get("n", {}), scene.get("sub", {})
            try:
                scene_data = json.loads((ROOT / "data" / "shisei-scenes.json").read_text(encoding="utf-8-sig"))
            except (OSError, ValueError):
                scene_data = {}
            categories = {
                row.get("key"): str(row.get("name", {}).get("zh") or row.get("key") or "")
                for row in scene_data.get("cats", []) if isinstance(row, dict)
            }
            view_labels = {"eye": "平视", "above": "俯视", "below": "仰视"}
            width = height = 0
            try:
                width, height = await asyncio.to_thread(_asset_image_dimensions, path)
            except (OSError, ValueError):
                pass
            details = {
                "id": scene.get("id", ""), "分类": categories.get(scene.get("cat"), "未分类"),
                "场景分类": sub.get("zh", ""), "视角": view_labels.get(scene.get("view"), scene.get("view", "")),
                "中文名称": names.get("zh", ""), "英文名称": names.get("en", ""),
                "英文场景描述": scene.get("desc", ""), "英文提示词片段": scene.get("clause", ""),
                "来源": "Shisei · wquguru", "来源地址": "https://shisei.indaloop.app/scene/",
                "图片许可": "CC0 1.0 Universal（Shisei 项目声明）",
                "许可说明": "场景图片由 Shisei 在线源站提供；图片未打包到 Time・角色工坊。分享节点代码时仍应保留来源致谢并核对上游声明。",
                "文件名": filename, "图像格式": "WebP", "资源托管": "Shisei Media（在线）",
            }
            return web.json_response({
                "details": details, "category": "Shisei 场景",
                "description": stored_meta.get("description", f"{categories.get(scene.get('cat'), '未分类')} · {sub.get('zh') or '未分类'}"),
                "keywords": stored_meta.get("keywords", str(names.get("en") or "")),
                "width": width, "height": height, "path": path,
            })
        external = _external_costume_record(path) or {}
        if external.get("catalog") in {"hair", "pose"}:
            stored_meta = _read_asset_metadata().get(_asset_metadata_key(lane, path), {})
            filename = Path(urlsplit(path).path).name
            label = str(external.get("name_zh") or external.get("id") or filename)
            keywords = str(external.get("tags") or "")
            category = "二次元"
            description = f"二次元发型 · {external.get('发型', '')} · {external.get('发色', '')}" if lane == "hairstyle" else f"二次元 · {external.get('姿势分类', '')} · {external.get('angle', '正面')}"
            details = {
                "id": external.get("id", ""), "分类": category,
                "发型": external.get("发型", ""), "发长": external.get("发长", ""), "发色": external.get("发色", ""),
                "姿势分类": external.get("姿势分类", ""), "角度": external.get("angle", ""),
                "日文名称": external.get("jp", ""), "英文关键词": keywords,
                "来源": external.get("来源", "たき AI · CharaDB"), "来源地址": external.get("来源地址", ""),
                "文件名": filename, "使用提示": "图片仅作参考，不得再分发、转载或转售；不得用于表现真人或未成年人。",
            }
            return web.json_response({
                "details": details, "category": category,
                "description": stored_meta.get("description", description),
                "keywords": stored_meta.get("keywords", keywords), "width": 0, "height": 0, "path": path,
            })
        info = _metadata(gallery).get(str(external.get("id", "")).casefold(), {})
        details = dict(info.get("details", {}))
        stored_meta = _read_asset_metadata().get(_asset_metadata_key(lane, path), {})
        details.setdefault("文件名", Path(urlsplit(path).path).name)
        details.setdefault("来源", info.get("details", {}).get("来源", "外部来源"))
        details.setdefault("来源地址", info.get("details", {}).get("来源地址", ""))
        if details.get("source") == "charadb":
            details.setdefault("使用提示", "原图由 CharaDB 来源站在线提供；仅作参考，禁止再分发，禁止用于真人或未成年人用途。")
        elif details.get("source") == "gia-anime":
            details.setdefault("图片来源", "原图由作者来源站在线提供；使用条件以来源站作者说明为准。")
        return web.json_response({"details": details, "category": info.get("category", "二次元"), "description": stored_meta.get("description", info.get("description", "")), "keywords": stored_meta.get("keywords", info.get("keywords", "")), "width": int(details.get("w") or 0), "height": int(details.get("h") or 0), "path": path})
    if not path.is_file() or path.suffix.lower() not in EXTS:
        raise web.HTTPNotFound()
    info = _metadata(gallery).get(path.stem.casefold(), {}) if gallery.is_dir() else {}
    details = info.get("details", {}) if isinstance(info.get("details", {}), dict) else {}
    relative_path = path.relative_to(asset_root()).as_posix()
    inferred_zh, inferred_en = _custom_keywords(path.stem) if (relative_path.startswith("自定义/") or not info) else ("", "")
    width, height = int(details.get("w") or 0), int(details.get("h") or 0)
    try:
        if not width or not height:
            with Image.open(path) as image:
                width, height = image.size
    except OSError:
        width, height = 0, 0
    details = {key: value for key, value in details.items() if key not in {"sha256", "prompt_sha256"}}
    stored_meta = _read_asset_metadata().get(_asset_metadata_key(lane, path), {})
    if inferred_zh and not details.get("中文描述"):
        details["中文描述"] = inferred_zh
    if inferred_en and not details.get("英文关键词"):
        details["英文关键词"] = inferred_en
    details.setdefault("文件名", path.name)
    details.setdefault("文件类型", path.suffix.lstrip(".").upper())
    details.setdefault("文件大小", path.stat().st_size)
    description = stored_meta.get("description", info.get("description", "") or inferred_zh)
    keywords = stored_meta.get("keywords", info.get("keywords", "") or inferred_en)
    return web.json_response({"details": details, "category": info.get("category", ""), "description": description, "keywords": keywords, "width": width, "height": height, "path": str(path)})




def _read_asset_metadata():
    try:
        payload = json.loads(asset_metadata_path().read_text(encoding="utf-8"))
        return payload if isinstance(payload, dict) else {}
    except (OSError, ValueError):
        return {}


@PromptServer.instance.routes.post("/posewear/asset-info")
async def update_asset_info(request):
    try:
        payload = await request.json()
    except (ValueError, json.JSONDecodeError):
        raise web.HTTPBadRequest(text="invalid JSON")
    if not isinstance(payload, dict):
        raise web.HTTPBadRequest(text="expected JSON object")
    lane = str(payload.get("lane", ""))
    raw = str(payload.get("path", ""))
    if lane not in LANES:
        raise web.HTTPBadRequest(text="unknown lane")
    path = _resolve_asset(raw)
    if not path or (not isinstance(path, str) and (not path.is_file() or path.suffix.lower() not in EXTS)):
        raise web.HTTPNotFound()
    key = _asset_metadata_key(lane, path)
    metadata = _read_asset_metadata()
    metadata[key] = {
        "description": str(payload.get("description", "")).strip(),
        "keywords": str(payload.get("keywords", "")).strip(),
    }
    asset_metadata_path().parent.mkdir(parents=True, exist_ok=True)
    asset_metadata_path().write_text(json.dumps(metadata, ensure_ascii=False, indent=2), encoding="utf-8")
    _invalidate_gallery(lane)
    return web.json_response({"ok": True, **metadata[key]})


@PromptServer.instance.routes.get("/posewear/asset")
async def get_asset(request):
    raw = request.query.get("path", "")
    path = _resolve_asset(raw)
    if isinstance(path, str):
        if _external_light_record(path):
            try:
                payload = await asyncio.to_thread(_download_external_light, path)
            except Exception as exc:
                return web.json_response({"error": str(exc)}, status=502)
            return web.Response(body=payload, content_type="image/webp", headers={"Cache-Control": "public, max-age=3600", "X-Content-Type-Options": "nosniff"})
        if _external_scene_record(path):
            try:
                payload = await asyncio.to_thread(_download_external_scene, path)
            except Exception as exc:
                return web.json_response({"error": str(exc)}, status=502)
            return web.Response(body=payload, content_type="image/webp", headers={"Cache-Control": "public, max-age=3600", "X-Content-Type-Options": "nosniff"})
        if _external_costume_record(path):
            try:
                payload = await asyncio.to_thread(_download_external_costume, path)
            except Exception as exc:
                return web.json_response({"error": str(exc)}, status=502)
            suffix = urlsplit(path).path.lower()
            content_type = ("image/jpeg" if suffix.endswith((".jpg", ".jpeg")) else
                            "image/png" if suffix.endswith(".png") else "image/webp")
            return web.Response(body=payload, content_type=content_type, headers={"Cache-Control": "public, max-age=3600", "X-Content-Type-Options": "nosniff"})
        raise web.HTTPFound(path)
    if not path or not path.is_file() or path.suffix.lower() not in EXTS:
        raise web.HTTPNotFound()
    headers = {"Cache-Control": "public, max-age=2592000"} if "thumbs" in path.relative_to(asset_root()).parts else {}
    return web.FileResponse(path, headers=headers)


@PromptServer.instance.routes.get("/posewear/crop-preview")
async def crop_preview(request):
    raw = request.query.get("path", "")
    path = _resolve_asset(raw)
    if not path or (not isinstance(path, str) and (not path.is_file() or path.suffix.lower() not in EXTS)):
        raise web.HTTPNotFound()
    try:
        x, y, w, h = [float(v) for v in request.query.get("rect", "").split(",")]
        with _open_asset_image(path) as source:
            width, height = source.size
            left, top = max(0, min(width - 1, round(x * width))), max(0, min(height - 1, round(y * height)))
            right, bottom = max(left + 1, min(width, round((x + w) * width))), max(top + 1, min(height, round((y + h) * height)))
            image = source.convert("RGB").crop((left, top, right, bottom))
            image.thumbnail((480, 640))
            buffer = io.BytesIO(); image.save(buffer, format="JPEG", quality=86)
    except (ValueError, OSError):
        raise web.HTTPBadRequest(text="invalid crop")
    return web.Response(body=buffer.getvalue(), content_type="image/jpeg", headers={"Cache-Control": "no-store"})


@PromptServer.instance.routes.post("/posewear/effect-preview")
async def effect_preview(request):
    """Render the same crop/effects pipeline as the node for its live editor preview."""
    try:
        payload = await request.json()
    except (ValueError, json.JSONDecodeError):
        raise web.HTTPBadRequest(text="invalid JSON")
    if not isinstance(payload, dict) or payload.get("lane") not in LANES:
        raise web.HTTPBadRequest(text="invalid preview request")
    item = payload.get("item")
    if not isinstance(item, dict):
        raise web.HTTPBadRequest(text="missing preview item")
    path = _resolve_asset(item.get("path", ""), allow_plugin=True)
    if not path or (not isinstance(path, str) and (not path.is_file() or path.suffix.lower() not in EXTS)):
        raise web.HTTPNotFound()
    if payload.get("original"):
        item = {**item, "effects": {}}
    if payload.get("lane") == "pose" and item.get("depth") and not isinstance(path, str):
        path = _pose_variant_path(path, depth=True)
    try:
        # Effect dialogs need responsive feedback; render their preview at
        # display resolution while the node output continues using full size.
        tensor = (await asyncio.to_thread(_load_image, path, item, (900, 1100)))[0].clamp(0, 1).mul(255).round().byte().cpu().numpy()
        mode = "RGBA" if tensor.shape[-1] == 4 else "RGB"
        image = Image.fromarray(tensor, mode=mode)
        image.thumbnail((900, 1100), Image.Resampling.LANCZOS)
        buffer = io.BytesIO()
        image.save(buffer, format="PNG")
    except Exception as exc:
        raise web.HTTPBadRequest(text=f"preview render failed: {exc}")
    return web.Response(body=buffer.getvalue(), content_type="image/png", headers={"Cache-Control": "no-store"})


@PromptServer.instance.routes.post("/posewear/image-dimensions")
async def image_dimensions(request):
    """Read source dimensions without decoding pixels or waiting for effects."""
    try:
        payload = await request.json()
    except (ValueError, json.JSONDecodeError):
        raise web.HTTPBadRequest(text="invalid JSON")
    if not isinstance(payload, dict) or payload.get("lane") not in LANES or not isinstance(payload.get("item"), dict):
        raise web.HTTPBadRequest(text="invalid dimensions request")
    item = payload["item"]
    path = _resolve_asset(item.get("path", ""), allow_plugin=True)
    if not path or (not isinstance(path, str) and (not path.is_file() or path.suffix.lower() not in EXTS)):
        raise web.HTTPNotFound()
    if payload.get("lane") == "pose" and item.get("depth") and not isinstance(path, str):
        path = _pose_variant_path(path, depth=True)
    try:
        with _open_asset_image(path) as source:
            width, height = source.size
        if item.get("cropEnabled") is not False and isinstance(item.get("rect"), list) and len(item["rect"]) == 4:
            x, y, w, h = [max(0.0, min(1.0, float(value))) for value in item["rect"]]
            left, top = min(width - 1, round(x * width)), min(height - 1, round(y * height))
            right, bottom = max(left + 1, min(width, round((x + w) * width))), max(top + 1, min(height, round((y + h) * height)))
            width, height = right - left, bottom - top
    except (OSError, TypeError, ValueError):
        raise web.HTTPBadRequest(text="could not read image dimensions")
    return web.json_response({"width": width, "height": height})


@PromptServer.instance.routes.post("/posewear/upload/{lane}")
async def upload_asset(request):
    lane = request.match_info["lane"]
    if lane not in LANES:
        raise web.HTTPBadRequest(text="unknown lane")
    location = request.query.get("location", "custom")
    if location == "gallery-root":
        custom_root = (asset_root() / _GALLERY[lane][0]).resolve()
    else:
        custom_root = (asset_root() / "自定义" / _CUSTOM[lane]).resolve()
    folder_value = request.query.get("folder", "我的").replace("\\", "/")
    parts = [part for part in folder_value.split("/") if part]
    if not parts or any(part in {".", ".."} or ":" in part for part in parts):
        raise web.HTTPBadRequest(text="invalid destination folder")
    folder = custom_root.joinpath(*parts).resolve()
    if folder != custom_root and custom_root not in folder.parents:
        raise web.HTTPBadRequest(text="invalid destination folder")
    folder.mkdir(parents=True, exist_ok=True)
    reader = await request.multipart()
    uploaded_paths = []
    while field := await reader.next():
        if field.name not in {"image", "images"} or not field.filename:
            continue
        name = Path(field.filename.replace("\\", "/")).name
        suffix = Path(name).suffix.lower()
        if suffix not in EXTS:
            raise web.HTTPBadRequest(text=f"unsupported image type: {name}")
        target = folder / name
        stem, index = target.stem, 1
        while target.exists():
            target = folder / f"{stem}_{index}{suffix}"
            index += 1
        with target.open("wb") as output:
            while chunk := await field.read_chunk():
                output.write(chunk)
        _ensure_thumbnail(target)
        uploaded_paths.append(str(target.resolve()))
    if not uploaded_paths:
        raise web.HTTPBadRequest(text="missing image")
    _invalidate_gallery(lane)
    assets, folders, locations = await asyncio.to_thread(_build_assets_payload, (lane,))
    return web.json_response({"uploaded": len(uploaded_paths), "uploaded_paths": uploaded_paths, "assets": assets[lane], "folders": folders[lane], "folderLocations": locations[lane]})


def _warm_gallery_cache():
    """Build every lane's item list once in the background at startup.

    The first gallery open is then an in-memory hit instead of a multi-second
    directory scan. Runs in its own thread; failures are ignored (lanes simply
    rebuild lazily on first request).
    """
    for lane in LANES:
        try:
            _gallery_items_cached(lane)
        except Exception:
            pass


@PromptServer.instance.routes.get("/posewear/asset-root")
async def get_asset_root(request):
    """Report the current asset library root and its structure."""
    return web.json_response(asset_root_info())


@PromptServer.instance.routes.post("/posewear/asset-root")
async def update_asset_root(request):
    """Switch the asset library root. No ComfyUI restart required."""
    try:
        body = await request.json()
    except Exception:
        return web.json_response({"ok": False, "error": "无效的请求内容。"}, status=400)
    action = str(body.get("action") or "set").strip().lower()
    try:
        if action == "reset":
            reset_asset_root()
        else:
            raw = str(body.get("path") or "").strip()
            if not raw:
                return web.json_response({"ok": False, "error": "路径不能为空。"}, status=400)
            set_asset_root(raw)
    except ValueError as exc:
        return web.json_response({"ok": False, "error": str(exc)}, status=400)
    except OSError as exc:
        return web.json_response({"ok": False, "error": f"无法保存设置: {exc}"}, status=500)
    # Root changed: drop every derived cache so the next request rescans.
    _invalidate_gallery()
    return web.json_response({"ok": True, **asset_root_info()})


def register_routes():
    def _delayed_warm():
        import time
        time.sleep(2)  # let module import finish before touching globals defined later
        _warm_gallery_cache()
    threading.Thread(target=_delayed_warm, name="time-cloth-gallery-warm", daemon=True).start()
    return None
