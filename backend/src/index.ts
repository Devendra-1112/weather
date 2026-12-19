import { createApp } from './app.js';
import { env } from './config/env.js';
import { prisma } from './config/prisma.js';

if (env.NODE_ENV === 'production' && env.DATABASE_URL.startsWith('file:')) {
  console.warn(
    '[ClimateCast] WARNING: Running production with file-based SQLite DATABASE_URL; use PostgreSQL for persistent managed hosting.'
  );
}

const app = createApp();

const server = app.listen(env.PORT, env.HOST, () => {
  console.log(`ClimateCast AI Backend listening on http://${env.HOST}:${env.PORT} (${env.NODE_ENV})`);
});

let shuttingDown = false;

async function shutdown(signal: string, exitCode = 0): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`Received ${signal}. Shutting down backend gracefully...`);

  const forceTimer = setTimeout(() => {
    console.error('Graceful shutdown timed out after 10s; exiting.');
    process.exit(1);
  }, 10_000);
  forceTimer.unref();

  server.close(async () => {
    try {
      await prisma.$disconnect();
    } finally {
      clearTimeout(forceTimer);
      process.exit(exitCode);
    }
  });
}

process.on('SIGINT', () => {
  void shutdown('SIGINT', 0);
});

process.on('SIGTERM', () => {
  void shutdown('SIGTERM', 0);
});

process.on('unhandledRejection', (reason) => {
  console.error('Unhandled Promise Rejection:', reason instanceof Error ? reason.message : reason);
});

process.on('uncaughtException', (err) => {
  console.error('Uncaught Exception:', err.message);
  void shutdown('uncaughtException', 1);
});
