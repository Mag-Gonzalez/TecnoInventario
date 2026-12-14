import { HttpException, Injectable, StreamableFile } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { parse } from 'csv-parse/sync';
import { Workbook, CellValue } from 'exceljs';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { fromBuffer } from 'yauzl';
import { Database } from './db';
import { columns, includeArea, saveAsset, serialize, validateAsset } from './inventory';
import { Rounds, snapshot } from './rounds';
import { integer, requireValue } from './validation';

const maxRows = 5000;
const key = (cell: unknown) => String(cell ?? '').trim().toLowerCase().normalize('NFD')
  .replace(/\p{M}/gu, '').replace(/\s+/g, '_');

function checkArchive(buffer: Buffer) {
  return new Promise<void>((resolve, reject) => {
    fromBuffer(buffer, {lazyEntries: true}, (error, zip) => {
      if (error || !zip) return reject(error ?? new Error('ZIP inválido.'));
      let size = 0;
      zip.on('error', reject);
      zip.on('end', resolve);
      zip.on('entry', entry => {
        size += entry.uncompressedSize;
        if (size > 25_000_000) {
          zip.close();
          reject(new Error('El Excel supera 25 MB descomprimido.'));
        } else zip.readEntry();
      });
      zip.readEntry();
    });
  });
}

function value(cell: CellValue) {
  if (cell instanceof Date) return cell.toISOString().slice(0, 10);
  if (cell && typeof cell === 'object') {
    if ('formula' in cell || 'sharedFormula' in cell) return '=';
    if ('richText' in cell) return cell.richText.map(part => part.text).join('');
    if ('text' in cell) return cell.text;
    throw new Error('Tipo de celda no admitido.');
  }
  return cell;
}

async function rows(file: Express.Multer.File): Promise<unknown[][]> {
  const ext = file.originalname.toLowerCase().split('.').at(-1);
  if (ext === 'csv') {
    const text = new TextDecoder('utf-8', {fatal: true}).decode(file.buffer);
    const header = text.split(/\r?\n/, 1)[0];
    const delimiter = header.split(';').length > header.split(',').length ? ';' : ',';
    return parse(text, {delimiter, relax_column_count: true, bom: true});
  }
  requireValue(ext === 'xlsx', 'Selecciona un CSV o Excel (.xlsx).');
  await checkArchive(file.buffer);
  const workbook = new Workbook();
  await workbook.xlsx.load(Uint8Array.from(file.buffer).buffer);
  const sheet = workbook.worksheets[0];
  requireValue(sheet && sheet.columnCount <= 100, 'Demasiadas columnas.');
  requireValue(sheet.rowCount <= maxRows + 1, 'Máximo 5000 filas por archivo.');
  const table: unknown[][] = [];
  sheet.eachRow({includeEmpty: true}, row => {
    table.push(Array.from({length: sheet.columnCount}, (_, index) => value(row.getCell(index + 1).value)));
  });
  return table;
}

function readable(error: unknown) {
  if (error instanceof HttpException) {
    const response = error.getResponse();
    if (typeof response !== 'string') {
      return Object.entries(response).map(([field, messages]) =>
        `${field}: ${Array.isArray(messages) ? messages[0] : messages}`).join(' · ');
    }
  }
  if (error instanceof Error) return error.message;
  return 'Fila inválida.';
}

function normalize(data: Record<string, string | number>, areas: Map<string, number>) {
  requireValue(!Object.values(data).some(v => String(v).startsWith('=')), 'Usa valores, no fórmulas.');
  const plate = String(data.placa ?? '');
  requireValue(plate && !plate.includes('/') && plate !== '.' && plate !== '..', 'Placa vacía o inválida.');
  if (data.fecha_adquisicion) {
    const text = String(data.fecha_adquisicion);
    const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text);
    if (match) data.fecha_adquisicion = `${match[3]}-${match[2].padStart(2, '0')}-${match[1].padStart(2, '0')}`;
  }
  if (data.valor_ingreso) {
    const amount = String(data.valor_ingreso);
    requireValue(/^\d{1,12}([.,]\d{1,2})?$/.test(amount),
      'Valor de ingreso inválido. Usa hasta dos decimales sin separador de miles.');
    data.valor_ingreso = amount.replace(',', '.');
  }
  if (data.dependencia) {
    const id = areas.get(String(data.dependencia));
    requireValue(id, 'Dependencia inexistente.');
    data.dependencia = id;
  }
}

