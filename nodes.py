# Copyright (c) 2026 shiguanggougouo
# Licensed under the Time image / Time CharStudio Personal Use License (see LICENSE).
# Use is permitted; modifying or redistributing as another node/package
# without prior written permission is prohibited.
# https://github.com/shiguanggougouo/Time-CharStudio

import sys
import json
import random
import hashlib
import threading
import io
import time
import urllib.request
from collections import OrderedDict
from functools import lru_cache
from pathlib import Path
from urllib.parse import quote, urlsplit

import folder_paths

import numpy as np
import torch
import cv2
from PIL import Image, ImageOps


ROOT = Path(__file__).resolve().parent

# Automatic dependency / model setup (optional cutout features only).
# Ensure this node's own directory is importable regardless of how ComfyUI
# loads us (package import vs. direct file path).
_root_str = str(ROOT)
if _root_str not in sys.path:
    sys.path.insert(0, _root_str)
try:
    import auto_setup
except ImportError:  # loaded as a package
    from . import auto_setup  # type: ignore

# Kick off background dependency checks at load time. No-op when already
# installed; on lightweight installs this silently installs the cutout libs
# into the current interpreter with core libs pinned. Never blocks startup.
for _mode in ("portrait", "smart"):
    try:
        auto_setup.ensure_libraries(_mode)
    except Exception:
        pass

# Cutout dependencies ship inside the package (_vendor/) so a fresh install
# works with zero pip commands.  Insert at the front so the bundled copies win
# over any system-installed versions; fall back to the normal site-packages
# search path if _vendor is absent (older installs / source checkouts).
_VENDOR = ROOT / "_vendor"
if _VENDOR.is_dir():
    _vendor_path = str(_VENDOR)
    if _vendor_path not in sys.path:
        sys.path.insert(0, _vendor_path)

CHARADB_REFERENCE_INDEX = ROOT / "data" / "charadb-hair-pose.json"
SHISEI_SCENE_INDEX = ROOT / "data" / "shisei-scenes.json"
SHISEI_SCENE_MEDIA = "https://shisei-media.indaloop.app/images/scene/plain/"
SHISEI_LIGHT_INDEX = ROOT / "data" / "shisei-lights.json"
SHISEI_LIGHT_MEDIA = "https://shisei-media.indaloop.app/images/light/plain/"
LANES = ("person", "clothing", "pose", "hairstyle", "scene", "other")
LABELS = ("人像", "服装", "姿势", "发型", "场景", "其它素材")
EXTS = {".png", ".jpg", ".jpeg", ".webp", ".bmp"}
# ---- Cross-platform, user-configurable asset root -------------------------
# Default follows ComfyUI's own models directory, so the same code works on
# Windows / Linux / macOS without editing source.  A user can override the
# root from the workbench UI; the choice is stored in ComfyUI's user dir.
_COMFY_BASE = Path(getattr(folder_paths, "base_path", ROOT.parent.parent)).resolve()
_ASSET_CONFIG_DIR = Path(getattr(folder_paths, "user_directory", _COMFY_BASE / "user")).resolve() / "time_charstudio"
_ASSET_CONFIG_PATH = _ASSET_CONFIG_DIR / "asset_root.json"
_ASSET_ROOT_CACHED = None


def _default_asset_root():
    models = Path(getattr(folder_paths, "models_dir", _COMFY_BASE / "models")).resolve()
    return (models / "Time_models" / "CharStudio").resolve()


def _read_asset_root_config():
    try:
        raw = json.loads(_ASSET_CONFIG_PATH.read_text(encoding="utf-8")).get("path")
        if raw:
            path = Path(str(raw)).expanduser()
            if not path.is_absolute():
                path = _COMFY_BASE / path
            return path.resolve()
    except (OSError, ValueError, TypeError):
        pass
    return _default_asset_root()


def asset_root():
    """Current asset library root. Cached; refreshed when settings change."""
    global _ASSET_ROOT_CACHED
    if _ASSET_ROOT_CACHED is None:
        _ASSET_ROOT_CACHED = _read_asset_root_config()
    return _ASSET_ROOT_CACHED


def set_asset_root(path):
    """Validate, persist and activate a new asset root. Returns the Path."""
    global _ASSET_ROOT_CACHED
    candidate = Path(str(path).strip()).expanduser()
    if not candidate.is_absolute():
        candidate = _COMFY_BASE / candidate
    candidate = candidate.resolve()
    if not candidate.is_dir():
        raise ValueError(f"目录不存在: {candidate}")
    _ASSET_CONFIG_DIR.mkdir(parents=True, exist_ok=True)
    _ASSET_CONFIG_PATH.write_text(json.dumps({"path": str(candidate)}, ensure_ascii=False, indent=2), encoding="utf-8")
    _ASSET_ROOT_CACHED = candidate
    return candidate


def reset_asset_root():
    """Remove the user override and fall back to the default root."""
    global _ASSET_ROOT_CACHED
    try:
        _ASSET_CONFIG_PATH.unlink()
    except OSError:
        pass
    _ASSET_ROOT_CACHED = _default_asset_root()
    return _ASSET_ROOT_CACHED


def asset_root_info():
    root = asset_root()
    dirs = ("portrait", "costume", "pose", "hair", "Scene", "other", "thumbs", "_metadata")
    return {
        "path": str(root),
        "default": str(_default_asset_root()),
        "exists": root.is_dir(),
        "dirs": {name: (root / name).is_dir() for name in dirs},
        "config": str(_ASSET_CONFIG_PATH),
        "custom": _ASSET_CONFIG_PATH.is_file(),
    }


def catalog_root():
    """Catalog metadata shipped inside the asset package, not in the code repo."""
    return asset_root() / "_metadata"


def remote_cache_root():
    return asset_root() / "thumbs" / "remote"


def asset_metadata_path():
    return asset_root() / "posewear_asset_metadata.json"


