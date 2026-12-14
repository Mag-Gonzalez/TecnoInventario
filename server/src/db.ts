import 'dotenv/config';
import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';

export function configuration() {
  const mode = process.env.APP_ENV ?? 'institutional';
  if (mode !== 'institutional' && mode !== 'demo' && mode !== 'test') {
    throw new Error('APP_ENV debe ser institutional, demo o test.');
  }
  const key = {institutional: 'INSTITUTIONAL_DATABASE_URL', demo: 'DEMO_DATABASE_URL', test: 'TEST_DATABASE_URL'}[mode];
  const connection = process.env[key];
  if (!connection) throw new Error(`Falta ${key}.`);
  const url = new URL(connection);
  if (!['postgresql:', 'postgres:'].includes(url.protocol) || url.pathname.length < 2) {
    throw new Error(`${key} debe apuntar a una base PostgreSQL explícita.`);
  }
  for (const other of ['INSTITUTIONAL_DATABASE_URL', 'DEMO_DATABASE_URL', 'TEST_DATABASE_URL']) {
    if (other === key || !process.env[other]) continue;
    const target = new URL(process.env[other]);
    if (target.hostname === url.hostname && (target.port || '5432') === (url.port || '5432') &&
        decodeURIComponent(target.pathname) === decodeURIComponent(url.pathname)) {
      throw new Error('Cada entorno requiere una base PostgreSQL distinta.');
    }
  }
  return {mode, connection, demo: mode === 'demo'} as const;
}

@Injectable()
export class Database extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  readonly settings = configuration();

  constructor() {
    super({datasourceUrl: configuration().connection});
  }

  async onModuleInit() {
    await this.$connect();
    const installation = await this.instalacion.upsert({
      where: {id: 1}, create: {id: 1, entorno: this.settings.mode}, update: {},
    });
    if (installation.entorno !== this.settings.mode) {
      throw new Error('La base está reservada para otro entorno.');
    }
  }

  onModuleDestroy() {
    return this.$disconnect();
  }

  async write<T>(work: (tx: Prisma.TransactionClient) => Promise<T>) {
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.$transaction(async tx => {
          await tx.$queryRaw`SELECT 1::int FROM pg_advisory_xact_lock(926418710)`;
          return work(tx);
        }, {timeout: 60_000, maxWait: 15_000});
      } catch (error) {
        if (!(error instanceof Prisma.PrismaClientKnownRequestError) ||
            error.code !== 'P2034' || attempt >= 2) throw error;
      }
    }
  }
}
