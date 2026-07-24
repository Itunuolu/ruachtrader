import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const [, , directory, command, ...args] = process.argv;

if (!directory || !command) {
  throw new Error('Usage: node scripts/run-in.mjs <directory> <command> [...args]');
}

const repositoryRoot = resolve(fileURLToPath(new URL('..', import.meta.url)));
const windowsBatchCommands = new Set(['dart', 'flutter']);

if (process.platform === 'win32' && !windowsBatchCommands.has(command)) {
  throw new Error(`Unsupported Windows batch command: ${command}`);
}

const executable =
  process.platform === 'win32'
    ? (process.env.ComSpec ?? 'C:\\Windows\\System32\\cmd.exe')
    : command;
const commandArguments =
  process.platform === 'win32' ? ['/d', '/s', '/c', `${command}.bat`, ...args] : args;
const child = spawn(executable, commandArguments, {
  cwd: resolve(repositoryRoot, directory),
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
  process.stderr.write(`Failed to start ${command}: ${error.message}\n`);
  process.exitCode = 1;
});