# One-click portrait cutout ships a tiny (244KB) segmenter model inside the
# package, so fresh installs work out of the box.  Fall back to ComfyUI's
# global models dir for older installs / users who placed it there themselves.
_BUNDLED_SEGMENTER = ROOT / "models" / "background_removal" / "selfie_segmenter.tflite"
_GLOBAL_SEGMENTER = ROOT.parent.parent / "models" / "background_removal" / "selfie_segmenter.tflite"
# The 351MB smart-cutout checkpoint is bundled in the distributable zip but
# intentionally gitignored.  Prefer it when present, else fall back to the
# transparent-background user dir (older installs / source checkouts).
_BUNDLED_CKPT = ROOT / "models" / "background_removal" / "ckpt_base.pth"
_USER_CKPT = Path.home() / ".transparent-background" / "ckpt_base.pth"


def _resolve_model_path(key):
    """Resolve a cutout model path at call time so a background auto-download
    takes effect on the very next preview without a restart."""
    if key == "portrait":
        return _BUNDLED_SEGMENTER if _BUNDLED_SEGMENTER.is_file() else _GLOBAL_SEGMENTER
    return _BUNDLED_CKPT if _BUNDLED_CKPT.is_file() else _USER_CKPT

# Missing-model errors carry a stable marker the front end recognises, so the
# preview can show a step-by-step guide instead of a raw English exception.
# Format: __PW_MISSING_MODEL__|<key>|<path>|<url>|<install_hint>
# <key> is "portrait" or "smart"; posewear.js parses these fields into a guide.
_MODEL_ERROR_MARKER = "__PW_MISSING_MODEL__"
MODEL_DOWNLOADS = {
    "portrait": {
        "url": "https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/1/selfie_segmenter.tflite",
        "install_hint": "mediapipe (installed by ComfyUI Manager)",
    },
    "smart": {
        "url": "https://github.com/plemeri/transparent-background/releases",
        "install_hint": "transparent-background (installed by ComfyUI Manager)",
    },
}


def _missing_model_error(key, path):
    """Raise a FileNotFoundError whose message is parseable by the front end."""
    info = MODEL_DOWNLOADS[key]
    return FileNotFoundError(
        f"{_MODEL_ERROR_MARKER}|{key}|{path}|{info['url']}|{info['install_hint']}"
    )


def _import_cutout(import_fn):
    """Import a cutout dependency with a two-pass, version-safe strategy.

    Pass 1: bundled _vendor copy first (zero-setup installs). Because the
            bundled mediapipe is pure Python + a ctypes DLL (no ABI-tagged
            .pyd), this works across Windows Python versions.
    Pass 2: if that fails for ANY reason (e.g. a platform/version mismatch),
            drop _vendor from sys.path and retry against a system-installed
            copy, so users who already installed the library still work.

    `import_fn` is a zero-arg callable doing the actual imports and returning
    the imported object(s). Returns (result, source) where source is
    "vendor" / "system", or raises ImportError if both passes fail.
    """
    vend = str(_VENDOR)
    # Pass 1: vendor on path (already inserted at module import time).
    try:
        return import_fn(), "vendor"
    except Exception:
        pass
    # Pass 2: system copy — temporarily remove vendor from sys.path and clear
    # any half-imported vendor modules so Python resolves fresh.
    had = vend in sys.path
    if had:
        sys.path[:] = [p for p in sys.path if p != vend]
    purged = []
    try:
        for name in list(sys.modules):
            mod = sys.modules.get(name)
            mod_file = getattr(mod, "__file__", None)
            if mod_file and str(mod_file).startswith(vend):
                purged.append((name, sys.modules.pop(name)))
        return import_fn(), "system"
    finally:
        if had:
            sys.path.insert(0, vend)
        # Pass 2 failed; do not restore purged modules (they were broken).
        # If it succeeded, sys.modules now holds the working system modules.


def _import_mediapipe():
    """Statically import MediaPipe (no dynamic import helpers)."""
    import mediapipe
    return mediapipe


_PENDING_MARKER = "__PW_PENDING__"
_AUTO_WAIT_SECONDS = 120  # max seconds a preview waits for background setup


def _pending_error(key, message):
    """Front-end marker: an auto step is still running, show progress text."""
    return RuntimeError(f"{_PENDING_MARKER}|{key}|{message}")


def _wait_auto(key, section, timeout=_AUTO_WAIT_SECONDS):
    """Wait for a background auto-setup section to finish.

    Returns True if it reached a terminal 'ok' state. Raises a pending error
    (parseable by the front end) if it is still working when our wait expires,
    so the user sees a clear message instead of a silent timeout.
    """
    deadline = time.monotonic() + timeout
    while True:
        st = auto_setup.get_status().get(section, {}).get(key, {}).get("status")
        if st == "ok":
            return True
        if st == "failed":
            return False
        if time.monotonic() >= deadline:
            raise _pending_error(key, auto_setup.busy_message(key) or "正在准备抠图组件，请稍后重试")
        time.sleep(0.5)


_BACKGROUND_MASK_CACHE = OrderedDict()
_BACKGROUND_MASK_LOCK = threading.RLock()


def _remote_cache_path(url, layout="remote"):
    parts = [part for part in urlsplit(str(url)).path.split("/") if part]
    name = parts[-1] if parts else ""
    if layout in ("Scene", "Lighting"):
        # Remote catalog thumbnails mirror the local gallery layout: the
        # cloth-root subfolder is reproduced under thumbs/ with <size>/<name>.
        # Scene -> thumbs/Scene/<size>/<name>
        # Lighting -> thumbs/other/Lighting/<size>/<name>
        size = parts[-2] if len(parts) >= 2 else "w300"
        if Path(name).name == name and name.lower().endswith(".webp") and size in {"w300", "w900"}:
            if layout == "Scene":
                return asset_root() / "thumbs" / "Scene" / size / name
            return asset_root() / "thumbs" / "other" / "Lighting" / size / name
    elif layout == "catalog":
        # CharDB / Gia-Anime catalogue images. Route into the thumbs folder
        # that mirrors the local gallery subfolder, keyed by the source row.
        # Domain alone is not enough: charadb serves both hair and costume.
        row = _external_costume_record(str(url))
        if row:
            catalog = row.get("catalog")
            source = str(row.get("source") or "")
            # Anime poses mirror the local thumbs/pose/animepose folder;
            # hair / cartoon / anime costumes keep their own folders.
            subdir = (
                "pose/animepose" if catalog == "pose" else
                "hair" if catalog == "hair" else
                "costume/Cartoon" if source == "gia-anime" else
                "costume/anime"
            )
            if Path(name).name == name and name.lower().endswith((".webp", ".jpg", ".jpeg", ".png")):
                target = asset_root() / "thumbs"
                for part in subdir.split("/"):
                    target = target / part
                return target / name
    return remote_cache_root() / (hashlib.sha256(str(url).encode("utf-8")).hexdigest() + ".webp")


