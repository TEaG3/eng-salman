# نشر مِداد على Cloudflare Workers

هذا المشروع يستخدم Next.js مع `@opennextjs/cloudflare` وملف `wrangler.jsonc`.
اسم الـWorker التقني هو `tea-g3`، بينما اسم المنتج الذي يظهر للزوار هو **مِداد | MIDAD**.

## 1. قاعدة البيانات أولاً

يحتاج النشر العام إلى PostgreSQL متاح عبر الإنترنت. إعداد المشروع الحالي موصى به مع Supabase Transaction Pooler (المنفذ `6543`)، وليس اتصال Supabase المباشر IPv6-only.

من PowerShell داخل مجلد المشروع، عيّن رابط قاعدة البيانات دون كتابته في أي ملف داخل Git:

```powershell
$env:DATABASE_URL = Read-Host "ألصق رابط PostgreSQL الخاص بـ Supabase Transaction Pooler"
npm ci
npm run db:setup
Remove-Item Env:DATABASE_URL
```

ينفّذ `db:setup` جميع migrations ثم يضيف مكتبة القوالب الـ366 بطريقة upsert. لا تستخدم `db:reset` على قاعدة بيانات إنتاج تحتوي بيانات.

## 2. ربط GitHub بحساب Cloudflare

من لوحة Cloudflare:

1. افتح **My Profile / API Tokens** وأنشئ Token باستخدام قالب **Edit Cloudflare Workers**.
2. قيّد الرمز بحساب Cloudflare الذي سيستضيف مِداد فقط، ولا تضعه في المستودع أو في المحادثات.
3. انسخ **Account ID** من صفحة الحساب.

في مستودع GitHub افتح **Settings → Secrets and variables → Actions** وأضف هذين السرّين:

| اسم السر | المحتوى |
|---|---|
| `CLOUDFLARE_API_TOKEN` | رمز API الذي أنشأته |
| `CLOUDFLARE_ACCOUNT_ID` | معرّف حساب Cloudflare |

لا تضف `DATABASE_URL` إلى GitHub Actions؛ خزّنه مباشرة في Cloudflare Worker كما في الخطوة التالية.

## 3. أول نشر

بعد دمج إعداد النشر إلى `main` ونجاح سير CI بالكامل، ينفّذ GitHub Actions بناء OpenNext ثم ينشر Worker تلقائياً. كما يمكن تشغيل **Deploy MIDAD to Cloudflare Workers** يدوياً من تبويب Actions.

يتطلب تشغيل النشر وجود السرّين السابقين. لا يتم النشر من طلبات السحب؛ النشر مرتبط بنجاح CI على `main`.

## 4. ربط قاعدة البيانات بالـWorker

بعد أول نشر، سجّل الدخول من جهازك إلى حساب Cloudflare الصحيح:

```powershell
npx wrangler login
npx wrangler whoami
npx wrangler secret put DATABASE_URL
```

عند ظهور مطالبة Wrangler، أدخل رابط Supabase Transaction Pooler نفسه. لا تضع الرابط في `wrangler.jsonc` أو Git أو محادثة. إضافة السرّ تنشئ نسخة Worker جديدة وتنشرها مباشرة.

## 5. فحص النشر

مع `workers_dev: true` سيظهر رابط عام بصيغة `https://tea-g3.<account-subdomain>.workers.dev` (يجب تفعيل نطاق `workers.dev` لحسابك من لوحة Cloudflare أولاً). سيطبع GitHub Actions رابط النشر في ملخص التشغيل. كما يمكنك نسخه من **Workers & Pages → tea-g3 → Settings → Domains & Routes**. افتح الرابط وأضف المسار:

```
/api/health
```

يجب أن يعرض فحص الصحة `ok: true` مع اتصال قاعدة البيانات ونجاح المigrations ومزامنة القوالب (366 قالباً). إن ظهر خطأ قاعدة بيانات، راجع السجل من Cloudflare Workers Logs قبل توجيه نطاق مخصص إلى الموقع.

## متغيرات اختيارية

- `ZAI_BASE_URL` و`ZAI_API_KEY`: ميزات الذكاء الاصطناعي فقط؛ لا يحتاجهما تشغيل المحرر الأساسي.
- مفاتيح Pexels / Pixabay / Freesound: بحث الوسائط والصوت فقط.
- لا تضبط `TEAG3_ACCOUNTS_ENABLED=true` في النشر العام؛ الإصدار العام مصمم للعمل دون إنشاء حساب.

## ملاحظات تشغيلية

- اترك OpenNext كما هو في الإطلاق الأول؛ لا تنقل التطبيق إلى vinext ضمن خطوة النشر.
- إذا فشل اتصال PostgreSQL داخل Cloudflare رغم صحة بيانات الاتصال، افحص Worker Logs أولاً. تقرير قابلية النقل في `research/CLOUDFLARE-WORKERS-PORTABILITY.md` يوثّق اختبار TLS في بيئة `wrangler dev` وخيار Cloudflare Hyperdrive كمسار احتياطي.
- لا يعتبر اكتمال رفع Worker وحده تحققاً من الموقع؛ يجب أن ينجح `/api/health` بعد إضافة `DATABASE_URL`.
