#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const VALID_STEPS = new Set([
  "1_face",
  "2_fullbody",
  "3a_weapon",
  "3b_props",
  "4_turnaround",
  "5_material_swap",
]);

function loadTaxonomy() {
  const here = dirname(fileURLToPath(import.meta.url));
  const jsonPath = resolve(here, "..", "references", "character-visual-taxonomy.json");
  return JSON.parse(readFileSync(jsonPath, "utf8"));
}

function parseArgs(argv) {
  const opts = { list: false, validate: false, json: false, id: "", step: "" };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--list") opts.list = true;
    else if (a === "--validate") opts.validate = true;
    else if (a === "--json") opts.json = true;
    else if (a === "--id" && argv[i + 1]) opts.id = argv[++i];
    else if (a === "--step" && argv[i + 1]) opts.step = argv[++i];
  }
  return opts;
}

function computeViewBudget(char, data) {
  const tier = data.asymmetryTiers[char.asymmetryTier];
  const age = data.ageWeathering[char.ageWeathering];
  const headViews = [...tier.baseHeadAngles];
  if (age.extraHeadViews > 0 && !headViews.includes("180_back_nape_strap")) {
    headViews.push("180_back_nape_strap");
  }
  return {
    allowMirror: tier.allowMirror,
    bodyViews: tier.bodyAngles.length,
    bodyAngles: tier.bodyAngles,
    headViews: headViews.length,
    headAngles: headViews,
    calloutSheets: tier.calloutSheets,
  };
}

function validateTaxonomy(data) {
  const errors = [];
  if (!data?.meta?.backdropHex) errors.push("Missing meta.backdropHex");
  const seenIds = new Set();

  for (const c of data.characters ?? []) {
    if (!c.id) errors.push("Character entry missing id");
    if (seenIds.has(c.id)) errors.push(`Duplicate character id: ${c.id}`);
    seenIds.add(c.id);

    if (!data.bodyFrames[c.bodyFrame]) errors.push(`${c.id}: invalid bodyFrame "${c.bodyFrame}"`);
    if (!data.ageWeathering[c.ageWeathering]) errors.push(`${c.id}: invalid ageWeathering "${c.ageWeathering}"`);
    if (!data.asymmetryTiers[c.asymmetryTier]) errors.push(`${c.id}: invalid asymmetryTier "${c.asymmetryTier}"`);
    if (!data.materialPalettes[c.materialPalette]) errors.push(`${c.id}: invalid materialPalette "${c.materialPalette}"`);
    for (const v of c.vibes ?? []) {
      if (!data.vibes[v]) errors.push(`${c.id}: invalid vibe "${v}"`);
    }
    if (!Array.isArray(c.layerCPartAnchors) || c.layerCPartAnchors.length === 0) {
      errors.push(`${c.id}: layerCPartAnchors must be a non-empty array`);
    }
    if (!c.socketWeapon?.name || !c.socketWeapon?.gripSocket) {
      errors.push(`${c.id}: missing socketWeapon.name or socketWeapon.gripSocket`);
    }
    const tier = data.asymmetryTiers[c.asymmetryTier];
    if ((c.asymmetryTier === "tier_2_asymmetric" || c.asymmetryTier === "tier_3_multi_layer") && tier?.allowMirror) {
      errors.push(`${c.id}: asymmetric/multi-layer character must disallow mirror`);
    }
  }

  return { ok: errors.length === 0, checkedCharacters: (data.characters ?? []).length, errors };
}

