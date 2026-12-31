// Provision a fresh Appwrite project from the checked-in definitions.
import { readFileSync, readdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const endpoint = process.env.APPWRITE_ENDPOINT?.replace(/\/$/, '')
const project = process.env.APPWRITE_PROJECT_ID
const key = process.env.APPWRITE_API_KEY
if (!endpoint || !project || !key)
  throw new Error(
    'Configura APPWRITE_ENDPOINT, APPWRITE_PROJECT_ID y APPWRITE_API_KEY.',
  )
const headers = { 'X-Appwrite-Project': project, 'X-Appwrite-Key': key }
const resources = JSON.parse(
  readFileSync(new URL('./resources.json', import.meta.url), 'utf8'),
)

async function ensure(path, id, definition) {
  const target = endpoint + path
  const current = await fetch(target + '/' + id, { headers })
  if (current.ok) {
    const stored = await current.json()
    for (const field of [
      'rowSecurity',
      'fileSecurity',
      'permissions',
      'execute',
      'scopes',
    ]) {
      if (!(field in definition)) continue
      const actual = stored[field === 'permissions' ? '$permissions' : field]
      if (JSON.stringify(actual) !== JSON.stringify(definition[field])) {
        throw new Error(
          'Revisa los permisos del recurso existente ' +
            id +
            ' antes de continuar.',
        )
      }
    }
    for (const field of [
      'maximumFileSize',
      'allowedFileExtensions',
      'encryption',
      'antivirus',
    ]) {
      if (!(field in definition)) continue
      if (JSON.stringify(stored[field]) !== JSON.stringify(definition[field]))
        throw new Error(
          'El recurso existente ' + id + ' tiene otro valor en ' + field + '.',
        )
    }
    // Existing tables are not migrated: report columns that still need adding.
    const missing = (definition.columns ?? [])
      .map((c) => c.key)
      .filter((key) => !(stored.columns ?? []).some((c) => c.key === key))
    if (missing.length)
      throw new Error(
        'Agrega a la tabla ' + id + ' las columnas: ' + missing.join(', '),
      )
    return
  }
  if (current.status !== 404)
    throw new Error('Error al consultar ' + id + ': ' + current.status)
  const response = await fetch(target, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify(definition),
  })
  if (!response.ok)
    throw new Error('Error al crear ' + id + ': ' + (await response.text()))
  console.log('Creado', id)
}

const { database, table, bucket } = resources
await ensure('/tablesdb', database.databaseId, database)
for (const definition of [
  table,
  resources.receiptTable,
  resources.movementTable,
  resources.metasTable,
  resources.prestamosTable,
]) {
  await ensure(
    '/tablesdb/' + database.databaseId + '/tables',
    definition.tableId,
    definition,
  )
}
await ensure('/storage/buckets', bucket.bucketId, bucket)
for (const [folder, fn] of [
  ['cfdi', resources.function],
  ['usuarios', resources.adminFunction],
]) {
  await ensure('/functions', fn.functionId, fn)

  const dir = fileURLToPath(
    new URL('../functions/' + folder + '/', import.meta.url),
  )
  // Empaqueta todo el código Go de la función, sin las pruebas.
  const sources = readdirSync(dir).filter(
    (name) => name.endsWith('.go') && !name.endsWith('_test.go'),
  )
  const archive = execFileSync(
    'tar',
    ['-czf', '-', ...sources, 'go.mod', 'go.sum'],
    { cwd: dir },
  )
  const form = new FormData()
  form.set(
    'code',
    new Blob([archive], { type: 'application/gzip' }),
    folder + '.tar.gz',
  )
  form.set('activate', 'true')
  form.set('entrypoint', fn.entrypoint)
  const deployURL = endpoint + '/functions/' + fn.functionId + '/deployments'
  const deployment = await fetch(deployURL, {
    method: 'POST',
    headers,
    body: form,
  })
  if (!deployment.ok) throw new Error(await deployment.text())
  const { $id } = await deployment.json()
  for (let attempt = 0; attempt < 120; attempt++) {
    const response = await fetch(deployURL + '/' + $id, { headers })
    if (!response.ok)
      throw new Error('Error al consultar el despliegue: ' + response.status)
    const build = await response.json()
    if (build.status === 'ready') {
      console.log('Función activa', $id)
      break
    }
    if (['failed', 'canceled'].includes(build.status))
      throw new Error('Falló la compilación de la función ' + $id)
    if (attempt === 119)
      throw new Error('Consulta el estado del despliegue en Appwrite: ' + $id)
    await new Promise((resolve) => setTimeout(resolve, 5000))
  }
}