async function preview(tx: Prisma.TransactionClient, table: unknown[][]) {
  const header = (table[0] ?? []).map(key);
  const allowed = new Set<string>([...columns, 'interno', 'activo', 'ingreso']);
  requireValue(header.includes('placa') && new Set(header).size === header.length && header.every(c => allowed.has(c)),
    'Revisa los encabezados. Incluye placa y evita columnas desconocidas o repetidas.');
  requireValue(table.length <= maxRows + 1, 'Máximo 5000 filas por archivo.');
  const areas = new Map((await tx.dependencia.findMany()).map(d => [d.nombre, d.id]));
  const seen = new Set<string>();
  const valid: Prisma.EquipoUncheckedCreateInput[] = [];
  const report = [];
  for (const [index, row] of table.slice(1).entries()) {
    const data: Record<string, string | number> = Object.fromEntries(header.flatMap((column, i) => {
      const text = String(row[i] ?? '').trim();
      return text ? [[column, text]] : [];
    }));
    if (!Object.keys(data).length && !row.some(cell => String(cell ?? '').trim())) continue;
    const entry = {fila: index + 2, datos: {...data}, error: ''};
    report.push(entry);
    try {
      requireValue(row.length === header.length, 'Número de columnas incorrecto.');
      if (data.interno) {
        requireValue(!await tx.equipo.findUnique({where: {interno: String(data.interno)}}), 'Identificador interno existente.');
        requireValue(false, 'El identificador interno lo asigna el sistema. Deja esa columna vacía.');
      }
      requireValue(!('activo' in data || 'ingreso' in data), 'El estado y la fecha de ingreso se asignan al registrar.');
      const raw = row[header.indexOf('placa')];
      requireValue(raw == null || typeof raw === 'string' ||
        (typeof raw === 'number' && Number.isInteger(raw) && raw >= 0 && raw < 1e15),
      'Usa una placa de texto para evitar pérdida de precisión.');
      const plate = String(data.placa ?? '');
      requireValue(!plate || !seen.has(plate), 'Placa duplicada en el archivo.');
      seen.add(plate);
      if (plate) requireValue(!await tx.equipo.findUnique({where: {placa: plate}}), 'Placa existente en el inventario.');
      normalize(data, areas);
      valid.push(await validateAsset(tx, data));
    } catch (error) {
      if (!(error instanceof HttpException)) throw error;
      entry.error = readable(error);
    }
  }
  requireValue(report.length, 'El archivo está vacío.');
  return {report, valid};
}

async function excel(name: string, header: readonly string[], rows: CellValue[][]) {
  const workbook = new Workbook();
  const sheet = workbook.addWorksheet(name, {views: [{state: 'frozen', ySplit: 1}]});
  sheet.addRow([...header]);
  sheet.addRows(rows);
  sheet.autoFilter = {from: {row: 1, column: 1}, to: {row: sheet.rowCount, column: header.length}};
  sheet.columns.forEach((column, index) => {
    column.width = rows.reduce((width, row) => Math.min(55, Math.max(width, String(row[index] ?? '').length + 3)),
      Math.max(15, header[index].length + 3));
    if (header[index] === 'Observaciones') column.alignment = {wrapText: true, vertical: 'top'};
    if (header[index] === 'valor_ingreso') column.numFmt = '0.00';
  });
  const buffer = await workbook.xlsx.writeBuffer();
  return new StreamableFile(new Uint8Array(buffer), {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    disposition: `attachment; filename="${name}.xlsx"`,
  });
}

@Injectable()
export class Files {
  private readonly secret: string;

  constructor(private readonly db: Database, private readonly rounds: Rounds) {
    const secret = process.env.IMPORT_SECRET;
    if (!secret || secret.length < 32) throw new Error('Configura IMPORT_SECRET con al menos 32 caracteres.');
    this.secret = secret;
  }

