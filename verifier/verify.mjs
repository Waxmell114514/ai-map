#!/usr/bin/env node
/**
 * AI-Map Automated Spec Verifier
 *
 * Usage:
 *   node verifier/verify.mjs --phase=1
 *   node verifier/verify.mjs --phase=2 [--live]
 *   node verifier/verify.mjs --phase=3
 *   node verifier/verify.mjs --phase=4 [--e2e]
 *   node verifier/verify.mjs --all [--live] [--e2e]
 */
import { runPhase1 } from './checks/phase1-shell.mjs';
import { runPhase2 } from './checks/phase2-geo.mjs';
import { runPhase3 } from './checks/phase3-ai.mjs';
import { runPhase4 } from './checks/phase4-release.mjs';

function parseArgs(argv) {
  let phase = 'all';
  let live = false;
  let e2e = false;

  for (const arg of argv) {
    if (arg === '--all') phase = 'all';
    else if (arg.startsWith('--phase=')) phase = arg.slice('--phase='.length);
    else if (arg === '--live') live = true;
    else if (arg === '--e2e') e2e = true;
    else if (arg === '--help' || arg === '-h') {
      console.log(`AI-Map Verifier
Usage:
  node verifier/verify.mjs --phase=<1|2|3|4|all> [--live] [--e2e]

Options:
  --phase=1|2|3|4|all   Run a specific milestone gate or all phases (default: all)
  --live                Enable live HTTP calls to public Photon/Valhalla open APIs
  --e2e                 Enable headless Chromium mobile (390x844) E2E test via Playwright
`);
      process.exit(0);
    }
  }
  return { phase, live, e2e };
}

async function main() {
  const { phase, live, e2e } = parseArgs(process.argv.slice(2));
  const summaries = [];

  console.log(`\nAI-Map Spec Verifier | target=${phase} | live=${live} | e2e=${e2e}`);

  if (phase === '1' || phase === 'all') {
    summaries.push(await runPhase1());
  }
  if (phase === '2' || phase === 'all') {
    summaries.push(await runPhase2({ live }));
  }
  if (phase === '3' || phase === 'all') {
    summaries.push(await runPhase3());
  }
  if (phase === '4' || phase === 'all') {
    summaries.push(await runPhase4({ e2e }));
  }

  if (summaries.length === 0) {
    console.error(`Unknown --phase value: "${phase}". Use 1, 2, 3, 4, or all.`);
    process.exit(2);
  }

  let totalPass = 0;
  let totalFail = 0;
  let totalSkip = 0;

  console.log('\n========================================');
  console.log('VERIFICATION SUMMARY');
  console.log('========================================');
  for (const s of summaries) {
    totalPass += s.passed;
    totalFail += s.failed;
    totalSkip += s.skipped;
    const badge = s.failed === 0 ? '\x1b[32mPASS\x1b[0m' : '\x1b[31mFAIL\x1b[0m';
    console.log(`${badge} ${s.phaseName}: ${s.passed} passed, ${s.failed} failed, ${s.skipped} skipped`);
  }
  console.log('----------------------------------------');
  console.log(`TOTAL: ${totalPass} passed, ${totalFail} failed, ${totalSkip} skipped\n`);

  process.exit(totalFail > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error('Verifier crashed unexpectedly:', err);
  process.exit(2);
});
