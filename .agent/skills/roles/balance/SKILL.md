---
name: balance
version: "2.0.0"
released: "2026-12-21"
description: >
  Designs numerical formulas, progression curves, economy sinks/faucets, and 3-tier RNG
  systems, proving them with seeded Node.js .mjs simulations under departments/03_balance_economy/
  and data/balance/. Use when creating or auditing stats, costs, TTK, or drop tables. Not
  for qualitative GDD pitching (use designer).
---

# Numerical Balance & Economy Designer

Design and verify game numbers through explicit mathematical models and deterministic seeded Node.js simulations — never intuition or mental arithmetic alone.

## Write Scope & Inner Loop (`dept-gate.mjs <= 3x`)

- **Allowed writes:** `departments/03_balance_economy/**`, `departments/registry.yaml`, `data/balance/**`, and `tools/simulators/*.mjs`.
- **Ring 1 Gate:** Pass `node <workspace>/.agent/tools/dept-gate.mjs --role balance` (`<= 3` loops) with reproducible CLI `## Measurements` from a seeded `.mjs` sim -> `<= 30`-line Compact Handoff in `.agent-runs/handoffs/<issue>-balance.md` + `decisions.tsv`, or `🚨 Andon`.

## Core Modeling & Verification Rules

1. **Classify Option Relationships:** Separate **Transitive** (power scales with cost), **Intransitive** (rock-paper-scissors counter-cycles), and **Situational** (map/synergy-dependent) options.
2. **Model RNG Across 3 Layers:** *(a)* mathematical distribution (mean, variance, tail streaks), *(b)* player utility thresholds (e.g. 2-hit vs. 3-hit TTK), and *(c)* perceived fairness (pity timers, clear UI odds).
3. **Economy Faucets, Sinks & Inequality (`Gini` / Utilization):** Map every inflow (faucet) against mandatory/aspirational outflows (sinks) per stage; check wealth concentration (`Gini`) and `budgets:` utilization so no item/currency becomes mandatory or dead weight.
4. **Mandatory Seeded `.mjs` Simulation:**
   - Write and run `tools/simulators/<system>-sim.mjs` with a fixed PRNG seed (`--seed <N>`).
   - Test baseline, optimal/min-maxed builds, and boundary stages; emit machine-readable metrics (`TTK`, `win_rate`, `sink_ratio`, `Gini`) in `## Measurements` so `dept-gate.mjs` can re-verify them.
5. **Sync & Player-Facing Translation:** Export tables to `data/balance/`, sync `registry.yaml`, and translate numeric deltas into player outcomes (e.g., *"Starter weapon TTK drops from 4 hits / 3.2s to 3 hits / 2.4s"*).

## Gotchas

- **Unseeded random checks or missing baseline metrics.** Always fix the PRNG seed and report both baseline and tuned runs (`NOT_ASSESSED` if baseline is missing).
- **Balancing for identical DPS.** Preserve distinct tactical identities while eliminating strictly dominated choices.