def _remote_cache_get(url, layout="remote"):
    try:
        cache_file = _remote_cache_path(url, layout)
        return cache_file.read_bytes()
    except OSError:
        return None


def _remote_cache_put(url, raw, layout="remote"):
    """Best-effort on-disk cache so remote catalog images are downloaded only once."""
    try:
        target = _remote_cache_path(url, layout)
        target.parent.mkdir(parents=True, exist_ok=True)
        tmp = target.with_name(f"{target.stem}.{threading.get_ident()}.tmp")
        tmp.write_bytes(raw)
        tmp.replace(target)
    except OSError:
        pass


def _blank_image():
    # Keep an unselected lane genuinely empty. Use the null-safe batch node from Time-image when
    # combining lanes so downstream batching skips this None safely.
    return None


@lru_cache(maxsize=1)
def _external_costume_index():
    index = {}
    for filename in ("costume-anime-zh.json", "costume-gia-anime-zh.json"):
        source_file = catalog_root() / filename
        try:
            rows = json.loads(source_file.read_text(encoding="utf-8-sig"))
        except (OSError, ValueError):
            continue
        for row in rows if isinstance(rows, list) else ():
            if not isinstance(row, dict) or row.get("source") not in {"charadb", "gia-anime"}:
                continue
            original = str(row.get("原图") or "")
            if original.startswith("https://"):
                index[original] = row
    try:
        rows = json.loads(CHARADB_REFERENCE_INDEX.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        rows = []
    for row in rows if isinstance(rows, list) else ():
        if not isinstance(row, dict) or row.get("source") != "charadb":
            continue
        original = str(row.get("原图") or "")
        if original.startswith("https://"):
            index[original] = row
    return index


@lru_cache(maxsize=1)
def _external_costume_thumb_index():
    """Reverse lookup from thumbnail/preview URL to its catalogue row.

    Without this, every thumbnail URL lookup linearly scanned ~1760 rows
    (_external_costume_record's `next()` generator), which dominated the
    gallery-list build time. Built once, then O(1) lookups.
    """
    reverse = {}
    for row in _external_costume_index().values():
        for key in ("缩略图", "预览图"):
            thumb = row.get(key)
            if thumb:
                reverse.setdefault(str(thumb), row)
    return reverse


def _external_costume_record(url):
    url = str(url or "")
    row = _external_costume_index().get(url)
    if row:
        return row
    return _external_costume_thumb_index().get(url)


@lru_cache(maxsize=1)
def _external_scene_index():
    """Build an allowlist for Shisei's online scene images from its metadata index."""
    try:
        catalog = json.loads(SHISEI_SCENE_INDEX.read_text(encoding="utf-8-sig"))
    except (OSError, ValueError):
        return {}
    result = {}
    for item in catalog.get("items", []) if isinstance(catalog, dict) else ():
        if not isinstance(item, dict) or not item.get("id"):
            continue
        for view, filename in zip(catalog.get("views", []), item.get("v", [])):
            if not filename or Path(str(filename)).name != filename or not str(filename).lower().endswith(".webp"):
                continue
            record = {**item, "view": view, "filename": filename}
            for size in ("w300", "w900"):
                url = f"{SHISEI_SCENE_MEDIA}{size}/{filename}"
                result[url] = record
    return result


def _external_scene_record(url):
    return _external_scene_index().get(str(url or ""))


@lru_cache(maxsize=1)
def _external_light_index():
    """Build an allowlist for Shisei's online lighting references."""
    try:
        catalog = json.loads(SHISEI_LIGHT_INDEX.read_text(encoding="utf-8-sig"))
    except (OSError, ValueError):
        return {}
    result = {}
    for item in catalog.get("items", []) if isinstance(catalog, dict) else ():
        if not isinstance(item, dict) or not item.get("id"):
            continue
        for view, filename in zip(catalog.get("views", []), item.get("v", [])):
            if not filename or Path(str(filename)).name != filename or not str(filename).lower().endswith(".webp"):
                continue
            record = {**item, "view": view, "filename": filename}
            for size in ("w300", "w900"):
                result[f"{SHISEI_LIGHT_MEDIA}{size}/{filename}"] = record
    return result


def _external_light_record(url):
    return _external_light_index().get(str(url or ""))


def _external_costume_categories(row):
    """Return the library's second- and third-level labels for source catalogs."""
    source = str(row.get("source") or "") if isinstance(row, dict) else ""
    category = str(row.get("分类") or "未分类").strip()
    if source == "gia-anime":
        labels = {
            "春季穿搭": "春装", "夏季穿搭": "夏装", "秋季穿搭": "秋装", "冬季穿搭": "冬装",
            "内衣・睡衣": "内衣", "派对・礼服": "派对", "泳装・度假": "泳装", "性感穿搭": "性感",
        }
        return "卡通", labels.get(category, category)
    if source == "charadb":
        if row.get("catalog") == "hair":
            return "二次元", str(row.get("发型") or "未分类")
        if row.get("catalog") == "pose":
            return "二次元", str(row.get("姿势分类") or "未分类")
        labels = {
            "制服与校园风": "制服与学生装", "通勤与职场": "优雅通勤", "居家与睡衣": "家居服与睡衣",
            "洛丽塔与地雷系": "哥特洛丽塔与地雷系", "运动": "运动与社团",
        }
        return "二次元", labels.get(category, category)
    return str(row.get("一级分类") or "现实").strip(), category


class _NoRemoteRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise ValueError("Remote reference images do not allow redirects")


@lru_cache(maxsize=256)
def _download_external_costume(url):
    row = _external_costume_record(url)
    if not row:
        raise ValueError("External image URL is not in the approved costume catalogue")
    cached = _remote_cache_get(url, "catalog")
    if cached is not None:
        return cached
    source = row.get("source")
    suffix = urlsplit(url).path.lower()
    is_thumb = "/thumb/" in suffix
    # charadb serves JPEG originals but WebP thumbnails; gia-anime serves PNG
    # originals and WebP thumbnails. Trust the URL extension over the source.
    if suffix.endswith(".jpg") or suffix.endswith(".jpeg"):
        allowed_types, expected_format = {"image/jpeg"}, "JPEG"
    elif suffix.endswith(".png"):
        allowed_types, expected_format = {"image/png"}, "PNG"
    else:
        allowed_types, expected_format = {"image/webp"}, "WEBP"
    request = urllib.request.Request(url, headers={"User-Agent": "Time-Cloth/1.0", "Accept": ",".join(sorted(allowed_types))})
    opener = urllib.request.build_opener(_NoRemoteRedirect())
    with opener.open(request, timeout=20) as response:
        if response.status != 200 or response.headers.get_content_type() not in allowed_types:
            raise ValueError("External image type is not allowed")
        limit = 10 * 1024 * 1024
        if int(response.headers.get("Content-Length", 0) or 0) > limit:
            raise ValueError("External image exceeds the 10 MB limit")
        raw = response.read(limit + 1)
    if len(raw) > 10 * 1024 * 1024:
        raise ValueError("External image exceeds the 10 MB limit")
    with Image.open(io.BytesIO(raw)) as image:
        if image.format != expected_format or image.width * image.height > 20_000_000:
            raise ValueError("External image format or dimensions are not allowed")
        image.load()
    _remote_cache_put(url, raw, "catalog")
    return raw


@lru_cache(maxsize=512)
def _download_external_scene(url):
    if not _external_scene_record(url):
        raise ValueError("External scene URL is not in the approved Shisei catalogue")
    cached = _remote_cache_get(url, "Scene")
    if cached is not None:
        return cached
    request = urllib.request.Request(url, headers={"User-Agent": "Time-Cloth/1.0", "Accept": "image/webp"})
    opener = urllib.request.build_opener(_NoRemoteRedirect())
    with opener.open(request, timeout=20) as response:
        if response.status != 200 or response.headers.get_content_type() != "image/webp":
            raise ValueError("External scene image type is not allowed")
        if int(response.headers.get("Content-Length", 0) or 0) > 10 * 1024 * 1024:
            raise ValueError("External image exceeds the 10 MB limit")
        raw = response.read(10 * 1024 * 1024 + 1)
    if len(raw) > 10 * 1024 * 1024:
        raise ValueError("External image exceeds the 10 MB limit")
    with Image.open(io.BytesIO(raw)) as image:
        if image.format != "WEBP" or image.width * image.height > 20_000_000:
            raise ValueError("External scene image format or dimensions are not allowed")
        image.load()
    _remote_cache_put(url, raw, "Scene")
    return raw


@lru_cache(maxsize=512)
def _download_external_light(url):
    if not _external_light_record(url):
        raise ValueError("External light URL is not in the approved Shisei catalogue")
    cached = _remote_cache_get(url, "Lighting")
    if cached is not None:
        return cached
    request = urllib.request.Request(url, headers={"User-Agent": "Time-Cloth/1.0", "Accept": "image/webp"})
    opener = urllib.request.build_opener(_NoRemoteRedirect())
    with opener.open(request, timeout=20) as response:
        if response.status != 200 or response.headers.get_content_type() != "image/webp":
            raise ValueError("External light image type is not allowed")
        if int(response.headers.get("Content-Length", 0) or 0) > 10 * 1024 * 1024:
            raise ValueError("External image exceeds the 10 MB limit")
        raw = response.read(10 * 1024 * 1024 + 1)
    if len(raw) > 10 * 1024 * 1024:
        raise ValueError("External image exceeds the 10 MB limit")
    with Image.open(io.BytesIO(raw)) as image:
        if image.format != "WEBP" or image.width * image.height > 20_000_000:
            raise ValueError("External light image format or dimensions are not allowed")
        image.load()
    _remote_cache_put(url, raw, "Lighting")
    return raw


def _open_asset_image(path):
    path_value = str(path)
    if path_value.startswith("https://"):
        if _external_scene_record(path_value):
            return Image.open(io.BytesIO(_download_external_scene(path_value)))
        if _external_light_record(path_value):
            return Image.open(io.BytesIO(_download_external_light(path_value)))
        return Image.open(io.BytesIO(_download_external_costume(path_value)))
    return Image.open(path)


@lru_cache(maxsize=1)
def _get_inspyrenet():
    def _load():
        # Import the module directly to skip transparent_background's optional
        # flet GUI import in __init__ (not needed for cutout).
        from transparent_background.Remover import Remover
        return Remover

    ckpt = _resolve_model_path("smart")
    if not ckpt.is_file():
        auto_setup.ensure_model("smart")
        if not _wait_auto("smart", "models"):
            raise _missing_model_error("smart", _BUNDLED_CKPT)
        ckpt = _resolve_model_path("smart")

    try:
        Remover, _src = _import_cutout(_load)
    except ImportError:
        auto_setup.ensure_libraries("smart")
        if not _wait_auto("smart", "libraries"):
            raise _missing_model_error("smart", _BUNDLED_CKPT)
        try:
            Remover, _src = _import_cutout(_load)
        except ImportError:
            raise _missing_model_error("smart", _BUNDLED_CKPT)

    device = "cuda:0" if torch.cuda.is_available() else "cpu"
    return Remover(mode="base", jit=False, device=device, ckpt=str(ckpt))


@lru_cache(maxsize=1)
def _get_person_segmenter():
    def _load():
        from mediapipe.tasks import python as mp_python
        from mediapipe.tasks.python import vision
        return mp_python, vision

    seg_path = _resolve_model_path("portrait")
    if not seg_path.is_file():
        auto_setup.ensure_model("portrait")
        if not _wait_auto("portrait", "models"):
            raise _missing_model_error("portrait", _BUNDLED_SEGMENTER)
        seg_path = _resolve_model_path("portrait")

    try:
        (mp_python, vision), _src = _import_cutout(_load)
    except ImportError:
        auto_setup.ensure_libraries("portrait")
        if not _wait_auto("portrait", "libraries"):
            raise _missing_model_error("portrait", _BUNDLED_SEGMENTER)
        try:
            (mp_python, vision), _src = _import_cutout(_load)
        except ImportError:
            raise _missing_model_error("portrait", _BUNDLED_SEGMENTER)

    options = vision.ImageSegmenterOptions(
        base_options=mp_python.BaseOptions(model_asset_path=str(seg_path)),
        output_category_mask=False,
        output_confidence_masks=True,
    )
    return vision.ImageSegmenter.create_from_options(options)


def _foreground_probability(image, mode):
    rgb = np.asarray(image.convert("RGB"), dtype=np.uint8)
    height, width = rgb.shape[:2]
    key = (mode, width, height, hashlib.blake2b(rgb, digest_size=16).digest())
    with _BACKGROUND_MASK_LOCK:
        cached = _BACKGROUND_MASK_CACHE.get(key)
        if cached is not None:
            _BACKGROUND_MASK_CACHE.move_to_end(key)
            return cached.astype(np.float32)
        if mode == "portrait":
            try:
                mp, _mp_src = _import_cutout(_import_mediapipe)
            except ImportError:
                auto_setup.ensure_libraries("portrait")
                if not _wait_auto("portrait", "libraries"):
                    raise _missing_model_error("portrait", _BUNDLED_SEGMENTER)
                try:
                    mp, _mp_src = _import_cutout(_import_mediapipe)
                except ImportError:
                    raise _missing_model_error("portrait", _BUNDLED_SEGMENTER)

            segmenter = _get_person_segmenter()
            frame = mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb)
            raw_mask = np.asarray(segmenter.segment(frame).confidence_masks[0].numpy_view())
            # MediaPipe 0.10.x exposes confidence masks as 2-D (H, W), while
            # 1.x returns 3-D (H, W, 1). Slicing [..., 0] on a 2-D array takes
            # the first *column* and leaves a vertical strip instead of the
            # person mask, so only strip the channel axis when it exists.
            mask = raw_mask[..., 0] if raw_mask.ndim >= 3 else raw_mask
            probability = cv2.resize(mask, (width, height), interpolation=cv2.INTER_LINEAR)
        else:
            remover = _get_inspyrenet()
            saliency = np.asarray(remover.process(image.convert("RGB"), type="map"), dtype=np.uint8)
            probability = saliency[..., 0].astype(np.float32) / 255.0
        probability = np.clip(probability, 0.0, 1.0).astype(np.float16)
        _BACKGROUND_MASK_CACHE[key] = probability
        _BACKGROUND_MASK_CACHE.move_to_end(key)
        while len(_BACKGROUND_MASK_CACHE) > 4:
            _BACKGROUND_MASK_CACHE.popitem(last=False)
        return probability.astype(np.float32)


