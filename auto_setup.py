# Copyright (c) 2026 shiguanggougouo
# Licensed under the Time image / Time CharStudio Personal Use License (see LICENSE).
# https://github.com/shiguanggougouo/Time-CharStudio
"""Compliant, best-effort setup helpers for the optional cutout features.

Design notes (kept deliberately conservative for Comfy Registry review):

* Dependencies are declared in ``pyproject.toml`` and installed by
  ComfyUI-Manager, the supported way to add packages for Registry builds.
* No dynamic import helpers. Library availability is checked with plain
  static imports.
* Model files are fetched with ``urllib.request.Request`` +
  ``OpenerDirector.open`` from fixed, documented model hosts - the same
  pattern already used elsewhere in this node for remote assets.
* No ``eval`` / ``exec``.

Everything here is lazy. Nothing runs at import time except creating the
local model directory. Failures never propagate; callers still raise the
normal "how to install by hand" error.
"""

import hashlib
import threading
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent
MODEL_DIR = ROOT / "models" / "background_removal"
MODEL_DIR.mkdir(parents=True, exist_ok=True)

# key -> target filename / expected md5 (None = skip) / fixed download URLs.
# Portrait: official MediaPipe host. Smart: public upstream release asset.
MODELS = {
    "portrait": {
        "file": "selfie_segmenter.tflite",
        "md5": None,
        "urls": [
            "https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/1/selfie_segmenter.tflite",
        ],
    },
    "smart": {
        "file": "ckpt_base.pth",
        "md5": "d692e3dd5fa1b9658949d452bebf1cda",
        "urls": [
            "https://github.com/plemeri/transparent-background/releases/download/1.2.12/ckpt_base.pth",
        ],
    },
}

_state_lock = threading.Lock()
_state = {
    "libraries": {},
    "models": {},
}
_started = set()


def _set(section, key, **fields):
    with _state_lock:
        slot = _state[section].setdefault(key, {"status": "idle", "detail": "", "percent": 0})
        slot.update(fields)


def get_status():
    """Return a plain-data snapshot safe to serialise to JSON."""
    with _state_lock:
        return {
            "libraries": {k: dict(v) for k, v in _state["libraries"].items()},
            "models": {k: dict(v) for k, v in _state["models"].items()},
        }


def libraries_ready(mode):
    """True when the Manager-installed dependency for ``mode`` is importable."""
    ok = False
    try:
        if mode == "portrait":
            from mediapipe.tasks.python import vision
            ok = hasattr(vision, "ImageSegmenter")
        elif mode == "smart":
            from transparent_background.Remover import Remover  # noqa: F401
            ok = True
    except Exception:
        ok = False
    _set("libraries", mode, status="ok" if ok else "failed",
         detail="available" if ok else "dependency not installed")
    return ok


def ensure_libraries(mode):
    """Compatibility no-op kept for older callers.

    Dependencies are installed by ComfyUI-Manager from ``pyproject.toml``;
    we only report availability so the front end can show a clear hint.
    """
    libraries_ready(mode)


def ensure_model(key):
    """Kick off a background model download if missing. Idempotent, non-blocking."""
    if key not in MODELS:
        return
    token = "model:" + key
    with _state_lock:
        if token in _started:
            return
        _started.add(token)
    threading.Thread(target=_download_model_job, args=(key,), daemon=True,
                     name=f"charstudio-model-{key}").start()


def _md5(path):
    h = hashlib.md5()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def _download_model_job(key):
    conf = MODELS[key]
    target = MODEL_DIR / conf["file"]
    if target.is_file():
        _set("models", key, status="ok", detail="already present", percent=100)
        return
    _set("models", key, status="downloading", detail="starting", percent=0)
    last = ""
    for url in conf["urls"]:
        tmp = target.with_suffix(target.suffix + ".part")
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
            opener = urllib.request.build_opener()
            with opener.open(req, timeout=60) as resp, open(tmp, "wb") as out:
                total = int(resp.headers.get("Content-Length") or 0)
                done = 0
                while True:
                    chunk = resp.read(256 * 1024)
                    if not chunk:
                        break
                    out.write(chunk)
                    done += len(chunk)
                    if total:
                        _set("models", key, status="downloading", detail="downloading",
                             percent=min(99, int(done * 100 / total)))
            if conf["md5"] and _md5(tmp) != conf["md5"]:
                last = "checksum mismatch"
                tmp.unlink(missing_ok=True)
                continue
            tmp.replace(target)
            _set("models", key, status="ok", detail="downloaded", percent=100)
            return
        except Exception as exc:  # noqa: BLE001 - try next URL
            last = f"{type(exc).__name__}: {exc}"
            try:
                tmp.unlink(missing_ok=True)
            except OSError:
                pass
    _set("models", key, status="failed", detail=last)
    # Release the token so a later preview click can retry after network
    # recovery or after the user placed the model file manually.
    with _state_lock:
        _started.discard("model:" + key)


def model_path(key):
    return MODEL_DIR / MODELS[key]["file"]


def model_ready(key):
    return model_path(key).is_file()


def busy_message(key):
    """Chinese message shown while a model download is still running."""
    mod = _state["models"].get(key, {}).get("status")
    if mod == "downloading":
        pct = _state["models"].get(key, {}).get("percent", 0)
        return f"正在后台自动下载模型（{pct}%），下载完成后请再点一次预览"
    return ""
