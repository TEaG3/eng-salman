import { execFileSync } from 'node:child_process'
import { writeFileSync, unlinkSync } from 'node:fs'
import { TEMPLATES } from '@/lib/templates'

const sql = TEMPLATES.map((t) => {
  const q = (v: string | number | null) => v === null ? 'NULL' : typeof v === 'number' ? String(v) : `'${String(v).replaceAll("'", "''")} '`.replace(/' $/, "'")
  return `INSERT INTO "Template" ("id","slug","name","category","width","height","pages","accent","fields") VALUES (${q(t.slug)},${q(t.slug)},${q(t.name)},${q(t.category)},${t.width},${t.height},${q(JSON.stringify(t.pages))},${q(t.accent)},${t.fields ? q(JSON.stringify(t.fields)) : 'NULL'}) ON CONFLICT("slug") DO UPDATE SET "name"=excluded."name","category"=excluded."category","width"=excluded."width","height"=excluded."height","pages"=excluded."pages","accent"=excluded."accent","fields"=excluded."fields";`
}).join('\n')

const file = '.d1-template-seed.sql'
writeFileSync(file, sql)
try {
  execFileSync('npx', ['wrangler', 'd1', 'execute', 'midad-db', '--remote', '--file', file], { stdio: 'inherit' })
} finally {
  unlinkSync(file)
}
console.log(`D1 template seed applied: ${TEMPLATES.length} templates`)
