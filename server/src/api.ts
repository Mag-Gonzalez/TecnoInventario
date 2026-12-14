import { Body, Controller, Get, HttpCode, NotFoundException, Param, Patch, Post, Put, Query, Res,
  UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { Database } from './db';
import { Inventory, lookup } from './inventory';
import { Rounds } from './rounds';
import { Files } from './files';
import { seedDemo } from './seed';
import { body, id, integer, requireValue } from './validation';

@Controller()
export class InventoryController {
  constructor(private readonly inventory: Inventory, private readonly db: Database, private readonly files: Files) {}

  @Get('entorno')
  environment() { return {demo: this.db.settings.demo}; }

  @Get('equipos')
  list() { return this.inventory.list(); }

  @Post('equipos')
  create(@Body() input: unknown) { return this.inventory.save(body(input)); }

  @Get('equipos/placa/:code')
  scan(@Param('code') code: string) { return this.inventory.get(lookup(code)); }

  @Patch('equipos/placa/:code/ubicacion')
  move(@Param('code') code: string, @Body() input: unknown) { return this.inventory.save(body(input), lookup(code), true); }

  @Get('equipos/exportar')
  export(@Query('piso') floor?: string, @Query('dependencia') area?: string) {
    return this.files.export(floor, area);
  }

  @Post('equipos/importar')
  @HttpCode(200)
  @UseInterceptors(FileInterceptor('archivo', {limits: {fileSize: 5_000_000, files: 1, fields: 2}}))
  async import(@UploadedFile() file: Express.Multer.File | undefined, @Body() input: unknown, @Res({passthrough: true}) response: Response) {
    const result = await this.files.import(file, body(input ?? {}).confirmar);
    if ('creados' in result) response.status(201);
    return result;
  }

  @Get('equipos/:id/historial')
  history(@Param('id') value: string) { return this.inventory.history(id(value)); }

  @Get('equipos/:id')
  asset(@Param('id') value: string) { return this.inventory.get({id: id(value)}); }

  @Patch('equipos/:id')
  edit(@Param('id') value: string, @Body() input: unknown) { return this.inventory.save(body(input), {id: id(value)}); }

  @Put('equipos/:id')
  replace(@Param('id') value: string, @Body() input: unknown) { return this.inventory.save(body(input), {id: id(value)}); }

  @Get('eventos')
  events(@Query('equipo') value?: string) {
    const asset = value ? integer(value) : undefined;
    requireValue(!value || asset !== undefined, 'Filtro inválido.');
    return this.inventory.events(asset);
  }

  @Get('dependencias')
  areas() { return this.inventory.areas(); }

  @Post('dependencias')
  createArea(@Body() input: unknown) { return this.inventory.saveArea(body(input)); }

  @Get('dependencias/:id')
  area(@Param('id') value: string) { return this.inventory.area(id(value)); }

  @Patch('dependencias/:id')
  editArea(@Param('id') value: string, @Body() input: unknown) { return this.inventory.saveArea(body(input), id(value)); }

  @Put('dependencias/:id')
  replaceArea(@Param('id') value: string, @Body() input: unknown) { return this.inventory.saveArea(body(input), id(value), true); }
}

@Controller('jornadas')
export class RoundsController {
  constructor(private readonly rounds: Rounds, private readonly files: Files) {}

  @Get()
  list() { return this.rounds.list(); }

  @Post()
  start(@Body() input: unknown) { return this.rounds.start(body(input)); }

  @Post(':id')
  @HttpCode(200)
  update(@Param('id') value: string, @Body() input: unknown) { return this.rounds.act(id(value), body(input)); }

  @Get(':id/exportar')
  report(@Param('id') value: string, @Query('tipo') type?: string) { return this.files.report(id(value), type); }
}

@Controller('demo')
export class DemoController {
  constructor(private readonly db: Database) {}

  @Post('restablecer')
  @HttpCode(200)
  async reset(@Body() input: unknown) {
    if (!this.db.settings.demo) throw new NotFoundException();
    requireValue(body(input).confirmar === true, 'Confirma el restablecimiento de la demostración.');
    await this.db.write(tx => seedDemo(tx, true));
    return {ok: true};
  }
}
