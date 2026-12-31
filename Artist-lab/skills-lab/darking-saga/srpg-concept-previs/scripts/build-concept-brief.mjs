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
    for (const key of ["name", "class", "gripSocket", "distinctMarks"]) {
      if (typeof c.socketWeapon?.[key] !== "string" || !c.socketWeapon[key].trim()) {
        errors.push(`${c.id}: missing socketWeapon.${key}`);
      }
    }
    const tier = data.asymmetryTiers[c.asymmetryTier];
    if ((c.asymmetryTier === "tier_2_asymmetric" || c.asymmetryTier === "tier_3_multi_layer") && tier?.allowMirror) {
      errors.push(`${c.id}: asymmetric/multi-layer character must disallow mirror`);
    }
  }

  return { ok: errors.length === 0, checkedCharacters: (data.characters ?? []).length, errors };
}

function weaponConstruction(weapon) {
  const family = weapon.class.split("(")[0].toLowerCase();
  if (/crossbow/.test(family)) {
    return "Build stock, rail, limbs, string, trigger and latch independently. Show limb taper, rail clearance, string travel at rest and full draw, and stock-to-shoulder fit.";
  }
  if (/gun|rifle|pistol|cannon/.test(family)) {
    return "Build receiver, barrel, grip, trigger and guard separately. Show bore, barrel wall, muzzle profile, grip rake and trigger clearance. Give any energy core its own seat and local volume.";
  }
  if (/staff/.test(family)) {
    return "Build shaft, grip bands, spire housing and orb separately. Fit the orb seat, measure shaft diameters and mark both hand contacts.";
  }
  if (/lance|spear|pike/.test(family)) {
    return "Build spearhead, collar, shaft and grip separately. Show socket bore, shaft diameter at the collar, lug clearance and tip convergence.";
  }
  if (/hammer|mace/.test(family)) {
    return "Build head, flanges, haft and grip separately. Show head depth and haft seating. For a shield, author shell, rim and straps separately with forearm clearance and its own attachment.";
  }
  if (/sword|rapier|dagger/.test(family)) {
    return "Build blade, guard, grip and pommel separately. Show spine, bevels, cutting edge thickness, distal taper, tip convergence and tang fit. Include separate scabbard fittings when specified.";
  }
  return "Identify load-bearing parts, moving parts and mounts by function. Show mating faces, clearances and local section changes.";
}

const independentViews = [
  "Author one complete component per source, including hidden contact surfaces. Use the assembled concept only for scale, identity and style.",
  "Show isolated front, side, back and three-quarter views at matching scale. Specify local root, middle and end sections with width, thickness and shape. Justify constant thickness.",
  "Mark socket, pivot and attachment orientation on a separate guide. Assemble approved sources into an exploded layout and a fitted preview.",
];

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
        "FACE_ANCHOR_ONLY (Anti-Trace Rule: pass ONLY locked Step 1 Face Anchor — NEVER pass an old narrow full-body silhouette; lock immediately once balanced & tall).",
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
      conditioningRule: "INDEPENDENT_PARTS (match approved proportions and marks, author each component separately).",
      positiveBrief: [
        `${data.meta.artStyle} orthographic weapon callout sheet on flat ${data.meta.backdropHex}.`,
        `Subject: ${char.socketWeapon.name} (${char.socketWeapon.class}) — ${char.socketWeapon.distinctMarks}.`,
        weaponConstruction(char.socketWeapon),
        ...independentViews,
        `Add a top view. Mark Grip Pivot (0,0,0) for ${char.socketWeapon.gripSocket} on the guide only.`,
      ],
      hardNegativeGuards: [...baseGuards, "no_hands_holding_weapon", "no_blade_smoke"],
      pauseChecklist: [
        "All battle notches/fittings crisp enough for high-detail 3D sculpting",
        "Reassembled contacts fit at the specified socket. Verify measured local profiles against all views.",
        "Zero baked text, numbers, borders, or hands on weapon",
      ],
    };
  }

  if (step === "3b_props") {
    return {
      id: char.id,
      step,
      aspectRatio: "16:9",
      conditioningRule: "INDEPENDENT_PARTS (preserve approved emblems and asymmetry from the reference brief).",
      positiveBrief: [
        `${data.meta.artStyle} independent armor and prop callout sheets (no boxes/borders) on flat ${data.meta.backdropHex}.`,
        ...independentViews,
        "Show curved shell wall gauge, inner clearance, strap paths, hinge travel and soft transitions wherever applicable.",
        `Create separate sources for the functional pieces in: ${char.layerCPartAnchors.join(" | ")}.`,
      ],
      hardNegativeGuards: [...baseGuards, "no_callout_arrows_or_text", "do_not_redesign_locked_pins"],
      pauseChecklist: [
        "Each listed attachment matches its approved design, scale and side",
        "Every component can be removed and restored with complete hidden surfaces and a matching socket",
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
        `Empty hands ready for ${char.socketWeapon.gripSocket} attachment`,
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
      "Plan one shared material atlas and verify draw calls later in a Unity frame capture",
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
