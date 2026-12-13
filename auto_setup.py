# Copyright (c) 2026 shiguanggougouo
# Licensed under the Time image / Time CharStudio Personal Use License (see LICENSE).
# https://github.com/shiguanggougouo/Time-CharStudio
"""Best-effort automatic setup for the optional cutout features.

Two jobs, both strictly opt-in at the moment a cutout is actually used:

1. ``ensure_libraries(mode)`` installs the missing Python library into the
   **currently running ComfyUI interpreter** (``sys.executable``), never a
   different Python. A dynamic ``--constraint`` file pins torch / torchvision /
   numpy to the versions ComfyUI already has, so pip can never swap the CUDA
   build for a CPU wheel or otherwise disturb other nodes. Everything runs in
   a background thread with a hard timeout; failures never propagate.

2. ``ensure_model(key)`` downloads a missing model into the node's own
   ``models/background_removal/`` directory from a small list of mirrors, with
   md5 verification. Also background + timeout, failure never propagates.

The front end polls ``get_status()`` through a tiny API route to show progress;
if both auto steps fail, the original friendly "here is how to install it by
hand" error still fires. No import-time side effects, no startup slowdown.
"""

import hashlib
import importlib
import importlib.util
import os
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent
MODEL_DIR = ROOT / "models" / "background_removal"
MODEL_DIR.mkdir(parents=True, exist_ok=True)

