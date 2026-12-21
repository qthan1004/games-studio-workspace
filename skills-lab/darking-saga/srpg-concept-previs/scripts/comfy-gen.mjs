#!/usr/bin/env node
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { randomInt } from "node:crypto";

// Parse CLI flags into an options object with Z-Image-Turbo defaults.
function parseArgs(argv) {
  const opts = {
    check: false,
    baseUrl: "http://127.0.0.1:8188",
    prompt: "",
    promptFile: "",
    out: "",
    width: 896,
    height: 1152,
    steps: 8,
    cfg: 1,
    shift: 3,
    sampler: "res_multistep",
    scheduler: "simple",
    seed: null,
    prefix: "darking_saga",
    unet: "",
    clip: "",
    vae: "",
    timeoutSec: 180,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--check") opts.check = true;
    else if (a === "--base-url" && argv[i + 1]) opts.baseUrl = argv[++i].replace(/\/+$/, "");
    else if (a === "--prompt" && argv[i + 1]) opts.prompt = argv[++i];
    else if (a === "--prompt-file" && argv[i + 1]) opts.promptFile = argv[++i];
    else if (a === "--out" && argv[i + 1]) opts.out = argv[++i];
    else if (a === "--width" && argv[i + 1]) opts.width = Number(argv[++i]);
    else if (a === "--height" && argv[i + 1]) opts.height = Number(argv[++i]);
    else if (a === "--steps" && argv[i + 1]) opts.steps = Number(argv[++i]);
    else if (a === "--cfg" && argv[i + 1]) opts.cfg = Number(argv[++i]);
    else if (a === "--shift" && argv[i + 1]) opts.shift = Number(argv[++i]);
    else if (a === "--sampler" && argv[i + 1]) opts.sampler = argv[++i];
    else if (a === "--scheduler" && argv[i + 1]) opts.scheduler = argv[++i];
    else if (a === "--seed" && argv[i + 1]) opts.seed = Number(argv[++i]);
    else if (a === "--prefix" && argv[i + 1]) opts.prefix = argv[++i];
    else if (a === "--unet" && argv[i + 1]) opts.unet = argv[++i];
    else if (a === "--clip" && argv[i + 1]) opts.clip = argv[++i];
    else if (a === "--vae" && argv[i + 1]) opts.vae = argv[++i];
    else if (a === "--timeout-sec" && argv[i + 1]) opts.timeoutSec = Number(argv[++i]);
  }
  return opts;
}

// Fetch JSON from ComfyUI with clear HTTP error reporting.
async function fetchJson(url, init) {
  const res = await fetch(url, init);
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`HTTP ${res.status} ${res.statusText} at ${url}: ${body}`);
  }
  return res.json();
}

// Pick first installed model filename matching ordered preference patterns.
function pickModel(installed, patterns, explicitName, kind) {
  if (explicitName) {
    if (!installed.includes(explicitName)) {
      throw new Error(`Requested ${kind} "${explicitName}" not found in ComfyUI: [${installed.join(", ")}]`);
    }
    return explicitName;
  }
  for (const re of patterns) {
    const match = installed.find((name) => re.test(name));
    if (match) return match;
  }
  throw new Error(`No matching ${kind} found in ComfyUI: [${installed.join(", ")}]`);
}

// Query live ComfyUI system stats and Z-Image-Turbo model availability.
async function inspectComfy(baseUrl) {
  const [stats, unets, clips, vaes] = await Promise.all([
    fetchJson(`${baseUrl}/system_stats`),
    fetchJson(`${baseUrl}/models/diffusion_models`),
    fetchJson(`${baseUrl}/models/text_encoders`),
    fetchJson(`${baseUrl}/models/vae`),
  ]);

  const gpu = stats?.devices?.[0] ?? {};
  const detected = {
    zImageUnet: unets.filter((n) => /z_image_turbo/i.test(n)),
    qwenClip: clips.filter((n) => /qwen_3_4b/i.test(n)),
    aeVae: vaes.filter((n) => /^ae\.safetensors$/i.test(n)),
  };

  return {
    ok: detected.zImageUnet.length > 0 && detected.qwenClip.length > 0 && detected.aeVae.length > 0,
    baseUrl,
    comfyVersion: stats?.system?.comfyui_version ?? "unknown",
    gpuName: gpu.name ?? "unknown",
    vramFreeGB: gpu.vram_free ? Number((gpu.vram_free / 1e9).toFixed(2)) : null,
    detected,
    allModels: { diffusion_models: unets, text_encoders: clips, vae: vaes },
  };
}

