import { afterEach, describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
// @ts-expect-error The repository omits global Node typings; use the executable boundary.
import { spawn } from 'node:child_process';

declare const process: { platform: string; env: Record<string, string | undefined> };
const BASH = process.platform === 'win32' ? 'C:/Program Files/Git/bin/bash.exe' : 'bash';
const SCRIPT = readFileSync('scripts/local_e2e.sh', 'utf8').replace(/\r\n/g, '\n');
const roots: string[] = [];
const portable = (path: string) => path.replace(/\\/g, '/');

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

type CommandResult = { status: number | null; stdout: string; stderr: string };

// Yield while native Git/Bash works so Vitest can deliver worker updates.
function execute(command: string, args: string[], cwd: string, env = process.env): Promise<CommandResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, env, timeout: 10000 });
    let stdout = ''; let stderr = '';
    child.stdout.on('data', (chunk: unknown) => { stdout += String(chunk); });
    child.stderr.on('data', (chunk: unknown) => { stderr += String(chunk); });
    child.on('error', reject);
    child.on('close', (status: number | null) => resolve({ status, stdout, stderr }));
  });
}

async function git(cwd: string, ...args: string[]): Promise<string> {
  const result = await execute('git', ['-c', 'user.name=Synthetic Fixture', '-c', 'user.email=fixture@example.invalid',
    '-c', 'commit.gpgsign=false', ...args], cwd);
  if (result.status !== 0) throw new Error('Synthetic Git fixture setup failed');
  return result.stdout.trim();
}

async function commit(cwd: string) {
  await git(cwd, 'add', '.');
  await git(cwd, 'commit', '-qm', 'Synthetic source');
}

async function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'gw-e2e-preflight-'));
  roots.push(root);
  const website = join(root, 'website'); const backend = join(root, 'backend'); const bin = join(root, 'bin');
  for (const dir of [website, backend, bin]) mkdirSync(dir);
  for (const dir of [website, backend]) { mkdirSync(join(dir, 'scripts')); await git(dir, 'init', '-q'); }
  writeFileSync(join(backend, 'scripts/export_web_artifact.py'), '# synthetic builder, never executed\n');
  await commit(backend);
  const pin = await git(backend, 'rev-parse', 'HEAD');
  writeFileSync(join(website, 'BACKEND_REF'), `${pin}\n`);
  writeFileSync(join(website, 'scripts/local_e2e.sh'), SCRIPT);
  await commit(website);
  const websiteSha = await git(website, 'rev-parse', 'HEAD');
  const sentinel = join(root, 'SIDE_EFFECT');
  for (const name of ['mktemp', 'node', 'python3', 'pip', 'curl']) {
    writeFileSync(join(bin, name), '#!/bin/bash\nprintf invoked > "$SENTINEL"\nexit 98\n');
  }
  async function run(args: string[] = [], selected = backend) {
    const result = await execute(BASH, ['-c', 'chmod +x "$TRAP_BIN"/*; export PATH="$TRAP_BIN:$PATH"; exec bash "$TEST_SCRIPT" "$@"', '_', ...args], website, {
      ...process.env, GW_BACKEND_CHECKOUT: portable(selected), GW_REGISTRY_DB: portable(join(root, 'MISSING_DB')),
        TRAP_BIN: portable(bin), TEST_SCRIPT: portable(join(website, 'scripts/local_e2e.sh')), SENTINEL: portable(sentinel) });
    const output = `${result.stdout ?? ''}${result.stderr ?? ''}`;
    expect(existsSync(sentinel)).toBe(false);
    expect(output).not.toContain(portable(root));
    expect(output).not.toContain(root);
    expect(output).not.toContain('untracked-do-not-print');
    return { status: result.status, output };
  }
  return { root, website, backend, pin, websiteSha, run };
}

