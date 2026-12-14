import { HttpException } from '@nestjs/common';
import { CellValue, Workbook } from 'exceljs';
import { Database } from './db';
import { includeArea } from './inventory';
import { requireValue } from './validation';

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
  if (typeof cell === 'object') {
    if ('richText' in cell) return cell.richText.map(part => part.text).join('').trim();
    if ('text' in cell) return String(cell.text ?? '').trim();
    if ('result' in cell && cell.result !== undefined) return cellToText(cell.result as CellValue);
    return '';
  }
  return String(cell).trim();
}

export async function parseExcelDependencies(filePath: string) {
  const workbook = new Workbook();
  await workbook.xlsx.readFile(filePath);
  requireValue(workbook.worksheets.length > 0, 'El archivo Excel no contiene hojas.');

  const dependencies: string[] = [];
  const seenDeps = new Set<string>();
  const plateToDep = new Map<string, string>();

  for (const sheet of workbook.worksheets) {
    const depName = sheet.name.trim();
    requireValue(depName.length > 0, 'Se encontró una hoja sin nombre.');
    const normalizedDep = depName.toLowerCase();
    if (!seenDeps.has(normalizedDep)) {
      seenDeps.add(normalizedDep);
      dependencies.push(depName);
    }

    const headerRow = sheet.getRow(1);
    let placaCol: number | undefined;
    for (let col = 1; col <= sheet.columnCount; col++) {
      if (normalizeHeader(cellToText(headerRow.getCell(col).value)) === 'numero de placa') {
        placaCol = col;
        break;
      }
    }
    requireValue(placaCol !== undefined, `La hoja "${depName}" no contiene la columna Numero de Placa.`);

    for (let rowNum = 2; rowNum <= sheet.rowCount; rowNum++) {
      const row = sheet.getRow(rowNum);
      const raw = row.getCell(placaCol).value;
      const placa = typeof raw === 'number' && Number.isSafeInteger(raw)
        ? String(raw)
        : cellToText(raw);
      if (!placa) continue;
      requireValue(!plateToDep.has(placa), `Placa duplicada "${placa}" en hoja "${depName}" fila ${rowNum}.`);
      plateToDep.set(placa, depName);
    }
  }

  return {dependencies, plateToDep};
}

export async function syncExcelDependencies(
  db: Database,
  filePath: string,
  apply: boolean,
  allowedEnv: 'institutional' | 'test' = 'institutional',
) {
  const {dependencies, plateToDep} = await parseExcelDependencies(filePath);

  return db.write(async tx => {
    const env = (await tx.instalacion.findUnique({where: {id: 1}}))?.entorno;
    requireValue(env === allowedEnv, `La base seleccionada no corresponde al entorno ${allowedEnv}.`);

    const existingDeps = await tx.dependencia.findMany();
    const depByName = new Map(existingDeps.map(d => [d.nombre.trim().toLowerCase(), d]));
    let depsCreated = 0;

    for (const depName of dependencies) {
      if (!depByName.has(depName.toLowerCase())) {
        if (apply) {
          const created = await tx.dependencia.create({
            data: {nombre: depName, piso: null, activa: true},
          });
          depByName.set(depName.toLowerCase(), created);
        }
        depsCreated++;
      }
    }

    const allEquipos = await tx.equipo.findMany({include: includeArea, orderBy: {id: 'asc'}});
    let linked = 0;
    let alreadyLinked = 0;
    const manualConflicts: {id: number; placa: string; actual: string; excel: string}[] = [];
    const undetermined: {id: number; interno: string | null; placa: string | null; activo: boolean; descripcion: string | null}[] = [];

    for (const eq of allEquipos) {
      const targetDepName = eq.placa ? plateToDep.get(eq.placa) : undefined;
      if (!targetDepName) {
        undetermined.push({
          id: eq.id,
          interno: eq.interno,
          placa: eq.placa,
          activo: eq.activo,
          descripcion: eq.descripcion,
        });
        continue;
      }

      if (eq.dependencia_id !== null) {
        if (eq.dependencia?.nombre.trim().toLowerCase() === targetDepName.toLowerCase()) {
          alreadyLinked++;
        } else {
          manualConflicts.push({
            id: eq.id,
            placa: eq.placa!,
            actual: eq.dependencia?.nombre ?? String(eq.dependencia_id),
            excel: targetDepName,
          });
        }
        continue;
      }

      if (apply) {
        const targetDep = depByName.get(targetDepName.toLowerCase());
        requireValue(targetDep, `No se encontró la dependencia "${targetDepName}".`);
        await tx.equipo.update({
          where: {id: eq.id},
          data: {dependencia_id: targetDep.id},
        });
        await tx.evento.create({
          data: {
            equipo_id: eq.id,
            tipo: 'Asignación',
            anterior: {piso: eq.piso, dependencia: null},
            nuevo: {piso: eq.piso, dependencia: targetDep.nombre},
          },
        });
        await tx.movimiento.create({
          data: {
            equipo_id: eq.id,
            piso_anterior: eq.piso,
            piso_nuevo: eq.piso,
            dependencia_anterior: '',
            dependencia_nueva: targetDep.nombre,
          },
        });
      }
      linked++;
    }

    const finalDeps = await tx.dependencia.count();
    const activeWithoutDep = await tx.equipo.count({where: {activo: true, dependencia_id: null}});
    const activeWithoutFloor = await tx.equipo.count({where: {activo: true, piso: null}});

    return {
      aplicado: apply,
      dependenciasEnExcel: dependencies,
      dependenciasPorCrear: depsCreated,
      dependenciasRegistradasBD: finalDeps,
      equiposEnExcel: plateToDep.size,
      relacionadosAhora: linked,
      yaRelacionados: alreadyLinked,
      conflictosManuales: manualConflicts,
      sinDeterminar: undetermined,
      activosSinDependencia: activeWithoutDep,
      activosSinPiso: activeWithoutFloor,
    };
  });
}

async function run() {
  const [filePath, flag, ...extra] = process.argv.slice(2);
  requireValue(filePath && (!flag || flag === '--apply') && !extra.length,
    'Uso: node dist/src/sync-dependencies-excel.js <archivo.xlsx> [--apply]');
  const db = new Database();
  try {
    requireValue(db.settings.mode === 'institutional', 'La sincronización solo se permite en el entorno institucional.');
    const result = await syncExcelDependencies(db, filePath, flag === '--apply');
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
      : response ?? (error instanceof Error ? error.message : 'No se pudo sincronizar dependencias.');
    console.error(message);
    process.exitCode = 1;
  });
}
