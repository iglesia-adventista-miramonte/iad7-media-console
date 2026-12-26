import { app } from 'electron'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { localDate } from '../shared/presets'
import type { ProgramPart, Service, ServiceSummary } from '../shared/types'

function servicesDir(): string {
  const dir = join(app.getPath('userData'), 'services')
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  return dir
}

function serviceFile(id: string): string {
  return join(servicesDir(), `${id}.json`)
}

/**
 * A new service. Without a name it is called like "Culto · sáb 31 oct" (the
 * date in Spanish). A service started from a preset gets the name of the
 * preset, like a document opened from a template in Word.
 */
export function createService(template: ProgramPart[] = [], name?: string): Service {
  const now = new Date()
  const date = localDate(now)
  const label = now.toLocaleDateString('es', { weekday: 'short', day: 'numeric', month: 'short' }).replace(/[.,]/g, '')
  // The program starts as a copy of the template (new ids, so edits do not change the template).
  const program = template.map((p) => ({ ...p, id: randomUUID() }))
  return { id: randomUUID(), name: name ?? `Culto · ${label}`, date, items: [], program }
}

/** Two new services on the same day get different names. */
export function withUniqueName(service: Service): Service {
  const same = listServices().filter((s) => s.name.startsWith(service.name)).length
  if (same) service.name = `${service.name} (${same + 1})`
  return service
}

/**
 * How many service files are kept. The app saves the service it is working on
 * so a crash or a power cut cannot lose it, but it does not keep a history:
 * what the operator saves on purpose are the presets (SPEC 5.7). A few old
 * ones stay, in case the wrong one was opened.
 */
const keepServices = 5

/** Delete the oldest service files, so they do not pile up year after year. */
export function pruneServices(keepId?: string): void {
  const old = listServices()
    .filter((s) => s.id !== keepId)
    .slice(keepServices - 1)
  for (const s of old) {
    try {
      rmSync(serviceFile(s.id))
    } catch (err) {
      console.error('Could not delete the old service file:', s.id, err)
    }
  }
}

/** All saved services, newest first. */
export function listServices(): ServiceSummary[] {
  const list: ServiceSummary[] = []
  for (const name of readdirSync(servicesDir())) {
    if (!name.endsWith('.json')) continue
    const s = loadService(name.slice(0, -5))
    if (s) list.push({ id: s.id, name: s.name, date: s.date, items: s.items.length })
  }
  return list.sort((a, b) => b.date.localeCompare(a.date) || a.name.localeCompare(b.name))
}

export function loadService(id: string): Service | null {
  const file = serviceFile(id)
  if (!existsSync(file)) return null
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as Service
  } catch (err) {
    console.error('Could not read service file:', file, err)
    return null
  }
}

/** Write to a temporary file first, then rename, so a crash cannot leave half a file. */
export function saveService(service: Service): void {
  const file = serviceFile(service.id)
  const tmp = `${file}.tmp`
  // Progress numbers are only for the screen; do not save them.
  const items = service.items.map(({ cacheProgress: _p, ...rest }) => rest)
  writeFileSync(tmp, JSON.stringify({ ...service, items }, null, 2), 'utf8')
  renameSync(tmp, file)
}