def _apply_brush_strokes(alpha, strokes, rgb=None):
    """Apply smart brushes.

    A stroke is a rough hint, not a paint bucket confined to its own pixels: the
    color under the brush is sampled as a seed, and the whole *connected* region
    of similar color (e.g. an entire thigh) is set to opaque (protect) or clear
    (remove). This matches the UI's promise that "the algorithm combines your
    rough marks with auto-detection". Color distance is measured in Lab space
    (perceptual, robust to light), connected-component constraints stop the fill
    from leaking into other body parts that happen to share a color, and the
    result is feathered so edges stay soft.
    """
    height, width = alpha.shape
    edited = alpha.astype(np.float32)
    if not isinstance(strokes, list) or not strokes:
        return alpha
    lab = None
    if rgb is not None:
        rgb_arr = np.asarray(rgb, dtype=np.uint8)
        if rgb_arr.ndim == 3 and rgb_arr.shape[0] == height and rgb_arr.shape[1] == width:
            lab = cv2.cvtColor(rgb_arr, cv2.COLOR_RGB2LAB).astype(np.float32)

    for stroke in strokes:
        if not isinstance(stroke, dict) or stroke.get("type") not in {"protect", "remove"}:
            continue
        raw_points = stroke.get("points")
        if not isinstance(raw_points, list) or not raw_points:
            continue
        points = np.array([
            [round(max(0.0, min(1.0, float(point[0]))) * (width - 1)), round(max(0.0, min(1.0, float(point[1]))) * (height - 1))]
            for point in raw_points if isinstance(point, (list, tuple)) and len(point) >= 2
        ], dtype=np.int32)
        if not len(points):
            continue
        radius = max(1, round(max(0.002, min(0.12, float(stroke.get("size", 0.025)))) * width / 2))
        value = 255 if stroke["type"] == "protect" else 0

        # Seed mask = the painted band itself. We always apply at least here,
        # even if color sampling is unavailable.
        seed = np.zeros((height, width), np.uint8)
        cv2.polylines(seed, [points], False, 255, thickness=radius * 2, lineType=cv2.LINE_AA)
        for x, y in (points[0], points[-1]):
            cv2.circle(seed, (int(x), int(y)), radius, 255, thickness=-1, lineType=cv2.LINE_AA)
        seed_bool = seed > 0

        region = seed_bool
        if lab is not None and np.any(seed_bool):
            # Sample the seed color (median is robust to stray pixels) and find
            # every pixel close to it that is connected to the brush band.
            seed_color = np.median(lab[seed_bool], axis=0)
            dist = np.linalg.norm(lab - seed_color, axis=2)
            tol = max(6.0, min(40.0, float(stroke.get("colorTolerance", 16.0))))
            similar = (dist <= tol).astype(np.uint8)
            # Close tiny gaps so a limb broken by light/shadow stays one region.
            k = max(3, (min(height, width) // 150) | 1)
            similar = cv2.morphologyEx(similar, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k)))
            count, labels = cv2.connectedComponents(similar)
            seed_labels = np.unique(labels[seed_bool])
            seed_labels = seed_labels[seed_labels > 0]
            if len(seed_labels):
                region = np.isin(labels, seed_labels)

        # Feather the region so the fill has a soft edge rather than a hard cut.
        soft = region.astype(np.float32)
        blur_k = max(3, (min(height, width) // 250) | 1)
        soft = cv2.GaussianBlur(soft, (0, 0), sigmaX=blur_k / 3.0)
        soft = np.clip(soft, 0.0, 1.0)
        edited = edited + (np.float32(value) - edited) * soft
    return np.clip(edited, 0, 255).astype(np.uint8)


def _remove_background(image, options):
    rgb = np.asarray(image.convert("RGB"), dtype=np.uint8)
    height, width = rgb.shape[:2]
    if min(width, height) < 4:
        return image
    mode = options.get("mode") or ("smart" if options.get("method") in {None, "auto", "edge"} else options.get("method"))
    probability = _foreground_probability(image, "portrait" if mode == "portrait" else "smart")
    if mode == "portrait":
        # Fixed, person-only mode: keep a generous soft boundary around the human mask.
        lo, hi = 0.10, 0.68
        alpha = np.clip((probability - lo) / (hi - lo), 0.0, 1.0)
        alpha = alpha * alpha * (3.0 - 2.0 * alpha)
    else:
        strength = max(0.0, min(1.0, float(options.get("strength", 0.55))))
        protection = max(0.0, min(1.0, float(options.get("subjectProtection", 0.85))))
        threshold = 0.22 + strength * 0.43
        lo, hi = max(0.02, threshold - 0.16), min(0.98, threshold + 0.16)
        alpha = np.clip((probability - lo) / (hi - lo), 0.0, 1.0)
        alpha = alpha * alpha * (3.0 - 2.0 * alpha)
        if protection > 0:
            protected_core = probability >= max(0.12, threshold - (0.08 + 0.18 * protection))
            # The detected subject core stays fully opaque; protection mainly
            # expands or contracts which pixels count as the protected core.
            alpha = np.maximum(alpha, protected_core.astype(np.float32))
    # Feather model boundaries after resizing while keeping the interior crisp.
    alpha = cv2.GaussianBlur(alpha.astype(np.float32), (0, 0), sigmaX=max(0.45, min(width, height) / 1400))
    alpha = np.clip(alpha * 255.0, 0, 255).astype(np.uint8)
    if mode != "portrait":
        alpha = _apply_brush_strokes(alpha, options.get("strokes", []), rgb)
    result = Image.fromarray(np.dstack((rgb, alpha)), "RGBA")
    if options.get("neutralGray"):
        gray = Image.new("RGBA", result.size, (232, 232, 232, 255))
        result = Image.alpha_composite(gray, result).convert("RGB")
    return result


def _load_image(path, crop=None, max_size=None):
    image = _open_asset_image(path).convert("RGB")
    if crop:
        w, h = image.size
        rect = crop.get("rect")
        if crop.get("cropEnabled") is not False and isinstance(rect, list) and len(rect) == 4:
            x, y, rw, rh = [max(0.0, min(1.0, float(v))) for v in rect]
            left, top = min(w - 1, round(x * w)), min(h - 1, round(y * h))
            right, bottom = max(left + 1, min(w, round((x + rw) * w))), max(top + 1, min(h, round((y + rh) * h)))
            image = image.crop((left, top, right, bottom))
        if crop.get("mirror"):
            image = ImageOps.mirror(image)
    if max_size:
        image.thumbnail(max_size, Image.Resampling.LANCZOS)
    background = crop.get("effects", {}).get("removeBackground", {}) if isinstance(crop, dict) else {}
    if isinstance(background, dict) and background.get("enabled"):
        image = _remove_background(image, background)
    color = crop.get("effects", {}).get("color", {}) if isinstance(crop, dict) else {}
    if isinstance(color, dict) and color.get("enabled"):
        alpha = image.getchannel("A") if image.mode == "RGBA" else None
        pixels = np.asarray(image.convert("RGB"), dtype=np.float32) / 255.0
        vibrance = max(0.0, min(3.0, float(color.get("vibrance", 100)) / 100))
        if vibrance != 1.0:
            luminance = np.sum(pixels * np.array([0.299, 0.587, 0.114], dtype=np.float32), axis=2, keepdims=True)
            chroma = pixels.max(axis=2, keepdims=True) - pixels.min(axis=2, keepdims=True)
            pixels = luminance + (pixels - luminance) * (1.0 + (vibrance - 1.0) * (1.0 - chroma))
        brightness = max(0.0, min(3.0, float(color.get("brightness", 100)) / 100))
        if brightness != 1.0:
            pixels *= brightness
        exposure = max(-4.0, min(4.0, float(color.get("exposure", 0))))
        if exposure:
            pixels *= 2.0 ** exposure
        contrast = max(0.0, min(3.0, float(color.get("contrast", 100)) / 100))
        if contrast != 1.0:
            pixels = (pixels - 0.5) * contrast + 0.5
        image = Image.fromarray(np.clip(pixels * 255.0, 0, 255).astype(np.uint8), "RGB")
        if alpha is not None:
            image.putalpha(alpha)
    arr = np.asarray(image, dtype=np.float32) / 255.0
    return torch.from_numpy(arr)[None, ...]


def _pose_variant_path(path, depth=False):
    if not depth or path.parent.name.casefold() == "depth":
        return path
    depth_path = asset_root() / "pose" / "depth" / f"{path.stem}.webp"
    return depth_path if depth_path.is_file() else path


def _lane_records(lane):
    gallery = {"person": "portrait", "clothing": "costume", "pose": "pose", "hairstyle": "hair", "scene": "Scene", "other": "other"}
    custom = {"person": "人像", "clothing": "服装", "pose": "姿势", "hairstyle": "发型", "scene": "场景", "other": "其它素材"}
    records = []
    gallery_root = asset_root() / gallery.get(lane, "__none__")
    categories = {}
    primary_categories = {}
    pose_angles = {}
    excluded_ids = set()
    metadata_dir = catalog_root()
    # Localized (-zh) catalogs carry the Chinese facet keys the random filters
    # match against (发长 / 分类 / 角度 / 分区 / 体系). Translated copies of the
    # same file (portrait.json, pose.json, ...) use different keys and would
    # otherwise overwrite those values with "未分类"/"" depending on glob order,
    # silently emptying the random candidate pool for e.g. person and pose.
    # Read non-localized files first and -zh catalogs last so Chinese values
    # always win, mirroring the assets API which only reads the -zh files.
    metadata_files = sorted(
        (metadata_dir.glob("*.json") if metadata_dir.is_dir() else ()),
        key=lambda p: (1 if "-zh" in p.stem else 0, p.name),
    )
    for metadata_file in metadata_files:
        try:
            data = json.loads(metadata_file.read_text(encoding="utf-8-sig"))
            for row in data if isinstance(data, list) else ():
                if isinstance(row, dict) and row.get("id"):
                    if lane == "pose" and row.get("体系") in {"全身单人・性感系", "双人缠绵"}:
                        excluded_ids.add(str(row["id"]).casefold())
                        continue
                    if lane == "person":
                        primary, category = row.get("分区") or "未分类", row.get("发长") or "未分类"
                    elif lane == "clothing":
                        if row.get("source") in {"charadb", "gia-anime"}:
                            primary, category = _external_costume_categories(row)
                        else:
                            primary = row.get("一级分类") or "现实"
                            category = row.get("分类") or "未分类"
                        if row.get("source") not in {"charadb", "gia-anime"} and category == "中国历代":
                            primary, category = "汉服", "汉服"
                    elif lane == "pose":
                        primary, category = row.get("体系") or "未分类", row.get("分类") or "未分类"
                        pose_angles[str(row["id"]).casefold()] = str(row.get("角度") or "")
                    elif lane == "hairstyle":
                        primary, category = row.get("发长") or "未分类", row.get("发型名称") or "未分类"
                    else:
                        primary = category = row.get("分类") or "未分类"
                    categories[str(row["id"]).casefold()] = str(category)
                    primary_categories[str(row["id"]).casefold()] = str(primary)
        except (OSError, ValueError):
            continue
    image_dir = gallery_root / "img"
    if image_dir.is_dir():
        records.extend(
            (p, categories.get(p.stem.casefold(), "未分类"), primary_categories.get(p.stem.casefold(), "未分类"), pose_angles.get(p.stem.casefold(), ""))
            for p in image_dir.rglob("*")
            if p.is_file() and p.suffix.lower() in EXTS
            and p.stem.casefold() not in excluded_ids
            and not any(part.casefold() in {"depth", "nsfw", "18+"} for part in p.relative_to(gallery_root).parts)
        )
    if gallery_root.is_dir():
        records.extend(
            (p, categories.get(p.stem.casefold(), "未分类"), primary_categories.get(p.stem.casefold(), "未分类"), pose_angles.get(p.stem.casefold(), ""))
            for p in gallery_root.iterdir()
            if p.is_file() and p.suffix.lower() in EXTS and p.stem.casefold() not in excluded_ids
        )
        for category_dir in gallery_root.iterdir():
            if not category_dir.is_dir() or category_dir.name.casefold() in {"img", "thumbs", "data", "depth", "nsfw", "18+"}:
                continue
            folder_category = "汉服" if lane == "clothing" and category_dir.name.casefold() == "hanfu" else category_dir.name
            for p in category_dir.rglob("*"):
                if not p.is_file() or p.suffix.lower() not in EXTS:
                    continue
                angle = ""
                if lane == "clothing" and category_dir.name.casefold() == "hanfu":
                    angle = {"front": "正面", "diag": "斜侧", "side": "侧面", "back": "背面"}.get(p.stem.rsplit("_", 1)[-1].casefold(), "")
                records.append((p, folder_category, folder_category, angle))
    extra = asset_root() / "自定义" / custom[lane]
    if extra.is_dir():
        for p in extra.rglob("*"):
            if p.is_file() and p.suffix.lower() in EXTS and "thumbs" not in p.parts:
                relative = p.relative_to(extra)
                category = relative.parts[0] if len(relative.parts) > 1 else "自定义"
                records.append((p, category, category, ""))
    if lane == "clothing":
        for url, row in _external_costume_index().items():
            if row.get("catalog"):
                continue
            primary, category = _external_costume_categories(row)
            records.append((url, category, primary, ""))
    elif lane in {"hairstyle", "pose"}:
        catalog = "hair" if lane == "hairstyle" else "pose"
        for url, row in _external_costume_index().items():
            if row.get("catalog") != catalog:
                continue
            primary, category = _external_costume_categories(row)
            records.append((url, category, primary, str(row.get("发色") or "") if lane == "hairstyle" else str(row.get("angle") or "")))
    elif lane == "scene":
        for url, row in _external_scene_index().items():
            if not url.endswith("/w900/" + str(row.get("filename"))):
                continue
            records.append((url, "Shisei 场景", "Shisei 场景", str(row.get("view") or "")))
    elif lane == "other":
        for url, row in _external_light_index().items():
            if not url.endswith("/w900/" + str(row.get("filename"))):
                continue
            records.append((url, "光线", "光线", str(row.get("view") or "")))
    return records


class PoseWearStudio:
    @classmethod
    def IS_CHANGED(cls, **kwargs):
        # Ensure enabled random lanes are reselected on every queued generation.
        return float("nan")

    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {
            "selection_json": ("STRING", {"default": "{}", "multiline": False, "tooltip": "由工作台自动填写"}),
            **{f"random_{lane}": ("BOOLEAN", {"default": False}) for lane in LANES},
        }}

    RETURN_TYPES = ("IMAGE", "IMAGE", "IMAGE", "IMAGE", "IMAGE", "IMAGE")
    RETURN_NAMES = LABELS
    FUNCTION = "build"
    CATEGORY = "Time CharStudio"

    def build(self, selection_json, **kwargs):
        try:
            selected = json.loads(selection_json or "{}")
        except (TypeError, json.JSONDecodeError):
            selected = {}
        if not isinstance(selected, dict):
            selected = {}
        presets = selected.get("__cropPresets", {}) if isinstance(selected, dict) else {}
        random_categories = selected.get("__randomCategories", {}) if isinstance(selected, dict) else {}
        random_favorites = selected.get("__randomFavorites", {}) if isinstance(selected, dict) else {}
        random_primary = selected.get("__randomPrimary", {}) if isinstance(selected, dict) else {}
        random_paths = selected.get("__randomPaths", {}) if isinstance(selected, dict) else {}
        hanfu_card_views = selected.get("__hanfuCardViews", {}) if isinstance(selected, dict) else {}
        hanfu_card_views = {
            str(Path(base).resolve()).casefold(): str(Path(view).resolve())
            for base, view in hanfu_card_views.items()
            if isinstance(base, str) and isinstance(view, str)
        } if isinstance(hanfu_card_views, dict) else {}
        pose_angle = str(selected.get("__poseAngleFilter", "正面")) if isinstance(selected, dict) else "正面"
        hair_color = str(selected.get("__hairColorFilter", "棕发")) if isinstance(selected, dict) else "棕发"
        hanfu_view = str(selected.get("__hanfuViewFilter", "正面")) if isinstance(selected, dict) else "正面"

        def hanfu_base_path(value):
            path = Path(value)
            match = re.fullmatch(r"(costume_C\d+)_(?:front|diag|side|back)", path.stem, flags=re.IGNORECASE)
            return str(path.with_name(f"{match.group(1)}_front{path.suffix}").resolve()).casefold() if match else ""

        images = []
        actual = []
        for lane in LANES:
            item = dict(selected.get(lane) or {})
            if kwargs.get(f"random_{lane}"):
                categories = random_categories.get(lane) if isinstance(random_categories, dict) else None
                if isinstance(categories, list) and "*" in categories:
                    categories = None
                records = _lane_records(lane)
                primary = random_primary.get(lane, "") if isinstance(random_primary, dict) else ""
                favorite_paths = {
                    str(Path(path).resolve() if not str(path).startswith("https://") else path).casefold()
                    for path in random_favorites.get(lane, [])
                } if isinstance(random_favorites, dict) else set()
                record_path = lambda value: str(Path(value).resolve()) if not str(value).startswith("https://") else str(value)
                scope = random_paths.get(lane) if isinstance(random_paths, dict) else None
                allowed_paths = {
                    (str(Path(path).resolve()) if not str(path).startswith("https://") else str(path)).casefold()
                    for path in scope
                } if isinstance(scope, list) else None
                candidates = [
                    path for path, category, primary_category, angle in records
                    if (not primary or primary_category == primary)
                    and (allowed_paths is None or record_path(path).casefold() in allowed_paths)
                    and (lane != "pose" or pose_angle == "全部" or angle == pose_angle)
                    and (lane != "hairstyle" or hair_color == "全部" or angle == hair_color)
                    and (lane != "clothing" or primary_category != "汉服" or hanfu_view == "全部" or angle == hanfu_view)
                    and (
                        lane != "clothing" or primary_category != "汉服" or hanfu_view != "全部"
                        or hanfu_base_path(path) not in hanfu_card_views
                        or record_path(path).casefold() == hanfu_card_views[hanfu_base_path(path)].casefold()
                    )
                    and (
                        categories is None
                        or category in categories
                        or ("收藏" in categories and record_path(path).casefold() in favorite_paths)
                    )
                ]
                if candidates:
                    item["path"] = record_path(random.choice(candidates))
                    item.pop("rect", None)
                    if isinstance(presets, dict) and lane in presets:
                        # The Studio's "apply to later" preset is saved as an object
                        # {"rect": [...], "cropEnabled": bool}; older workflows saved
                        # a bare [x, y, w, h] array. Normalize both to the array that
                        # _load_image() expects, otherwise the crop silently no-ops.
                        _preset = presets[lane]
                        if isinstance(_preset, dict):
                            _rect = _preset.get("rect")
                            if isinstance(_rect, list):
                                item["rect"] = _rect
                            if _preset.get("cropEnabled") is False:
                                item["cropEnabled"] = False
                        elif isinstance(_preset, list):
                            item["rect"] = _preset
            elif lane == "clothing" and item.get("category") == "汉服" and hanfu_view == "全部":
                # Keep the selected garment's own view when using a fixed slot.
                base = item.get("basePath") or item.get("path")
                selected_view = hanfu_card_views.get(str(Path(base).resolve()).casefold()) if base else None
                if selected_view:
                    item["path"] = selected_view
            raw = item.get("path", "") if isinstance(item, dict) else ""
            is_remote = str(raw).startswith("https://")
            path = str(raw) if is_remote else (Path(raw).resolve() if raw else None)
            if path and lane == "pose" and item.get("depth") and not is_remote:
                path = _pose_variant_path(path, depth=True)
            allowed = (_external_costume_record(path) or _external_scene_record(path) or _external_light_record(path)) if is_remote else (path and (ROOT.resolve() in path.parents or asset_root() in path.parents))
            if allowed and (is_remote or (path.is_file() and path.suffix.lower() in EXTS)):
                try:
                    image = _load_image(path, item)
                    images.append(image)
                    # selectedPath is the raw slot path chosen for this run,
                    # before pose depth / crop rewrites. The front end writes it
                    # back into selection_json after a "random on each run" so
                    # the Studio/board shows the same asset the node rendered.
                    actual.append({"lane": lane, "path": str(path), "selectedPath": str(raw) if raw else "", "rect": item.get("rect"), "mirror": bool(item.get("mirror")), "width": int(image.shape[2]), "height": int(image.shape[1])})
                except Exception:
                    images.append(_blank_image())
                    actual.append({"lane": lane, "path": "", "width": 0, "height": 0})
            else:
                images.append(_blank_image())
                actual.append({"lane": lane, "path": "", "width": 0, "height": 0})
        return {"ui": {"timecharstudio_selection": actual}, "result": tuple(images)}


NODE_CLASS_MAPPINGS = {
    "TimeCharStudio": PoseWearStudio,
}
# No legacy alias is registered: old workflows need the node re-added once.
# English display uses "Time CharStudio".
# NOTE: TimeCharStudioImageBatch (null-safe batch image) has been moved to the
# Time-image custom node package (custom_nodes/Time-image/image_batch.py).
NODE_DISPLAY_NAME_MAPPINGS = {
    "TimeCharStudio": "Time・角色工坊",
}
