#!/usr/bin/env python3
"""Split 4-view orthographic turnaround sheets and reconstruct multi-view 3D meshes via Hunyuan3D-2mv."""
import argparse
import gc
import json
import os
import sys
import time
from collections import deque
from pathlib import Path

os.environ.setdefault("HF_HOME", "D:/AI/hf_cache")

import numpy as np
from PIL import Image


def split_turnaround_to_rgba(
    sheet_path: Path,
    out_dir: Path,
    bg_tol: float = 0.095,
    canvas_size: int = 1024,
    pad_ratio: float = 0.10,
    view_order=("front", "left", "back", "right"),
) -> dict[str, Path]:
    """Strip flat studio backdrop via border BFS, find 4 horizontal islands, and save centered square RGBA PNGs."""
    img = Image.open(sheet_path).convert("RGBA")
    arr = np.asarray(img, dtype=np.float32) / 255.0
    h, w, _ = arr.shape

    # Sample top-left & top-right corners for background color reference
    bg_rgb = np.median(
        np.vstack([arr[:8, :8, :3].reshape(-1, 3), arr[:8, -8:, :3].reshape(-1, 3)]),
        axis=0,
    )
    diff = np.linalg.norm(arr[:, :, :3] - bg_rgb, axis=2)

    visited = np.zeros((h, w), dtype=bool)
    is_bg = np.zeros((h, w), dtype=bool)
    q = deque()
    for x in range(w):
        for y in (0, h - 1):
            if diff[y, x] < bg_tol and not visited[y, x]:
                visited[y, x] = True
                q.append((y, x))
    for y in range(h):
        for x in (0, w - 1):
            if diff[y, x] < bg_tol and not visited[y, x]:
                visited[y, x] = True
                q.append((y, x))

    while q:
        cy, cx = q.popleft()
        is_bg[cy, cx] = True
        for ny, nx in ((cy - 1, cx), (cy + 1, cx), (cy, cx - 1), (cy, cx + 1)):
            if 0 <= ny < h and 0 <= nx < w and not visited[ny, nx] and diff[ny, nx] < bg_tol:
                visited[ny, nx] = True
                q.append((ny, nx))

    # Clear enclosed pale pockets between legs/capes (border-safe low-gradient bright regions below shoulder level)
    grad_y = np.abs(np.diff(arr[:, :, :3], axis=0, prepend=arr[:1, :, :3])).max(axis=2)
    grad_x = np.abs(np.diff(arr[:, :, :3], axis=1, prepend=arr[:, :1, :3])).max(axis=2)
    grad = np.maximum(grad_y, grad_x)
    yy_idx = np.arange(h)[:, None] / float(h)
    pockets = (~is_bg) & (yy_idx > 0.36) & (diff < 0.058) & (grad < 0.025)
    is_bg = is_bg | pockets

    alpha = np.where(is_bg, 0, 255).astype(np.uint8)
    rgba = np.dstack([(arr[:, :, :3] * 255.0).clip(0, 255).astype(np.uint8), alpha])

    # Segment 4 view columns along horizontal projection
    col_has_fg = (alpha > 128).any(axis=0)
    spans = []
    in_span = False
    start_x = 0
    for x in range(w):
        if col_has_fg[x] and not in_span:
            in_span = True
            start_x = x
        elif not col_has_fg[x] and in_span:
            if x - start_x > 25:
                spans.append((start_x, x))
            in_span = False
    if in_span and w - start_x > 25:
        spans.append((start_x, w))

    # Fallback to equal 4 quarters if two views slightly touch horizontally
    if len(spans) != len(view_order):
        step = w // len(view_order)
        spans = [(i * step, (i + 1) * step if i < len(view_order) - 1 else w) for i in range(len(view_order))]

    out_dir.mkdir(parents=True, exist_ok=True)
    saved = {}
    for name, (x0, x1) in zip(view_order, spans):
        sub = rgba[:, x0:x1]
        ys, xs = np.where(sub[:, :, 3] > 128)
        if len(ys) == 0:
            raise RuntimeError(f"Empty foreground for split view '{name}' in {sheet_path}")
        y0, y1 = int(ys.min()), int(ys.max()) + 1
        cx0, cx1 = int(xs.min()), int(xs.max()) + 1
        crop = Image.fromarray(sub[y0:y1, cx0:cx1], mode="RGBA")
        cw, ch = crop.size
        usable = int(canvas_size * (1.0 - 2.0 * pad_ratio))
        scale = min(usable / max(1, cw), usable / max(1, ch))
        nw, nh = max(1, int(round(cw * scale))), max(1, int(round(ch * scale)))
        resized = crop.resize((nw, nh), Image.Resampling.LANCZOS)
        canvas = Image.new("RGBA", (canvas_size, canvas_size), (0, 0, 0, 0))
        ox = (canvas_size - nw) // 2
        oy = (canvas_size - nh) // 2
        canvas.paste(resized, (ox, oy))
        out_path = out_dir / f"{name}.png"
        canvas.save(out_path)
        saved[name] = out_path
    return saved


