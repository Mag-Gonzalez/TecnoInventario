import { HttpException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { CellValue, Workbook } from 'exceljs';
import { Database } from './db';
import { columns, includeArea, saveAsset, serialize, validateAsset } from './inventory';
import { requireValue } from './validation';

const sourceFields = columns.slice(0, 12) as readonly Exclude<typeof columns[number], 'piso' | 'dependencia'>[];
export type ExcelSourceField = typeof sourceFields[number];
export type ExcelAssetRecord = {
  sheet: string;
  row: number;
  data: Record<ExcelSourceField, string | null>;
};

const missingValue = /^(?:N\/A|N\.A\.?|NA|\.|-)$/i;

function normalizeHeader(value: unknown) {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/\s+/g, ' ');
}

function cellToText(cell: CellValue): string {
  if (cell === null || cell === undefined) return '';
  if (cell instanceof Date) return cell.toISOString().slice(0, 10);
  if (typeof cell === 'object') {
    if ('richText' in cell) return cell.richText.map(part => part.text).join('').trim();
    if ('text' in cell) return String(cell.text ?? '').trim();
    if ('result' in cell && cell.result !== undefined) return cellToText(cell.result as CellValue);
    return '';
  }
  if (typeof cell === 'number') {
    requireValue(Number.isFinite(cell), 'Valor numérico inválido en el Excel.');
    return String(cell);
  }
  return String(cell).trim();
}

function cleanOptional(value: string): string | null {
  const trimmed = value.replace(/\s+/g, ' ').trim();
  if (!trimmed || missingValue.test(trimmed)) return null;
  return trimmed;
}

function parsePlate(cell: CellValue, location: string): string {
  if (typeof cell === 'number') {
    requireValue(Number.isSafeInteger(cell) && cell >= 0, `Placa numérica inválida en ${location}.`);
    return String(cell);
  }
  const text = cellToText(cell).trim();
  requireValue(text.length > 0, `Placa vacía en ${location}.`);
  requireValue(!/^TEC-/i.test(text) && !/[^ -~]|\//.test(text) && text !== '.' && text !== '..',
    `Placa inválida "${text}" en ${location}.`);
  return text;
}

function parseExcelDate(cell: CellValue, location: string): string | null {
  if (cell === null || cell === undefined || cell === '') return null;
  if (cell instanceof Date) {
    requireValue(Number.isFinite(+cell), `Fecha inválida en ${location}.`);
    return cell.toISOString().slice(0, 10);
  }
  if (typeof cell === 'number') {
    requireValue(Number.isFinite(cell) && cell > 0 && cell < 100_000, `Fecha serial inválida en ${location}.`);
    const utcMs = Date.UTC(1899, 11, 30) + Math.floor(cell) * 86_400_000;
    const date = new Date(utcMs);
    requireValue(Number.isFinite(+date), `Fecha inválida en ${location}.`);
    return date.toISOString().slice(0, 10);
  }
  const text = cellToText(cell);
  if (!text || missingValue.test(text)) return null;
  const dmy = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text);
  const iso = dmy
    ? `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`
    : (/^\d{4}-\d{2}-\d{2}$/.test(text) ? text : '');
  requireValue(Boolean(iso), `Fecha inválida "${text}" en ${location}.`);
  const parsed = new Date(`${iso}T00:00:00Z`);
  requireValue(Number.isFinite(+parsed) && parsed.toISOString().slice(0, 10) === iso && !iso.startsWith('0000-'),
    `Fecha inválida "${text}" en ${location}.`);
  return iso;
}

function parseMoney(cell: CellValue, location: string): string | null {
  if (cell === null || cell === undefined || cell === '') return null;
  if (typeof cell === 'number') {
    requireValue(Number.isFinite(cell) && cell >= 0, `Valor monetario inválido en ${location}.`);
    return new Prisma.Decimal(cell.toFixed(2)).toFixed(2);
  }
  const raw = cellToText(cell).replace(/^\$\s*/, '').replace(/\s+/g, '');
  if (!raw || missingValue.test(raw)) return null;
  let normalized = raw;
  if (/^\d{1,3}(?:\.\d{3})+,\d{1,2}$/.test(raw)) {
    normalized = raw.replaceAll('.', '').replace(',', '.');
  } else if (/^\d+,\d{1,2}$/.test(raw)) {
    normalized = raw.replace(',', '.');
  } else if (/^\d{1,3}(?:,\d{3})+\.\d{1,2}$/.test(raw)) {
    normalized = raw.replaceAll(',', '');
  }
  requireValue(/^\d{1,12}(?:\.\d{1,2})?$/.test(normalized), `Valor monetario inválido "${raw}" en ${location}.`);
  return new Prisma.Decimal(normalized).toFixed(2);
}

function parseAttributes(raw: string) {
  const text = raw.replace(/\r\n|\r|\n/g, ' ').trim();
  const match = /^MARCA:(.*?);SERIAL:(.*?);MODELO:(.*?);OBSERVACIONES:(.*)$/i.exec(text);
  if (!match) {
    return {marca: null, serial: null, modelo: null, observaciones: cleanOptional(text)};
  }
  return {
    marca: cleanOptional(match[1]),
    serial: cleanOptional(match[2]),
    modelo: cleanOptional(match[3]),
    observaciones: cleanOptional(match[4]),
  };
}