function compileStepBrief(char, step, data) {
  const frame = data.bodyFrames[char.bodyFrame];
  const age = data.ageWeathering[char.ageWeathering];
  const palette = data.materialPalettes[char.materialPalette];
  const budget = computeViewBudget(char, data);
  const vibePositive = char.vibes.flatMap((v) => data.vibes[v].positiveMotifs);
  const vibeBanned = char.vibes.flatMap((v) => data.vibes[v].bannedMotifs);

  const baseGuards = [
    ...data.meta.globalBannedMotifs,
    ...vibeBanned,
    `Surgical Edit Lock: alter ONLY requested attributes; keep backdrop solid ${data.meta.backdropHex}.`,
  ];

  if (step === "1_face") {
    return {
      id: char.id,
      step,
      aspectRatio: "3:4",
      conditioningRule: "TEXT_ONLY_NEUTRAL_0DEG (never borrow unvetted portrait shapes).",
      positiveBrief: [
        `${data.meta.artStyle}`,
        `Straight-on 0-degree head-and-shoulders bust of ${char.displayName}.`,
        `Age ${age.ageRange} (${char.ageWeathering}): ${age.facialDirectives}`,
        `Hair & Eyes: ${char.hairAndEyeLock}`,
        `Upper-collar preview matching ${palette.base60} and ${palette.heraldry30}.`,
        `Backdrop: uniform flat ${data.meta.backdropHex}. Zero VFX on eyes/eyepatch.`,
      ],
      hardNegativeGuards: baseGuards,
      pauseChecklist: [
        "Age & jaw geometry match target age (zero moe V-chin)",
        "Exact left/right scar, eyepatch, and hair side locked",
        "Zero eye glow, lightning, or eyepatch smoke; flat #E8ECEF backdrop",
      ],
    };
  }

  if (step === "2_fullbody") {
    return {
      id: char.id,
      step,
      aspectRatio: frame.aspectRatio,
      conditioningRule:
        "FACE_ANCHOR_ONLY (Anti-Trace Rule: pass ONLY locked Step 1 Face Anchor + optional cropped Part Anchors — NEVER pass an old narrow full-body silhouette; lock immediately once balanced & tall).",
      positiveBrief: [
        `${data.meta.artStyle}`,
        `Full-body 0-degree concept of ${char.displayName} matching ${frame.label}: height ${frame.heightMeters}, ratio ${frame.headToBodyRatio}, shoulders ${frame.shoulderWidthHeads}, legs ${frame.legSharePct}.`,
        `60-30-10 Palette — 60% ${palette.base60} | 30% ${palette.heraldry30} | 10% ${palette.aether10}.`,
        `Vibe motifs: ${vibePositive.join("; ")}.`,
        `Mandatory Layer-C Part Anchors: ${char.layerCPartAnchors.join("; ")}.`,
        `Sample weapon pose (uncrossed, clear of legs): ${char.socketWeapon.name} (${char.socketWeapon.distinctMarks}).`,
      ],
      hardNegativeGuards: baseGuards,
      pauseChecklist: [
        `Height/head ratio reads clearly (${frame.headToBodyRatio}, ${frame.shoulderWidthHeads} shoulders)`,
        "Every Layer-C anchor & crest pin sits accurately at realistic lapel/shoulder scale",
        "Full head-to-boots + weapon inside frame on flat #E8ECEF with zero VFX",
      ],
    };
  }

  if (step === "3a_weapon") {
    return {
      id: char.id,
      step,
      aspectRatio: "16:9",
      conditioningRule: "DETACHED_ORTHO_FROM_LOCKED_HERO (preserve exact weapon silhouette & battle marks; isolate from character hands).",
      positiveBrief: [
        `${data.meta.artStyle} orthographic weapon callout sheet on flat ${data.meta.backdropHex}.`,
        `Subject: ${char.socketWeapon.name} (${char.socketWeapon.class}) — ${char.socketWeapon.distinctMarks}.`,
        `Layout (left to right, zero text/labels): Front Broadside | Aligned Narrow Edge Side Profile | Zoomed Hilt Macro with red #FF0000 crosshair at Grip Pivot (0,0,0) for ${char.socketWeapon.gripSocket} | Associated Scabbard/Fittings Front & Side.`,
      ],
      hardNegativeGuards: [...baseGuards, "no_hands_holding_weapon", "no_blade_smoke"],
      pauseChecklist: [
        "All battle notches/fittings crisp enough for high-detail 3D sculpting",
        "Front and side blade profiles match 1:1 with clear Grip Pivot crosshair",
        "Zero baked text, numbers, borders, or hands on weapon",
      ],
    };
  }

  if (step === "3b_props") {
    return {
      id: char.id,
      step,
      aspectRatio: "16:9",
      conditioningRule: "PASS_LOCKED_HERO + CROPPED_PART_ANCHORS (prevent AI from altering approved small crests/brooches).",
      positiveBrief: [
        `${data.meta.artStyle} 2x3 clean macro armor & prop callout grid (no boxes/borders) on flat ${data.meta.backdropHex}.`,
        `Isolate Front + Side thickness macro views of: ${char.layerCPartAnchors.join(" | ")}.`,
      ],
      hardNegativeGuards: [...baseGuards, "no_callout_arrows_or_text", "do_not_redesign_locked_pins"],
      pauseChecklist: [
        "Crest pins, star brooches, pauldron engravings, buckles, and boot straps match Hero Anchor 1:1",
        "Clean spacing between all 6 macro items on flat #E8ECEF for easy cutout",
        "Zero gibberish text or UI grid frames",
      ],
    };
  }

  if (step === "4_turnaround") {
    return {
      id: char.id,
      step,
      aspectRatio: frame.aspectRatio,
      conditioningRule: `GATED_POST_HERO_CONFIRM (allowMirror=${budget.allowMirror}; produce ${budget.bodyViews} EMPTY-HANDED Base Body views + ${budget.headViews} Head views conditioned on Hero + Part Anchors).`,
      positiveBrief: [
        `Turnaround Set — Body angles: ${budget.bodyAngles.join(", ")}.`,
        `Head angles: ${budget.headAngles.join(", ")}.`,
        `Hands EMPTY at side / natural guard for modular ${char.socketWeapon.gripSocket} runtime weapon swapping; match ${frame.heightMeters} (${frame.headToBodyRatio}) across every view.`,
      ],
      hardNegativeGuards: [...baseGuards, "never_bake_weapon_into_hand_on_final_body", ...(budget.allowMirror ? [] : ["strictly_forbid_left_right_mirroring"])],
      pauseChecklist: [
        `Exactly ${budget.bodyViews} body views + ${budget.headViews} head views match asymmetry tier (${char.asymmetryTier})`,
        "Consistent cape length, pauldron side, eyepatch side, and height across all yaw angles",
        "Empty hands ready for modular Hand_R_Socket weapon attachment",
      ],
    };
  }

  return {
    id: char.id,
    step: "5_material_swap",
    aspectRatio: "1:1",
    conditioningRule: "MODULAR_BASE_BODY_ATLAS (reuse single empty-handed FrameCon base mesh with swappable 60-30-10 Material Atlas slots).",
    positiveBrief: [
      `Modular Material Atlas Spec for ${frame.frameConBand} (${char.bodyFrame}):`,
      `Slot 60% Primary Coat/Plate: ${palette.base60}`,
      `Slot 30% Heraldry/Cloak/Steel: ${palette.heraldry30}`,
      `Slot 10% Aether Trim/Accents: ${palette.aether10}`,
      `Keep Layer-C sockets detached (${char.layerCPartAnchors.slice(0, 3).join(", ")}) and weapon bound dynamically to ${char.socketWeapon.gripSocket}.`,
    ],
    hardNegativeGuards: [...baseGuards, "no_single_use_monolithic_mesh_with_baked_weapon"],
    pauseChecklist: [
      "Palette fits 1 Shared Material Atlas cleanly without extra URP draw-call slots",
      "FrameCon base body stays faction-reusable when swapping materials & Layer-C props",
    ],
  };
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const data = loadTaxonomy();

  if (opts.validate) {
    const report = validateTaxonomy(data);
    console.log(JSON.stringify(report, null, 2));
    process.exit(report.ok ? 0 : 1);
  }

  if (opts.list) {
    const rows = data.characters.map((c) => {
      const b = computeViewBudget(c, data);
      return {
        id: c.id,
        frame: c.bodyFrame,
        age: c.ageWeathering,
        tier: c.asymmetryTier,
        mirror: b.allowMirror,
        bodyViews: b.bodyViews,
        headViews: b.headViews,
        callouts: b.calloutSheets,
      };
    });
    console.table(rows);
    process.exit(0);
  }

  if (!opts.id || !opts.step) {
    console.error("Usage: build-concept-brief.mjs --validate | --list | --id <char_id> --step <1_face|2_fullbody|3a_weapon|3b_props|4_turnaround|5_material_swap> [--json]");
    process.exit(1);
  }

  if (!VALID_STEPS.has(opts.step)) {
    console.error(`Invalid step "${opts.step}". Valid steps: ${[...VALID_STEPS].join(", ")}`);
    process.exit(1);
  }

  const char = data.characters.find((c) => c.id === opts.id);
  if (!char) {
    console.error(`Unknown character id "${opts.id}". Use --list to view valid ids.`);
    process.exit(1);
  }

  const compiled = compileStepBrief(char, opts.step, data);
  if (opts.json) {
    console.log(JSON.stringify(compiled, null, 2));
  } else {
    console.log(`=== ${compiled.id} :: ${compiled.step} (${compiled.aspectRatio}) ===`);
    console.log(`Conditioning Rule: ${compiled.conditioningRule}\n`);
    console.log("Positive Brief:");
    compiled.positiveBrief.forEach((line, idx) => console.log(`  ${idx + 1}. ${line}`));
    console.log("\nHard Negative Guards:");
    compiled.hardNegativeGuards.forEach((g) => console.log(`  - ${g}`));
    console.log("\n[PAUSE CHECK] Gate Criteria:");
    compiled.pauseChecklist.forEach((p) => console.log(`  [ ] ${p}`));
  }
}

main();
