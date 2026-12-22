import { existsSync, readFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const [, , firstArgument, ...remainingArguments] = process.argv;
const useTestDatabase = firstArgument === '--test-database';
const [command, ...args] = useTestDatabase
  ? remainingArguments
  : [firstArgument, ...remainingArguments];

if (!command) {
  throw new Error('Usage: node scripts/with-env.mjs <command> [...args]');
}

const repositoryRoot = resolve(fileURLToPath(new URL('..', import.meta.url)));
const localEnvPath = resolve(repositoryRoot, '.env');
const exampleEnvPath = resolve(repositoryRoot, '.env.example');
// A personal `.env` wins over the documented one. Naming a file in
// RUACH_ENV_FILE runs that one instead, which is how CI, and anyone who has
// a `.env` of their own, can run exactly the documented configuration.
const requestedEnvFile = process.env['RUACH_ENV_FILE'];
const envPath =
  requestedEnvFile !== undefined && requestedEnvFile !== ''
    ? resolve(repositoryRoot, requestedEnvFile)
    : existsSync(localEnvPath)
      ? localEnvPath
      : exampleEnvPath;
if (!existsSync(envPath)) {
  throw new Error(`Environment file not found: ${envPath}`);
}
const loaded = {};

for (const rawLine of readFileSync(envPath, 'utf8').split(/\r?\n/u)) {
  const line = rawLine.trim();
  if (!line || line.startsWith('#')) {
    continue;
  }
  const separator = line.indexOf('=');
  if (separator <= 0) {
    throw new Error(`Invalid environment line in ${envPath}`);
  }
  const key = line.slice(0, separator).trim();
  const value = line.slice(separator + 1).trim();
  if (!/^[A-Z][A-Z0-9_]*$/u.test(key)) {
    throw new Error(`Invalid environment key in ${envPath}`);
  }
  loaded[key] = value;
}

if (useTestDatabase) {
  if (!loaded.TEST_DATABASE_URL) {
    throw new Error(`TEST_DATABASE_URL is required in ${envPath}`);
  }
  loaded.DATABASE_URL = loaded.TEST_DATABASE_URL;
}

const npmCliPath = process.env.npm_execpath;
if (process.platform === 'win32' && command === 'npm' && !npmCliPath) {
  throw new Error('npm_execpath is required to launch npm safely on Windows');
}

const executable = process.platform === 'win32' && command === 'npm' ? process.execPath : command;
const commandArguments =
  process.platform === 'win32' && command === 'npm' ? [npmCliPath, ...args] : args;
const child = spawn(executable, commandArguments, {
  cwd: repositoryRoot,
  env: { ...process.env, ...loaded },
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