export async function parseInstitutionalExcel(filePath: string) {
  const workbook = new Workbook();
  await workbook.xlsx.readFile(filePath);
  requireValue(workbook.worksheets.length > 0, 'El archivo Excel no contiene hojas.');

  const plates = new Map<string, string>();
  const records: ExcelAssetRecord[] = [];
  const sheets: {nombre: string; filas: number}[] = [];
  let total = new Prisma.Decimal(0);

  for (const sheet of workbook.worksheets) {
    const headerRow = sheet.getRow(1);
    const colIndex = new Map<string, number[]>();
    for (let col = 1; col <= sheet.columnCount; col++) {
      const name = normalizeHeader(cellToText(headerRow.getCell(col).value));
      if (!name) continue;
      const list = colIndex.get(name) ?? [];
      list.push(col);
      colIndex.set(name, list);
    }

    const colOf = (name: string, occurrence = 0) => colIndex.get(name)?.[occurrence];
    const placaCol = colOf('numero de placa');
    const descCol = colOf('descripcion elemento');
    const attrCol = colOf('atributos');
    const fechaCol = colOf('fecha adquisicion');
    const valorCol = colOf('valor adquisicion') ?? colOf('costo total');
    const regionalCol = colOf('codigo', 0);
    const centroCol = colOf('codigo cencos');
    const moduloCol = colOf('modulo');
    const bodegaCol = colOf('descripcion bodega');

    requireValue(
      placaCol !== undefined && descCol !== undefined && fechaCol !== undefined && valorCol !== undefined,
      `La hoja "${sheet.name}" no tiene las columnas requeridas (Numero de Placa, Descripcion Elemento, Fecha Adquisicion, Valor Adquisicion).`,
    );

    let sheetCount = 0;
    for (let rowNum = 2; rowNum <= sheet.rowCount; rowNum++) {
      const row = sheet.getRow(rowNum);
      let hasData = false;
      for (let c = 1; c <= sheet.columnCount; c++) {
        if (cellToText(row.getCell(c).value) !== '') {
          hasData = true;
          break;
        }
      }
      if (!hasData) continue;

      const location = `hoja "${sheet.name}" fila ${rowNum}`;
      const placa = parsePlate(row.getCell(placaCol).value, location);
      requireValue(!plates.has(placa), `Placa duplicada "${placa}" en ${location} (ya apareció en ${plates.get(placa)}).`);
      plates.set(placa, location);

      const descRaw = cellToText(row.getCell(descCol).value);
      const [baseDescRaw, specDescRaw] = descRaw.split('>>');
      const descripcion = cleanOptional(baseDescRaw ?? '') ?? cleanOptional(descRaw);
      const specDesc = cleanOptional(specDescRaw ?? '');
      const attrs = attrCol ? parseAttributes(cellToText(row.getCell(attrCol).value)) : {
        marca: null, serial: null, modelo: null, observaciones: null,
      };
      const descripcionActualParts = [attrs.observaciones, specDesc].filter((part): part is string => Boolean(part));
      const descripcion_actual = descripcionActualParts.length
        ? descripcionActualParts.join(' · ').slice(0, 1000)
        : null;

      const fecha_adquisicion = parseExcelDate(row.getCell(fechaCol).value, location);
      const valor_ingreso = parseMoney(row.getCell(valorCol).value, location);
      if (valor_ingreso !== null) total = total.plus(valor_ingreso);

      const data: Record<ExcelSourceField, string | null> = {
        regional: regionalCol ? cleanOptional(cellToText(row.getCell(regionalCol).value)) : null,
        centro: centroCol ? cleanOptional(cellToText(row.getCell(centroCol).value)) : null,
        modulo: moduloCol ? cleanOptional(cellToText(row.getCell(moduloCol).value)) : null,
        placa,
        descripcion,
        descripcion_actual,
        modelo: attrs.modelo,
        serial: attrs.serial,
        fecha_adquisicion,
        marca: attrs.marca,
        bodega: bodegaCol ? cleanOptional(cellToText(row.getCell(bodegaCol).value)) : null,
        valor_ingreso,
      };

      records.push({sheet: sheet.name, row: rowNum, data});
      sheetCount++;
    }
    sheets.push({nombre: sheet.name, filas: sheetCount});
  }

  requireValue(records.length > 0, 'El archivo Excel no contiene registros de equipos.');
  return {records, sheets, total: total.toFixed(2)};
}

