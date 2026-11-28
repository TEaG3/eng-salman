import { TEMPLATES } from '@/lib/templates'

const token = process.env.CLOUDFLARE_API_TOKEN
const accountId = process.env.CLOUDFLARE_ACCOUNT_ID
const databaseId = process.env.MIDAD_D1_DATABASE_ID || '65cca51f-5ac0-4123-92b8-c1938a0c721b'
if (!token || !accountId) throw new Error('CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID are required')

const endpoint = `https://api.cloudflare.com/client/v4/accounts/${accountId}/d1/database/${databaseId}/query`
const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }

const statements = TEMPLATES.map((t) => ({
  sql: `INSERT INTO "Template" ("id","slug","name","category","width","height","pages","accent","fields")
        VALUES (?,?,?,?,?,?,?,?,?)
        ON CONFLICT("slug") DO UPDATE SET
          "name"=excluded."name", "category"=excluded."category",
          "width"=excluded."width", "height"=excluded."height",
          "pages"=excluded."pages", "accent"=excluded."accent",
          "fields"=excluded."fields"`,
  params: [
    t.slug, t.slug, t.name, t.category, t.width, t.height,
    JSON.stringify(t.pages), t.accent, t.fields ? JSON.stringify(t.fields) : null,
  ],
}))

for (let i = 0; i < statements.length; i += 40) {
  const response = await fetch(endpoint, {
    method: 'POST', headers,
    body: JSON.stringify({ batch: statements.slice(i, i + 40) }),
  })
  const body = await response.json() as { success?: boolean; errors?: unknown[] }
  if (!response.ok || !body.success) throw new Error(`D1 seed batch ${i} failed: ${JSON.stringify(body)}`)
  console.log(`D1 template seed: ${Math.min(i + 40, statements.length)}/${statements.length}`)
}

const verify = await fetch(endpoint, {
  method: 'POST', headers,
  body: JSON.stringify({ sql: 'SELECT COUNT(*) AS count FROM "Template"' }),
})
const result = await verify.json() as { success?: boolean; result?: Array<{ results?: Array<{ count?: number }> }> }
const count = Number(result.result?.[0]?.results?.[0]?.count ?? 0)
if (!result.success || count < TEMPLATES.length) throw new Error(`D1 template seed verification failed: ${count}/${TEMPLATES.length}`)
console.log(`D1 template seed verification: PASS (${count} templates)`)