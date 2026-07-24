import { baseRuntimeEnvironmentSchema, parseEnvironment, tcpPortSchema } from '@ruach/config';

const apiEnvironmentSchema = baseRuntimeEnvironmentSchema.extend({
  API_PORT: tcpPortSchema.default(3001),
});

export type ApiEnvironment = ReturnType<typeof loadApiEnvironment>;

export function loadApiEnvironment(source: NodeJS.ProcessEnv = process.env) {
  return parseEnvironment(apiEnvironmentSchema, source);
}
