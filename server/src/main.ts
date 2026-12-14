import 'reflect-metadata';
import {
  ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger, Module,
} from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Prisma } from '@prisma/client';
import type { NextFunction, Request, Response } from 'express';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { Database } from './db';
import { Inventory } from './inventory';
import { Rounds } from './rounds';
import { Files } from './files';
import { DemoController, InventoryController, RoundsController } from './api';

function normalizeBasePath(raw?: string) {
  const cleaned = (raw ?? '').trim().replace(/^\/+|\/+$/g, '');
  return cleaned ? `/${cleaned}` : '';
}

@Catch()
class ApiErrors implements ExceptionFilter {
  private readonly logger = new Logger('API');

  catch(error: unknown, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse<Response>();
    if (error instanceof HttpException) {
      const status = error.getStatus();
      const data = error.getResponse();
      if (status === 413) response.status(400).json({non_field_errors: ['Selecciona un archivo de hasta 5 MB.']});
      else response.status(status).json(typeof data === 'string' ? {detail: data} : data);
      return;
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && ['P2002', 'P2003'].includes(error.code)) {
      response.status(400).json({non_field_errors: ['El registro ya existe o la relación cambió. Actualiza los datos.']});
      return;
    }
    this.logger.error(error instanceof Error ? error.name : 'Error inesperado');
    response.status(500).json({detail: 'No se pudo completar la operación.'});
  }
}

@Module({providers: [Database, Inventory, Rounds, Files], exports: [Database, Inventory, Rounds, Files]})
class InventoryModule {}

@Module({imports: [InventoryModule], controllers: [InventoryController, RoundsController, DemoController]})
class AppModule {}

export async function createApp() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {logger: ['error', 'warn']});
  const basePath = normalizeBasePath(process.env.BASE_PATH);
  if (basePath) {
    app.use((req: Request, _res: Response, next: NextFunction) => {
      if (req.url === basePath) {
        req.url = '/';
      } else if (req.url.startsWith(`${basePath}/`) || req.url.startsWith(`${basePath}?`)) {
        req.url = req.url.slice(basePath.length) || '/';
      }
      next();
    });
  }
  app.setGlobalPrefix('api');
  app.useGlobalFilters(new ApiErrors());
  const settings = app.get(Database).settings;
  const distDir = resolve(__dirname, '../../../frontend/dist');
  const serveStatic = settings.demo || process.env.SERVE_STATIC === 'true' || process.env.NODE_ENV === 'production';
  if (serveStatic && existsSync(resolve(distDir, 'index.html'))) {
    app.useStaticAssets(distDir);
    app.getHttpAdapter().getInstance().get(/^(?!\/api(?:\/|$)).*/, (_req: unknown, res: Response) => {
      res.sendFile(resolve(distDir, 'index.html'));
    });
  }
  return app;
}

if (require.main === module) {
  void createApp().then(async app => {
    app.enableShutdownHooks();
    const port = Number(process.env.PORT ?? (app.get(Database).settings.demo ? 8011 : 8000));
    await app.listen(port, '127.0.0.1');
    console.log(`TecnoInventario · http://127.0.0.1:${port}`);
  }).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : 'No se pudo iniciar TecnoInventario.');
    process.exitCode = 1;
  });
}