describe('local E2E executable source-pair preflight', () => {
  it('reports the exact clean pair without dependencies, DB or services', async () => {
    const f = await fixture(); const result = await f.run(['--preflight-only']);
    expect(result.status).toBe(0);
    expect(result.output.trim()).toBe(`[e2e] PREFLIGHT_PASS website_sha=${f.websiteSha} backend_sha=${f.pin}; integration=NOT_RUN`);
    expect(await f.run(['--preflight-only'])).toEqual(result);
  });

  it('rejects backend commit drift before any normal-run side effects', async () => {
    const f = await fixture(); writeFileSync(join(f.backend, 'later.txt'), 'another commit'); await commit(f.backend);
    const actual = await git(f.backend, 'rev-parse', 'HEAD'); const result = await f.run();
    expect(result.status).toBe(1);
    expect(result.output).toContain(`backend commit mismatch: expected=${f.pin} actual=${actual}`);
    expect(result.output).not.toContain('PREFLIGHT_PASS');
  });

  const dirtyCases = (['website', 'backend'] as const).flatMap((role) =>
    (['tracked', 'staged', 'untracked'] as const).map((state) => ({ role, state })));
  it.each(dirtyCases)('rejects $state dirt in $role', async ({ role, state }) => {
    const f = await fixture(); const dir = f[role];
    if (state === 'untracked') {
      writeFileSync(join(dir, 'untracked-do-not-print.txt'), 'not released');
    } else {
      const file = role === 'website' ? 'BACKEND_REF' : 'scripts/export_web_artifact.py';
      writeFileSync(join(dir, file), role === 'website' ? `${f.pin}\n\n` : '# changed\n');
      if (state === 'staged') await git(dir, 'add', '.');
    }
    const result = await f.run();
    expect(result.status).toBe(1);
    expect(result.output).toContain(`${role} release source is dirty`);
    expect(result.output).not.toContain('PREFLIGHT_PASS');
  });

  it.each(['short', 'local:/not-a-pin', 'g'.repeat(40)])('rejects malformed immutable pin %s', async (pin) => {
    const f = await fixture(); writeFileSync(join(f.website, 'BACKEND_REF'), `${pin}\n`); await commit(f.website);
    const result = await f.run(); expect(result.status).toBe(1); expect(result.output).toContain('BACKEND_REF must be a full immutable commit SHA');
    expect(result.output).not.toContain(pin);
  });

  it('rejects a missing checkout with the existing sanitized skip classifier', async () => {
    const f = await fixture(); const result = await f.run([], join(f.root, 'missing'));
    expect(result.status).toBe(1); expect(result.output).toContain('no backend checkout with scripts/export_web_artifact.py');
  });

  it('rejects a backend subdirectory instead of attributing its parent repository', async () => {
    const f = await fixture(); const nested = join(f.backend, 'nested'); mkdirSync(join(nested, 'scripts'), { recursive: true });
    writeFileSync(join(nested, 'scripts/export_web_artifact.py'), '# nested\n'); await commit(f.backend);
    const result = await f.run(['--preflight-only'], nested);
    expect(result.status).toBe(1); expect(result.output).toContain('backend source must be its repository root');
  });

  it('rejects a non-Git backend even when it contains a builder file', async () => {
    const f = await fixture(); const selected = join(f.root, 'not-a-repository');
    mkdirSync(join(selected, 'scripts'), { recursive: true });
    writeFileSync(join(selected, 'scripts/export_web_artifact.py'), '# not a repository\n');
    const result = await f.run(['--preflight-only'], selected);
    expect(result.status).toBe(1); expect(result.output).toContain('backend source is not a Git checkout');
  });

  it('rejects an invalid mode before any work', async () => {
    const f = await fixture(); const result = await f.run(['--unknown']);
    expect(result.status).toBe(1); expect(result.output).toContain('unsupported arguments');
  });

  it('distinguishes a validated source pair from a missing DB and full integration', async () => {
    const f = await fixture(); const result = await f.run();
    expect(result.status).toBe(1); expect(result.output).toContain(`website_sha=${f.websiteSha} backend_sha=${f.pin}; integration=NOT_RUN`);
    expect(result.output).toContain('registry DB not found at configured location');
    expect(result.output).not.toContain('local e2e PASSED');
  });
});
