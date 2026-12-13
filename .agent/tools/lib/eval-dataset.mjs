// Verified 18-case Ground-Truth dataset across Darking Saga, virtual-agent-office, .agent/, and Negative Tests.
import path from 'node:path';

export function getEvalDataset(workspaceRoot) {
  const darkingSaga = path.join(workspaceRoot, 'Projects', 'Osterra Chronicles', 'Darking Saga');
  const office = path.join(workspaceRoot, 'Projects', 'virtual-agent-office');
  const agentRoot = path.join(workspaceRoot, '.agent');

  return [
    {
      id: 'ds-contract-psv01',
      project: darkingSaga,
      intent: 'contract',
      query: 'PSV-01',
      expectedPaths: ['departments/registry.yaml', 'departments/06_architecture_tech/wiki-db-portal-contract-v31.md'],
      isContract: true
    },
    {
      id: 'ds-search-combat-v30',
      project: darkingSaga,
      intent: 'search',
      query: 'BossDirectMitigationPct av_ca100_combat_core',
      expectedPaths: ['departments/02_game_design/combat-class-difficulty-v30.md']
    },
    {
      id: 'ds-search-vn-unaccented-d',
      project: darkingSaga,
      intent: 'search',
      query: 'Dac Ta Chien Dau do kho',
      expectedPaths: ['departments/02_game_design/combat-class-difficulty-v30.md']
    },
    {
      id: 'ds-search-level-tower',
      project: darkingSaga,
      intent: 'search',
      query: 'tactical_79_maps_catalog BIOME_04',
      expectedPaths: ['departments/04_level_world/grid-tower-dungeon-v30.md']
    },
    {
      id: 'ds-search-art-v30',
      project: darkingSaga,
      intent: 'search',
      query: 'Stylized Anime Cel-Shaded Gothic 60-30-10',
      expectedPaths: ['departments/05_art_vfx_audio/gothic-art-ui-audio-v30.md']
    },
    {
      id: 'ds-blob-guard-wikidb',
      project: darkingSaga,
      intent: 'search',
      query: 'data_blob_summary wiki-db.json',
      expectedPaths: ['data/wiki-db.json']
    },
    {
      id: 'ds-cold-archive-excluded',
      project: darkingSaga,
      intent: 'search',
      query: 'ArchiveOnlySentinel_DoNotIndex',
      expectedPaths: [],
      isNegative: true
    },
    {
      id: 'ds-contract-hold-gate',
      project: darkingSaga,
      intent: 'contract',
      query: 'paper_gdd_hold_gate',
      expectedPaths: ['departments/06_architecture_tech/paper-gdd-hold-contract.md'],
      isContract: true
    },
    {
      id: 'ds-overview-darking-saga',
      project: darkingSaga,
      intent: 'overview',
      query: 'Osterra Chronicles Darking Saga',
      expectedPaths: ['PROJECT.md', 'departments/MOC.md']
    },
    {
      id: 'ds-packet-economy',
      project: darkingSaga,
      intent: 'packet',
      query: 'progression-economy-bestiary',
      expectedPaths: ['departments/03_balance_economy/']
    },
    {
      id: 'vao-contract-officestore',
      project: office,
      intent: 'contract',
      query: 'OfficeStore',
      expectedPaths: ['src/server/officeStore.ts'],
      isContract: true
    },
    {
      id: 'vao-search-socket',
      project: office,
      intent: 'search',
      query: 'useOfficeSocket',
      expectedPaths: ['src/client/hooks/useOfficeSocket.ts']
    },
    {
      id: 'vao-search-pathfinding',
      project: office,
      intent: 'search',
      query: 'pathfinding',
      expectedPaths: ['src/shared/pathfinding.ts']
    },
    {
      id: 'vao-overview-office',
      project: office,
      intent: 'overview',
      query: 'virtual-agent-office',
      expectedPaths: ['PROJECT.md', 'departments/MOC.md']
    },
    {
      id: 'agent-search-log-digest',
      project: agentRoot,
      intent: 'search',
      query: 'analyzeLog',
      expectedPaths: ['tools/log-digest.mjs']
    },
    {
      id: 'neg-quantum-hyperdrive',
      project: office,
      intent: 'search',
      query: 'QuantumHyperdriveEngine_XYZ99',
      expectedPaths: [],
      isNegative: true
    },
    {
      id: 'neg-zeta-warp-reactor',
      project: darkingSaga,
      intent: 'search',
      query: 'ZetaWarpReactor99_NonExistent',
      expectedPaths: [],
      isNegative: true
    },
    {
      id: 'neg-blockchain-nft-lootbox',
      project: office,
      intent: 'contract',
      query: 'BlockchainNftLootboxMinting',
      expectedPaths: [],
      isNegative: true
    }
  ];
}
