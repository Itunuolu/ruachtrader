import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const [, , command, ...args] = process.argv;

if (!command) {
  throw new Error('Usage: node scripts/run-python.mjs <command> [...args]');
}

const repositoryRoot = resolve(fileURLToPath(new URL('..', import.meta.url)));

const venvPython =
  process.platform === 'win32'
    ? resolve(repositoryRoot, '.venv', 'Scripts', 'python.exe')
    : resolve(repositoryRoot, '.venv', 'bin', 'python');

const pythonExecutable = existsSync(venvPython) ? venvPython : 'python';

const child = spawn(pythonExecutable, ['-m', command, ...args], {
  cwd: repositoryRoot,
  env: process.env,
  stdio: 'inherit',
});

child.on('exit', (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exitCode = code ?? 1;
});

child.on('error', (error) => {
  process.stderr.write(`Failed to start python -m ${command}: ${error.message}\n`);
  process.exitCode = 1;
});
