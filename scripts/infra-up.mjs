import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repositoryRoot = resolve(fileURLToPath(new URL('..', import.meta.url)));
const docker = process.platform === 'win32' ? 'docker.exe' : 'docker';
const composeArguments = ['compose', '--env-file', '.env.example'];

function runDocker(argumentsToRun) {
  const result = spawnSync(docker, argumentsToRun, {
    cwd: repositoryRoot,
    stdio: 'inherit',
  });

  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    throw new Error(`Docker command failed with exit code ${result.status ?? 'unknown'}`);
  }
}

runDocker([
  ...composeArguments,
  'up',
  '-d',
  '--wait',
  'postgres',
  'redis',
  'minio',
  'mailpit',
  'clamav',
]);
runDocker([...composeArguments, 'run', '--rm', 'minio-init']);
