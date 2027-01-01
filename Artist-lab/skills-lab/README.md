# Experimental Skills Lab (`Artist-lab/skills-lab/`)

Isolated staging and cooking directory for **experimental / project-specific Agent Skills**.

## Why This Directory Lives Outside `.agent/skills/`

1. **Zero Auto-Discovery Pollution:** Antigravity automatically scans `.agent/skills/` and `.agent/skills.json` (`general/` and `roles/`) on every session. Keeping experimental cooked skills here prevents unfinished or project-specific toolbooks from polluting standard studio conversations.
2. **Canonical Skill Protection:** Standard workspace skills under `.agent/skills/general/` and `.agent/skills/roles/` remain untouched while experimental workflows (`VRoid`, `Blender MCP`, custom SRPG validators) are tested and iterated.
3. **Explicit On-Demand Pointer Routing:** Departments do **not** read `Artist-lab/skills-lab/` during routine work. Only when `producer` dispatches a task requiring an experimental skill does the Context Packet include its explicit path under `SKILLS TO READ:`.

## Reusable Lab Skills

- [`anime-character-3d/`](./anime-character-3d/SKILL.md) — Reusable stylized anime 3D head, face, hair, and NPR lab skill (`W5`: selective `toyxyz` `Sections.json` lookup at `22ed72c`, `Face_Lab` byte-identical replay, headless Blender `5.3` QA from `bench_01..05`, `step-gate.mjs` `G0..G4`, and strict R&D license firewall).

## Active Project Sandboxes

- [`darking-saga/`](./darking-saga/README.md) — Pre-production & Pilot-driven skill slots for **Osterra Chronicles: Darking Saga** *(paired with project-local specialist contracts at `Projects/Osterra Chronicles/Darking Saga/.agent/skills/darking-srpg-contracts`)*.