def main():
    parser = argparse.ArgumentParser(description="Run Hunyuan3D-2mv multi-view 3D reconstruction.")
    parser.add_argument("--turnaround", type=str, default="", help="4-view ortho turnaround JPG/PNG to auto-split.")
    parser.add_argument("--front", type=str, default="")
    parser.add_argument("--left", type=str, default="")
    parser.add_argument("--back", type=str, default="")
    parser.add_argument("--right", type=str, default="")
    parser.add_argument("--out", type=str, required=True, help="Output GLB file path.")
    parser.add_argument("--steps", type=int, default=35)
    parser.add_argument("--octree", type=int, default=256)
    parser.add_argument("--chunks", type=int, default=8000)
    parser.add_argument("--seed", type=int, default=1349)
    parser.add_argument("--repo", type=str, default="tencent/Hunyuan3D-2mv")
    parser.add_argument("--subfolder", type=str, default="hunyuan3d-dit-v2-mv")
    args = parser.parse_args()

    out_glb = Path(args.out)
    out_glb.parent.mkdir(parents=True, exist_ok=True)
    split_dir = out_glb.parent / f"{out_glb.stem}_views"

    if args.turnaround:
        view_paths = split_turnaround_to_rgba(Path(args.turnaround), split_dir)
    else:
        view_paths = {}
        for k, v in (("front", args.front), ("left", args.left), ("back", args.back), ("right", args.right)):
            if v:
                view_paths[k] = Path(v)

    if "front" not in view_paths:
        raise ValueError("Provide --turnaround or explicit --front [--left --back --right] images.")

    import torch
    from hy3dgen.shapegen import Hunyuan3DDiTFlowMatchingPipeline

    images = {k: Image.open(p).convert("RGBA") for k, p in view_paths.items()}
    t0 = time.time()
    pipe = Hunyuan3DDiTFlowMatchingPipeline.from_pretrained(
        args.repo,
        subfolder=args.subfolder,
        variant="fp16",
        dtype=torch.float16,
        device="cuda",
    )

    gen = torch.Generator(device="cuda").manual_seed(args.seed)
    t_gen = time.time()
    mesh = pipe(
        image=images,
        num_inference_steps=args.steps,
        octree_resolution=args.octree,
        num_chunks=args.chunks,
        generator=gen,
        output_type="trimesh",
    )[0]
    mesh.export(str(out_glb))
    v_cnt, f_cnt = int(len(mesh.vertices)), int(len(mesh.faces))
    del mesh, pipe
    gc.collect()
    torch.cuda.empty_cache()

    payload = {
        "ok": True,
        "out_glb": str(out_glb),
        "views": {k: str(v) for k, v in view_paths.items()},
        "vertices": v_cnt,
        "faces": f_cnt,
        "load_sec": round(t_gen - t0, 2),
        "gen_sec": round(time.time() - t_gen, 2),
        "vram_peak_mb": round(torch.cuda.max_memory_allocated() / (1024 * 1024), 1),
    }
    sys.stdout.write(json.dumps(payload, indent=2) + "\n")


if __name__ == "__main__":
    main()
