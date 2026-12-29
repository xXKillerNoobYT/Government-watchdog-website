import { afterEach, describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
// @ts-expect-error The repository omits global Node typings; use the executable boundary.
import { spawnSync } from 'node:child_process';

declare const process: { platform: string; env: Record<string, string | undefined> };
const BASH = process.platform === 'win32' ? 'C:/Program Files/Git/bin/bash.exe' : 'bash';
const SCRIPT = readFileSync('scripts/local_e2e.sh', 'utf8').replace(/\r\n/g, '\n');
const roots: string[] = [];
const portable = (path: string) => path.replace(/\\/g, '/');

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function git(cwd: string, ...args: string[]): string {
  const result = spawnSync('git', ['-c', 'user.name=Synthetic Fixture', '-c', 'user.email=fixture@example.invalid',
    '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8' });
  if (result.status !== 0) throw new Error('Synthetic Git fixture setup failed');
  return result.stdout.trim();
}

function commit(cwd: string) {
  git(cwd, 'add', '.');
  git(cwd, 'commit', '-qm', 'Synthetic source');
}

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'gw-e2e-preflight-'));
  roots.push(root);
  const website = join(root, 'website'); const backend = join(root, 'backend'); const bin = join(root, 'bin');
  for (const dir of [website, backend, bin]) mkdirSync(dir);
  for (const dir of [website, backend]) { mkdirSync(join(dir, 'scripts')); git(dir, 'init', '-q'); }
  writeFileSync(join(backend, 'scripts/export_web_artifact.py'), '# synthetic builder, never executed\n');
  commit(backend);
  const pin = git(backend, 'rev-parse', 'HEAD');
  writeFileSync(join(website, 'BACKEND_REF'), `${pin}\n`);
  writeFileSync(join(website, 'scripts/local_e2e.sh'), SCRIPT);
  commit(website);
  const websiteSha = git(website, 'rev-parse', 'HEAD');
  const sentinel = join(root, 'SIDE_EFFECT');
  for (const name of ['mktemp', 'node', 'python3', 'pip', 'curl']) {
    writeFileSync(join(bin, name), '#!/bin/bash\nprintf invoked > "$SENTINEL"\nexit 98\n');
  }
  function run(args: string[] = [], selected = backend) {
    const result = spawnSync(BASH, ['-c', 'chmod +x "$TRAP_BIN"/*; export PATH="$TRAP_BIN:$PATH"; exec bash "$TEST_SCRIPT" "$@"', '_', ...args], {
      cwd: website, encoding: 'utf8', timeout: 10000,
      env: { ...process.env, GW_BACKEND_CHECKOUT: portable(selected), GW_REGISTRY_DB: portable(join(root, 'MISSING_DB')),
        TRAP_BIN: portable(bin), TEST_SCRIPT: portable(join(website, 'scripts/local_e2e.sh')), SENTINEL: portable(sentinel) },
    });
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
  it('reports the exact clean pair without dependencies, DB or services', () => {
    const f = fixture(); const result = f.run(['--preflight-only']);
    expect(result.status).toBe(0);
    expect(result.output.trim()).toBe(`[e2e] PREFLIGHT_PASS website_sha=${f.websiteSha} backend_sha=${f.pin}; integration=NOT_RUN`);
    expect(f.run(['--preflight-only'])).toEqual(result);
  });

  it('rejects backend commit drift before any normal-run side effects', () => {
    const f = fixture(); writeFileSync(join(f.backend, 'later.txt'), 'another commit'); commit(f.backend);
    const actual = git(f.backend, 'rev-parse', 'HEAD'); const result = f.run();
    expect(result.status).toBe(1);
    expect(result.output).toContain(`backend commit mismatch: expected=${f.pin} actual=${actual}`);
    expect(result.output).not.toContain('PREFLIGHT_PASS');
  });

  it.each(['website', 'backend'] as const)('rejects tracked, staged and untracked dirt in %s', (role) => {
    const f = fixture(); const dir = f[role]; const file = role === 'website' ? 'BACKEND_REF' : 'scripts/export_web_artifact.py';
    writeFileSync(join(dir, file), role === 'website' ? `${f.pin}\n\n` : '# changed\n');
    let result = f.run(); expect(result.status).toBe(1); expect(result.output).toContain(`${role} release source is dirty`);
    git(dir, 'add', '.'); result = f.run(); expect(result.status).toBe(1); expect(result.output).toContain(`${role} release source is dirty`);
    commit(dir);
    writeFileSync(join(dir, 'untracked-do-not-print.txt'), 'not released');
    result = f.run(); expect(result.status).toBe(1); expect(result.output).toContain(`${role} release source is dirty`);
  });

  it.each(['short', 'local:/not-a-pin', 'g'.repeat(40)])('rejects malformed immutable pin %s', (pin) => {
    const f = fixture(); writeFileSync(join(f.website, 'BACKEND_REF'), `${pin}\n`); commit(f.website);
    const result = f.run(); expect(result.status).toBe(1); expect(result.output).toContain('BACKEND_REF must be a full immutable commit SHA');
    expect(result.output).not.toContain(pin);
  });

  it('rejects a missing checkout with the existing sanitized skip classifier', () => {
    const f = fixture(); const result = f.run([], join(f.root, 'missing'));
    expect(result.status).toBe(1); expect(result.output).toContain('no backend checkout with scripts/export_web_artifact.py');
  });

  it('rejects a backend subdirectory instead of attributing its parent repository', () => {
    const f = fixture(); const nested = join(f.backend, 'nested'); mkdirSync(join(nested, 'scripts'), { recursive: true });
    writeFileSync(join(nested, 'scripts/export_web_artifact.py'), '# nested\n'); commit(f.backend);
    const result = f.run(['--preflight-only'], nested);
    expect(result.status).toBe(1); expect(result.output).toContain('backend source must be its repository root');
  });

  it('rejects a non-Git backend even when it contains a builder file', () => {
    const f = fixture(); const selected = join(f.root, 'not-a-repository');
    mkdirSync(join(selected, 'scripts'), { recursive: true });
    writeFileSync(join(selected, 'scripts/export_web_artifact.py'), '# not a repository\n');
    const result = f.run(['--preflight-only'], selected);
    expect(result.status).toBe(1); expect(result.output).toContain('backend source is not a Git checkout');
  });

  it('rejects an invalid mode before any work', () => {
    const f = fixture(); const result = f.run(['--unknown']);
    expect(result.status).toBe(1); expect(result.output).toContain('unsupported arguments');
  });

  it('distinguishes a validated source pair from a missing DB and full integration', () => {
    const f = fixture(); const result = f.run();
    expect(result.status).toBe(1); expect(result.output).toContain(`website_sha=${f.websiteSha} backend_sha=${f.pin}; integration=NOT_RUN`);
    expect(result.output).toContain('registry DB not found at configured location');
    expect(result.output).not.toContain('local e2e PASSED');
  });
});
