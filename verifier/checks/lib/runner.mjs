import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn, spawnSync } from 'node:child_process';
import net from 'node:net';

export const ROOT_DIR = path.resolve(import.meta.dirname, '../../..');

export class CheckSuite {
  constructor(phaseName) {
    this.phaseName = phaseName;
    this.results = [];
  }

  pass(id, message) {
    this.results.push({ status: 'PASS', id, message });
    console.log(`  \x1b[32mPASS\x1b[0m [${id}] ${message}`);
  }

  fail(id, message, hint = '') {
    this.results.push({ status: 'FAIL', id, message, hint });
    console.log(`  \x1b[31mFAIL\x1b[0m [${id}] ${message}`);
    if (hint) {
      console.log(`       \x1b[33mHint:\x1b[0m ${hint}`);
    }
  }

  skip(id, message) {
    this.results.push({ status: 'SKIP', id, message });
    console.log(`  \x1b[36mSKIP\x1b[0m [${id}] ${message}`);
  }

  async check(id, description, fn, hint = '') {
    try {
      const res = await fn();
      if (res === 'SKIP') {
        this.skip(id, description);
      } else {
        this.pass(id, description);
      }
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      this.fail(id, `${description} -> ${detail}`, hint);
    }
  }

  summary() {
    const passed = this.results.filter((r) => r.status === 'PASS').length;
    const failed = this.results.filter((r) => r.status === 'FAIL').length;
    const skipped = this.results.filter((r) => r.status === 'SKIP').length;
    return { phaseName: this.phaseName, passed, failed, skipped };
  }
}

export function assert(condition, message) {
  if (!condition) {
    throw new Error(message || 'Assertion failed');
  }
}

export function fileExists(relPath) {
  return fs.existsSync(path.join(ROOT_DIR, relPath));
}

export function readText(relPath) {
  return fs.readFileSync(path.join(ROOT_DIR, relPath), 'utf8');
}

export function readJson(relPath) {
  return JSON.parse(readText(relPath));
}

export function walkFiles(dirRel, extensions = ['.ts', '.tsx', '.js', '.mjs', '.jsx', '.css']) {
  const start = path.join(ROOT_DIR, dirRel);
  if (!fs.existsSync(start)) return [];
  const files = [];
  const stack = [start];
  while (stack.length > 0) {
    const current = stack.pop();
    const entries = fs.readdirSync(current, { withFileTypes: true });
    for (const entry of entries) {
      if (
        entry.name === 'node_modules' ||
        entry.name === '.next' ||
        entry.name === '.git' ||
        entry.name === 'verifier'
      ) {
        continue;
      }
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        stack.push(full);
      } else if (extensions.some((ext) => entry.name.endsWith(ext))) {
        files.push(path.relative(ROOT_DIR, full));
      }
    }
  }
  return files;
}

export function runCommand(cmd, args, opts = {}) {
  return spawnSync(cmd, args, {
    cwd: ROOT_DIR,
    encoding: 'utf8',
    timeout: opts.timeoutMs ?? 120_000,
    env: { ...process.env, ...opts.env },
  });
}

function findTsxBinary() {
  const local = path.join(ROOT_DIR, 'node_modules', '.bin', 'tsx');
  if (fs.existsSync(local)) return { cmd: local, prefixArgs: [] };
  return { cmd: 'npx', prefixArgs: ['--yes', 'tsx'] };
}

/**
 * Executes an inline TypeScript snippet inside ROOT_DIR using tsx so tsconfig path
 * aliases (`@/*`) and ESM/CJS interop work identically to the Next.js codebase.
 */
export function runTsTest(scriptName, tsCode, env = {}) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-map-verify-'));
  const scriptPath = path.join(tmpDir, `${scriptName}.mts`);
  // Place symlink or reference ROOT_DIR explicitly via file URLs
  fs.writeFileSync(scriptPath, tsCode, 'utf8');
  try {
    const { cmd, prefixArgs } = findTsxBinary();
    const tsconfigPath = path.join(ROOT_DIR, 'tsconfig.json');
    const tsxArgs = fs.existsSync(tsconfigPath)
      ? [...prefixArgs, '--tsconfig', tsconfigPath, scriptPath]
      : [...prefixArgs, scriptPath];
    const res = spawnSync(cmd, tsxArgs, {
      cwd: ROOT_DIR,
      encoding: 'utf8',
      timeout: 45_000,
      env: { ...process.env, NODE_ENV: 'test', ...env },
    });
    if (res.status !== 0) {
      const output = [res.stdout, res.stderr].filter(Boolean).join('\n').trim();
      throw new Error(output || `tsx exited with status ${res.status}`);
    }
    return res.stdout.trim();
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

export function findFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

/**
 * Starts the built Next.js production server on an ephemeral port and waits for HTTP readiness.
 */
export async function startNextServer(extraEnv = {}) {
  const port = await findFreePort();
  const nextBin = path.join(ROOT_DIR, 'node_modules', '.bin', 'next');
  const cmd = fs.existsSync(nextBin) ? nextBin : 'npx';
  const args = fs.existsSync(nextBin)
    ? ['start', '-H', '127.0.0.1', '-p', String(port)]
    : ['next', 'start', '-H', '127.0.0.1', '-p', String(port)];

  const child = spawn(cmd, args, {
    cwd: ROOT_DIR,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      PORT: String(port),
      HOSTNAME: '127.0.0.1',
      ...extraEnv,
    },
  });

  let logs = '';
  child.stdout.on('data', (d) => (logs += d.toString()));
  child.stderr.on('data', (d) => (logs += d.toString()));

  const baseUrl = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 30_000;
  let ready = false;

  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Next.js server exited prematurely (${child.exitCode}):\n${logs}`);
    }
    try {
      const resp = await fetch(`${baseUrl}/`, { signal: AbortSignal.timeout(1500) });
      if (resp.status < 500) {
        ready = true;
        break;
      }
    } catch {
      // retry until ready
    }
    await new Promise((r) => setTimeout(r, 350));
  }

  if (!ready) {
    child.kill('SIGKILL');
    throw new Error(`Timed out waiting for Next.js server on ${baseUrl}.\nLogs:\n${logs}`);
  }

  return {
    baseUrl,
    port,
    getLogs: () => logs,
    stop: async () => {
      if (child.exitCode === null) {
        child.kill('SIGTERM');
        await new Promise((r) => setTimeout(r, 600));
        if (child.exitCode === null) child.kill('SIGKILL');
      }
    },
  };
}
