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

تم إنشاء اتصال المستودع من حساب Cloudflare عبر GitHub Integration. لا يحتاج هذا المسار إلى إضافة `CLOUDFLARE_API_TOKEN` أو `CLOUDFLARE_ACCOUNT_ID` كأسرار في GitHub.

## 3. النشر بعد نجاح الاختبارات

فرع Cloudflare الإنتاجي هو `production`. يستمع Cloudflare Workers Builds إلى هذا الفرع فقط. سير العمل `.github/workflows/deploy-cloudflare.yml` ينسخ commit من `main` إلى `production` بعد نجاح CI الكامل على `main` (بما في ذلك اختبارات المتصفح)، ويتأكد أولاً أن commit المختبر ما زال أحدث commit على `main`. بعد ذلك يبني Cloudflare Workers Builds التطبيق وينشر Worker تلقائياً.

بهذا لا تنشر طلبات السحب ولا أي commit لم يجتز CI. لا تُخزّن أسرار Cloudflare في GitHub Actions.

## 4. ربط قاعدة البيانات بالـWorker

بعد أول نشر، أضف سرّ قاعدة البيانات من جهازك باستخدام Wrangler:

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