export async function replaceInstitutionalInventory(
  db: Database,
  records: ExcelAssetRecord[],
  apply: boolean,
  allowedEnv: 'institutional' | 'test' = 'institutional',
) {
  return db.write(async tx => {
    const env = (await tx.instalacion.findUnique({where: {id: 1}}))?.entorno;
    requireValue(env === allowedEnv, `La base seleccionada no corresponde al entorno ${allowedEnv}.`);

    const allExisting = await tx.equipo.findMany({include: includeArea, orderBy: {id: 'asc'}});
    const byPlate = new Map(allExisting.filter(a => a.placa).map(a => [a.placa!, a]));
    const incomingPlates = new Set(records.map(r => r.data.placa!));

    const toCreate: {record: ExcelAssetRecord; validated: Prisma.EquipoUncheckedCreateInput}[] = [];
    const toUpdate: {record: ExcelAssetRecord; existing: typeof allExisting[number]; validated: Prisma.EquipoUncheckedCreateInput; changedFields: string[]}[] = [];
    let unchanged = 0;

    for (const record of records) {
      const existing = byPlate.get(record.data.placa!);
      const input: Record<string, unknown> = Object.fromEntries(
        Object.entries(record.data).filter(([, value]) => value !== null),
      );
      input.activo = true;
      const validated = await validateAsset(tx, input, existing);
      for (const field of sourceFields) {
        if (record.data[field] === null) {
          (validated as Record<string, unknown>)[field] = null;
        }
      }
      if (!existing) {
        toCreate.push({record, validated});
      } else {
        const before = serialize(existing);
        const changedFields: string[] = sourceFields.filter(field => before[field] !== record.data[field]);
        if (!existing.activo) changedFields.push('activo');
        if (changedFields.length > 0) {
          toUpdate.push({record, existing, validated, changedFields});
        } else {
          unchanged++;
        }
      }
    }

    const toRetire = allExisting.filter(a => a.activo && (!a.placa || !incomingPlates.has(a.placa)));
    const alreadyInactive = allExisting.filter(a => !a.activo && (!a.placa || !incomingPlates.has(a.placa)));

    const expectedTotal = records.reduce(
      (sum, r) => sum.plus(r.data.valor_ingreso ?? '0'),
      new Prisma.Decimal(0),
    );

    if (apply) {
      for (const {existing, validated} of toUpdate) {
        await saveAsset(tx, validated, existing);
      }
      for (const {validated} of toCreate) {
        await saveAsset(tx, validated);
      }
      for (const existing of toRetire) {
        await saveAsset(tx, {activo: false}, existing);
      }

      const activeAfter = await tx.equipo.findMany({where: {activo: true}, select: {placa: true, valor_ingreso: true}});
      requireValue(activeAfter.length === records.length,
        `Conteo activo inconsistente tras el reemplazo: ${activeAfter.length} vs ${records.length}.`);
      const activeTotal = activeAfter.reduce(
        (sum, row) => sum.plus(row.valor_ingreso?.toString() ?? '0'),
        new Prisma.Decimal(0),
      );
      requireValue(activeTotal.eq(expectedTotal),
        `Valor total activo inconsistente: ${activeTotal.toFixed(2)} vs ${expectedTotal.toFixed(2)}.`);
    }

    const finalTotal = await tx.equipo.count();
    const finalActive = await tx.equipo.count({where: {activo: true}});

    return {
      aplicado: apply,
      anterioresTotal: allExisting.length,
      anterioresActivos: allExisting.filter(a => a.activo).length,
      totalExcel: records.length,
      coincidentes: toUpdate.length + unchanged,
      actualizados: toUpdate.length,
      sinCambios: unchanged,
      nuevos: toCreate.length,
      retirados: toRetire.length,
      yaInactivos: alreadyInactive.length,
      finalesTotal: finalTotal,
      finalesActivos: finalActive,
      valorTotalExcel: expectedTotal.toFixed(2),
      equiposRetirados: toRetire.map(a => ({id: a.id, interno: a.interno, placa: a.placa, descripcion: a.descripcion})),
      muestraActualizados: toUpdate.slice(0, 10).map(u => ({
        placa: u.record.data.placa,
        interno: u.existing.interno,
        campos: u.changedFields,
      })),
    };
  });
}

async function run() {
  const [filePath, flag, ...extra] = process.argv.slice(2);
  requireValue(filePath && (!flag || flag === '--apply') && !extra.length,
    'Uso: npm run import:excel -- <archivo.xlsx> [--apply]');
  const parsed = await parseInstitutionalExcel(filePath);
  console.log(`Excel validado: ${parsed.records.length} equipos únicos en ${parsed.sheets.length} hojas. Total COP ${parsed.total}.`);
  console.log('Hojas:', JSON.stringify(parsed.sheets));
  const db = new Database();
  try {
    requireValue(db.settings.mode === 'institutional', 'El reemplazo desde Excel solo se permite en el entorno institucional.');
    const result = await replaceInstitutionalInventory(db, parsed.records, flag === '--apply');
    console.log(JSON.stringify(result, null, 2));
  } finally {
    await db.$disconnect();
  }
}

if (require.main === module) {
  void run().catch((error: unknown) => {
    const response = error instanceof HttpException ? error.getResponse() : undefined;
    const message = response && typeof response === 'object'
      ? Object.entries(response).map(([field, value]) => `${field}: ${String(value)}`).join(' · ')
      : response ?? (error instanceof Error ? error.message : 'No se pudo completar el reemplazo.');
    console.error(message);
    process.exitCode = 1;
  });
}