  async import(file: Express.Multer.File | undefined, confirmation: unknown) {
    requireValue(file && file.size <= 5_000_000, 'Selecciona un archivo de hasta 5 MB.');
    const hash = createHash('sha256').update(file.originalname.toLowerCase().split('.').at(-1) ?? '').update(file.buffer).digest('hex');
    const sign = (timestamp: string) => createHmac('sha256', this.secret).update(`${this.db.settings.mode}:${timestamp}:${hash}`).digest('hex');
    let table: unknown[][];
    try {
      table = await rows(file);
    } catch (error) {
      if (error instanceof HttpException) throw error;
      requireValue(false, error instanceof Error && error.message === 'El Excel supera 25 MB descomprimido.'
        ? error.message : 'Archivo ilegible. Usa XLSX o CSV UTF-8 con encabezados.');
    }
    if (confirmation === undefined) {
      const {report, valid} = await preview(this.db, table);
      const stamp = String(Date.now());
      return {filas: report, token: report.length === valid.length ? `${stamp}.${sign(stamp)}` : null};
    }
    const match = typeof confirmation === 'string' && /^(\d{13})\.([a-f0-9]{64})$/.exec(confirmation);
    requireValue(match && Date.now() - Number(match[1]) >= 0 && Date.now() - Number(match[1]) <= 1_800_000 &&
      timingSafeEqual(Buffer.from(match[2], 'hex'), Buffer.from(sign(match[1]), 'hex')),
    'No se importó el archivo. Repite la vista previa.');
    return this.db.write(async tx => {
      const {report, valid} = await preview(tx, table);
      requireValue(report.length === valid.length, 'Los datos cambiaron. Repite la vista previa.');
      for (const asset of valid) await saveAsset(tx, asset);
      return {creados: valid.length};
    });
  }

  async export(floor?: string, area?: string) {
    const piso = floor ? integer(floor) : undefined;
    const dependencia_id = area ? integer(area) : undefined;
    requireValue((!floor || piso !== undefined) && (!area || dependencia_id !== undefined), 'Filtro inválido.');
    const assets = await this.db.equipo.findMany({where: {piso, dependencia_id}, include: includeArea, orderBy: {placa: 'asc'}});
    const fields = [...columns.slice(0, -2), 'interno', 'activo', 'ingreso', ...columns.slice(-2)];
    return excel('Inventario', fields, assets.map(asset => {
      const data = serialize(asset);
      return fields.map(field => {
        if (field === 'dependencia') return data.dependencia_nombre;
        if (field === 'valor_ingreso') return asset.valor_ingreso?.toNumber() ?? null;
        if (field === 'ingreso') return asset.ingreso.toISOString();
        return data[field as keyof typeof data];
      });
    }));
  }

  async report(id: number, type = 'resultados') {
    const report = await this.rounds.details(id);
    const fields = ['jornada', 'piso', 'inicio', 'fin', 'estado', 'placa', 'interno', 'descripcion',
      'piso esperado', 'dependencia esperada', 'codigo leido', 'fecha lectura', 'piso observado',
      'dependencia observada', 'novedad', 'corregida', 'Observaciones'];
    const results: CellValue[][] = [];
    const byAsset = new Map(report.lecturas.map(l => [l.equipo_id, l]));
    type Reading = typeof report.lecturas[number];
    function add(status: string, asset: Partial<ReturnType<typeof snapshot>>, reading?: Reading) {
      const observed = reading?.observado as {piso?: number | null; nombre?: string | null} | undefined;
      results.push([id, report.piso ?? 'General', report.inicio.toISOString(), report.fin?.toISOString(), status,
        asset.placa, asset.interno, asset.descripcion, asset.piso, asset.nombre,
        reading?.codigo, reading?.fecha.toISOString(), observed?.piso ?? null, observed?.nombre ?? null,
        reading?.novedad, reading?.corregida, reading?.observaciones]);
    }
    if (type !== 'inconsistencias') {
      for (const asset of report.esperados) {
        const reading = byAsset.get(asset.id);
        const status = !reading?.confirmada
          ? 'Pendiente'
          : reading.novedad
            ? 'Con inconsistencia'
            : reading.observaciones?.trim()
              ? 'Con observaciones'
              : 'Verificado';
        if (!reading?.confirmada || type === 'resultados') add(status, asset, reading);
      }
    }
    if (type !== 'pendientes') {
      const expected = new Set(report.esperados.map(asset => asset.id));
      for (const reading of report.lecturas) {
        if ((type === 'inconsistencias' && !reading.novedad) ||
            (type === 'resultados' && expected.has(reading.equipo_id ?? 0))) continue;
        add(reading.adicional ? 'Adicional' : reading.confirmada ? 'Verificado' : 'Novedad',
          reading.registrado as Partial<ReturnType<typeof snapshot>>, reading);
      }
    }
    return excel(['resultados', 'pendientes', 'inconsistencias'].includes(type) ? `Jornada-${id}-${type}` : 'Jornada', fields, results);
  }
}
