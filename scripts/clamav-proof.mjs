/**
 * Runs the malware-scanner suite with the live-ClamAV proof enabled.
 *
 * The daemon-backed scan path is required in production (`CLAMAV_DISABLE` is
 * refused there) but every routine test run uses the mock, so the real path has
 * to be provable on demand. This wrapper exists because the gate is an
 * environment variable and npm scripts run under cmd.exe on Windows, where
 * inline `VAR=1 command` does not work.
 *
 * Usage from the repository root:
 *   npm run test:clamav
 *
 * Requires the `clamav` compose service to be up and healthy (`npm run
 * infra:up`; the first boot downloads signatures and takes a few minutes).
 * Override the target with CLAMAV_HOST / CLAMAV_PORT.
 */
import { spawn } from 'node:child_process';
import { connect } from 'node:net';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repositoryRoot = resolve(fileURLToPath(new URL('..', import.meta.url)));
const host = process.env.CLAMAV_HOST ?? '127.0.0.1';
const port = Number.parseInt(process.env.CLAMAV_PORT ?? '3310', 10);

/**
 * Fail fast with an actionable message rather than letting the suite report an
 * opaque socket error several minutes into a build.
 */
async function assertDaemonReachable() {
  await new Promise((resolveProbe, rejectProbe) => {
    const socket = connect({ host, port }, () => socket.write('zPING\0'));
    socket.setTimeout(10_000);
    socket.on('data', (data) => {
      socket.destroy();
      if (data.toString('ascii').includes('PONG')) {
        resolveProbe();
        return;
      }
      rejectProbe(new Error(`unexpected reply from clamd: ${JSON.stringify(data.toString())}`));
    });
    socket.on('timeout', () => {
      socket.destroy();
      rejectProbe(new Error('clamd did not answer PING within 10s'));
    });
    socket.on('error', (error) => rejectProbe(error));
  });
}

try {
  await assertDaemonReachable();
} catch (error) {
  process.stderr.write(
    `ClamAV is not reachable at ${host}:${port} (${error.message}).\n` +
      'Start it with "npm run infra:up" and wait for the clamav service to report healthy.\n',
  );
  process.exitCode = 1;
  process.exit();
}

process.stdout.write(`ClamAV responded at ${host}:${port}; running the live scan proof.\n`);

const npmCliPath = process.env.npm_execpath;
if (process.platform === 'win32' && !npmCliPath) {
  throw new Error('npm_execpath is required to launch npm safely on Windows');
}

const args = ['test', '--workspace', '@ruach/malware-scanner'];
const child = spawn(
  process.platform === 'win32' ? process.execPath : 'npm',
  process.platform === 'win32' ? [npmCliPath, ...args] : args,
  {
    cwd: repositoryRoot,
    env: {
      ...process.env,
      RUACH_CLAMAV_INTEGRATION: '1',
      CLAMAV_HOST: host,
      CLAMAV_PORT: String(port),
    },
    stdio: 'inherit',
  },
);

child.on('exit', (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exitCode = code ?? 1;
});

child.on('error', (error) => {
  process.stderr.write(`Failed to start npm: ${error.message}\n`);
  process.exitCode = 1;
});