// Build the official Comfy-Org Z-Image-Turbo API workflow graph.
function buildZImageWorkflow({ prompt, width, height, steps, cfg, shift, sampler, scheduler, seed, prefix, unet, clip, vae }) {
  return {
    "28": {
      class_type: "UNETLoader",
      inputs: { unet_name: unet, weight_dtype: "default" },
    },
    "30": {
      class_type: "CLIPLoader",
      inputs: { clip_name: clip, type: "lumina2", device: "default" },
    },
    "29": {
      class_type: "VAELoader",
      inputs: { vae_name: vae },
    },
    "11": {
      class_type: "ModelSamplingAuraFlow",
      inputs: { model: ["28", 0], shift },
    },
    "27": {
      class_type: "CLIPTextEncode",
      inputs: { clip: ["30", 0], text: prompt },
    },
    "33": {
      class_type: "ConditioningZeroOut",
      inputs: { conditioning: ["27", 0] },
    },
    "13": {
      class_type: "EmptySD3LatentImage",
      inputs: { width, height, batch_size: 1 },
    },
    "3": {
      class_type: "KSampler",
      inputs: {
        model: ["11", 0],
        seed,
        steps,
        cfg,
        sampler_name: sampler,
        scheduler,
        positive: ["27", 0],
        negative: ["33", 0],
        latent_image: ["13", 0],
        denoise: 1,
      },
    },
    "8": {
      class_type: "VAEDecode",
      inputs: { samples: ["3", 0], vae: ["29", 0] },
    },
    "9": {
      class_type: "SaveImage",
      inputs: { images: ["8", 0], filename_prefix: prefix },
    },
  };
}

// Poll ComfyUI history until SaveImage produces an output or execution fails.
async function waitForJob(baseUrl, promptId, timeoutSec) {
  const deadline = Date.now() + timeoutSec * 1000;
  while (Date.now() < deadline) {
    const history = await fetchJson(`${baseUrl}/history/${encodeURIComponent(promptId)}`);
    const entry = history?.[promptId];
    if (entry) {
      if (entry.status?.status_str === "error") {
        const errMsg = JSON.stringify(entry.status?.messages ?? entry.status);
        throw new Error(`ComfyUI execution error for ${promptId}: ${errMsg}`);
      }
      const images = entry.outputs?.["9"]?.images;
      if (Array.isArray(images) && images.length > 0 && entry.status?.completed !== false) {
        return images[0];
      }
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error(`Timed out after ${timeoutSec}s waiting for ComfyUI prompt ${promptId}`);
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));

  if (opts.check) {
    const report = await inspectComfy(opts.baseUrl);
    console.log(JSON.stringify(report, null, 2));
    process.exit(report.ok ? 0 : 1);
  }

  const promptText = opts.promptFile ? readFileSync(resolve(opts.promptFile), "utf8").trim() : opts.prompt.trim();
  if (!promptText || !opts.out) {
    console.error("Usage: comfy-gen.mjs --check | --prompt <text> --out <path> [--width 896 --height 1152 --steps 8 --cfg 1 --seed <n>]");
    process.exit(1);
  }

  const info = await inspectComfy(opts.baseUrl);
  const unet = pickModel(
    info.allModels.diffusion_models,
    [/z_image_turbo_nvfp4/i, /z_image_turbo_int8/i, /z_image_turbo_bf16/i, /z_image_turbo/i],
    opts.unet,
    "diffusion_model"
  );
  const clip = pickModel(
    info.allModels.text_encoders,
    [/qwen_3_4b_fp8_mixed/i, /qwen_3_4b_fp4_mixed/i, /qwen_3_4b\.safetensors/i, /qwen_3_4b/i],
    opts.clip,
    "text_encoder"
  );
  const vae = pickModel(info.allModels.vae, [/^ae\.safetensors$/i], opts.vae, "vae");

  const seed = Number.isInteger(opts.seed) ? opts.seed : randomInt(1, 2147483647);
  const workflow = buildZImageWorkflow({
    prompt: promptText,
    width: opts.width,
    height: opts.height,
    steps: opts.steps,
    cfg: opts.cfg,
    shift: opts.shift,
    sampler: opts.sampler,
    scheduler: opts.scheduler,
    seed,
    prefix: opts.prefix,
    unet,
    clip,
    vae,
  });

  const startedAt = Date.now();
  const submitted = await fetchJson(`${opts.baseUrl}/prompt`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prompt: workflow }),
  });

  if (submitted.node_errors && Object.keys(submitted.node_errors).length > 0) {
    throw new Error(`ComfyUI rejected workflow nodes: ${JSON.stringify(submitted.node_errors)}`);
  }

  const imageMeta = await waitForJob(opts.baseUrl, submitted.prompt_id, opts.timeoutSec);
  const qs = new URLSearchParams({
    filename: imageMeta.filename,
    subfolder: imageMeta.subfolder ?? "",
    type: imageMeta.type ?? "output",
  });
  const imgRes = await fetch(`${opts.baseUrl}/view?${qs.toString()}`);
  if (!imgRes.ok) {
    throw new Error(`Failed to fetch output image (${imgRes.status} ${imgRes.statusText})`);
  }

  const outPath = resolve(opts.out);
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, Buffer.from(await imgRes.arrayBuffer()));

  console.log(
    JSON.stringify(
      {
        ok: true,
        promptId: submitted.prompt_id,
        seed,
        elapsedMs: Date.now() - startedAt,
        unet,
        clip,
        vae,
        comfyImage: imageMeta,
        outputPath: outPath,
      },
      null,
      2
    )
  );
}

main().catch((err) => {
  console.error(err?.stack || String(err));
  process.exit(1);
});
