import { buildApp } from './app.js';
import { loadConfig } from './env.js';

const { config, missing } = loadConfig();
const app = await buildApp(config, missing);

const shutdown = async (signal: string) => {
  app.log.info({ signal }, 'shutting down');
  await app.close();
  process.exit(0);
};
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));

try {
  await app.listen({ port: config.PORT, host: '0.0.0.0' });
} catch (err) {
  app.log.fatal(err, 'failed to start');
  process.exit(1);
}