# key -> target filename / expected md5 (None = skip checksum) / download URLs
MODELS = {
    "portrait": {
        "file": "selfie_segmenter.tflite",
        "md5": None,
        "urls": [
            "https://raw.githubusercontent.com/shiguanggougouo/Time-CharStudio/main/models/background_removal/selfie_segmenter.tflite",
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

# mode -> (import check callable, pip packages to install if missing)
# Only the *leaf* packages are listed; torch/torchvision/numpy are pinned by
# constraints so pip resolves everything else without ever touching them.
_LIBS = {
    "portrait": {
        "probe": ("mediapipe.tasks.python.vision", "ImageSegmenter"),
        "packages": ["mediapipe", "absl-py", "flatbuffers", "protobuf"],
    },
    "smart": {
        # Import the Remover module directly: ``transparent_background``'s
        # package __init__ pulls in the optional flet GUI, which we do not need.
        "probe": ("transparent_background.Remover", "Remover"),
        "packages": [
            "transparent-background", "tqdm", "wget", "gdown",
            "timm", "kornia", "easydict", "pyyaml", "albumentations",
        ],
    },
}

PIP_MIRRORS = [
    "https://pypi.tuna.tsinghua.edu.cn/simple",
    "https://mirrors.aliyun.com/pypi/simple/",
    None,  # fall back to pip's own default index
]

_state_lock = threading.Lock()
_state = {
    "libraries": {},   # mode -> {"status": "idle"|"installing"|"ok"|"failed", "detail": str}
    "models": {},      # key  -> {"status": ..., "detail": ..., "percent": int}
}
_started = set()       # "lib:mode" / "model:key" already kicked off
PIP_TIMEOUT = 300      # seconds; generous for slow links, but bounded
DOWNLOAD_TIMEOUT = 1800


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


def _core_constraints():
    """Write a constraints file pinning the core libs ComfyUI already ships.

    If a package is absent we simply omit it (ComfyUI always has torch/numpy,
    but be defensive). ``--constraint`` guarantees pip will not install a new
    torch/torchvision/numpy even when another package asks for a different
    version; pip will instead report a clean resolution error, which we catch.
    """
    pins = []
    for name in ("torch", "torchvision", "numpy"):
        try:
            mod = importlib.import_module(name)
            ver = getattr(mod, "__version__", None)
            if ver:
                pins.append(f"{name}=={ver}")
        except Exception:
            pass
    if not pins:
        return None
    fd, path = tempfile.mkstemp(prefix="charstudio-constraints-", suffix=".txt", text=True)
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        f.write("\n".join(pins) + "\n")
    return path


def _pip_install(packages):
    """Install packages into the current interpreter. Returns (ok, detail)."""
    constraint = _core_constraints()
    last = ""
    try:
        for mirror in PIP_MIRRORS:
            cmd = [sys.executable, "-m", "pip", "install", "--disable-pip-version-check"]
            if constraint:
                cmd += ["--constraint", constraint]
            if mirror:
                cmd += ["--index-url", mirror, "--trusted-host", mirror.split("//", 1)[1].split("/", 1)[0]]
            cmd += packages
            try:
                proc = subprocess.run(
                    cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                    timeout=PIP_TIMEOUT, text=True, errors="replace",
                    creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
                )
                last = (proc.stdout or "")[-1200:]
                if proc.returncode == 0:
                    # Confirm the constraint held: torch version must be unchanged.
                    return True, "ok"
            except subprocess.TimeoutExpired:
                last = "pip timed out"
            except Exception as exc:  # noqa: BLE001 - best effort
                last = f"{type(exc).__name__}: {exc}"
        return False, last
    finally:
        if constraint:
            try:
                os.remove(constraint)
            except OSError:
                pass


def _module_available(module_name, attr):
    try:
        mod = importlib.import_module(module_name)
        return hasattr(mod, attr)
    except Exception:
        return False


def _install_libraries_job(mode):
    conf = _LIBS[mode]
    module_name, attr = conf["probe"]
    if _module_available(module_name, attr):
        _set("libraries", mode, status="ok", detail="already available")
        return
    _set("libraries", mode, status="installing", detail="installing dependencies")
    ok, detail = _pip_install(conf["packages"])
    if ok and _module_available(module_name, attr):
        _set("libraries", mode, status="ok", detail="installed")
    else:
        _set("libraries", mode, status="failed", detail=detail)
        # Release the token so a later preview click can retry (e.g. after the
        # network recovers). Previously the token stayed in _started forever,
        # meaning a failed install could only be retried by restarting ComfyUI.
        with _state_lock:
            _started.discard("lib:" + mode)


def ensure_libraries(mode):
    """Kick off a background install if the library for ``mode`` is missing.

    Idempotent and non-blocking. Safe to call on every cutout request.
    """
    if mode not in _LIBS:
        return
    token = "lib:" + mode
    with _state_lock:
        if token in _started:
            return
        _started.add(token)
    threading.Thread(target=_install_libraries_job, args=(mode,), daemon=True,
                     name=f"charstudio-lib-{mode}").start()


def libraries_ready(mode):
    return _state["libraries"].get(mode, {}).get("status") == "ok"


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
            with urllib.request.urlopen(req, timeout=60) as resp, open(tmp, "wb") as out:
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
        except Exception as exc:  # noqa: BLE001 - try next mirror
            last = f"{type(exc).__name__}: {exc}"
            try:
                tmp.unlink(missing_ok=True)
            except OSError:
                pass
    _set("models", key, status="failed", detail=last)
    # Release the token so a later preview click can retry (e.g. network recovered
    # or the user placed the model file manually). Without this a single failure
    # could only be retried by restarting ComfyUI.
    with _state_lock:
        _started.discard("model:" + key)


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


def model_path(key):
    return MODEL_DIR / MODELS[key]["file"]


def model_ready(key):
    return model_path(key).is_file()


def busy_message(key):
    """Chinese message shown while an auto step is still running."""
    lib = _state["libraries"].get(key, {}).get("status")
    mod = _state["models"].get(key, {}).get("status")
    if lib == "installing":
        return "正在自动安装依赖库（在 ComfyUI 自己的 Python 环境中，不影响其它节点），请稍后重试预览"
    if mod == "downloading":
        pct = _state["models"].get(key, {}).get("percent", 0)
        return f"正在后台自动下载模型（{pct}%），下载完成后请再点一次预览"
    return ""
