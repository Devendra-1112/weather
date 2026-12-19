import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PrismaClient } from '@prisma/client';
import type { HttpRequestOptions, HttpTransport } from '../utils/httpClient.js';

export interface TestDbHandle {
  prisma: PrismaClient;
  dbPath: string;
  cleanup: () => Promise<void>;
}

export function createIsolatedTestDb(namePrefix = 'climatecast-test'): TestDbHandle {
  const dbPath = path.join(
    os.tmpdir(),
    `${namePrefix}-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.db`
  );
  const dbUrl = `file:${dbPath}`;

  const backendDir = path.resolve(process.cwd());
  const prismaCliJs = path.resolve(backendDir, 'node_modules/prisma/build/index.js');
  execFileSync(process.execPath, [prismaCliJs, 'db', 'push', '--skip-generate', '--accept-data-loss'], {
    cwd: backendDir,
    env: { ...process.env, DATABASE_URL: dbUrl },
    stdio: 'pipe',
  });

  const prisma = new PrismaClient({
    datasources: { db: { url: dbUrl } },
  });

  return {
    prisma,
    dbPath,
    async cleanup() {
      await prisma.$disconnect();
      for (const suffix of ['', '-journal', '-wal', '-shm']) {
        const candidate = `${dbPath}${suffix}`;
        if (fs.existsSync(candidate)) {
          fs.unlinkSync(candidate);
        }
      }
    },
  };
}

export class MockHttpTransport implements HttpTransport {
  public calls: Array<{ method: 'GET' | 'POST' | 'BUFFER'; url: string; options?: HttpRequestOptions }> = [];
  private handlers: Array<(method: string, url: string, options?: HttpRequestOptions) => unknown> = [];

  onRequest(
    handler: (method: string, url: string, options?: HttpRequestOptions) => unknown
  ): this {
    this.handlers.push(handler);
    return this;
  }

  async getJson<T>(url: string, options?: HttpRequestOptions): Promise<T> {
    this.calls.push({ method: 'GET', url, options });
    return this.resolve<T>('GET', url, options);
  }

  async postJson<T>(url: string, _body: unknown, options?: HttpRequestOptions): Promise<T> {
    this.calls.push({ method: 'POST', url, options });
    return this.resolve<T>('POST', url, options);
  }

  async getBuffer(
    url: string,
    options?: HttpRequestOptions
  ): Promise<{ data: Buffer; contentType: string }> {
    this.calls.push({ method: 'BUFFER', url, options });
    return this.resolve<{ data: Buffer; contentType: string }>('BUFFER', url, options);
  }

  private async resolve<T>(method: string, url: string, options?: HttpRequestOptions): Promise<T> {
    for (let i = this.handlers.length - 1; i >= 0; i--) {
      const res = await this.handlers[i]!(method, url, options);
      if (res !== undefined) {
        return res as T;
      }
    }
    throw new Error(`No mock handler matched ${method} ${url}`);
  }
}
