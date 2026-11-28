OBSESSKIN — ویب سائٹ لائیو کرنے کا طریقہ (Supabase + GitHub + Netlify)
=====================================================================

اس فولڈر میں کیا ہے:
- index.html .................. پوری ویب سائٹ (ڈیزائن بالکل ویسا ہی ہے)
- netlify/functions/ .......... بیک اینڈ (آرڈر، ریویو، ایڈمن، ٹریکنگ، ویب سائٹ کا ڈیٹا)
- supabase/schema.sql ......... Supabase کا مکمل ڈیٹا بیس (ایک بار چلانا ہے)
- netlify.toml ................ Netlify کی سیٹنگ

اب سارا ڈیٹا Supabase میں محفوظ ہوتا ہے، براؤزر میں نہیں:
- ایڈمن جو بھی بدلے (پروڈکٹس، قیمتیں، اعلان، صفحات، مینو، SEO، تصاویر/ویڈیوز)، وہ ہر وزیٹر کو نظر آئے گا۔
- تصاویر اور ویڈیوز Supabase Storage (bucket: media) میں اپ لوڈ ہوتی ہیں۔
- کسٹمر کے آرڈر Supabase میں جاتے ہیں۔ ایڈمن ڈیش بورڈ میں ہر ڈیوائس سے سب آرڈر نظر آتے ہیں۔
- کسٹمر کسی بھی فون سے Tracking ID ڈال کر اپنا آرڈر چیک کر سکتا ہے۔

---------------------------------------------------------------------
مرحلہ 1 — Supabase
---------------------------------------------------------------------
1. supabase.com پر "Sign in with GitHub" سے اکاؤنٹ بنائیں۔
2. New project بنائیں (Region: Singapore یا Mumbai بہتر ہے)۔
3. بائیں طرف SQL Editor → New query → فائل supabase/schema.sql کا سارا متن پیسٹ کریں → Run۔
4. Authentication → Users → Add user → Create new user:
   اپنی ایڈمن ای میل اور پاس ورڈ لکھیں، "Auto Confirm User" پر ٹِک کریں۔
   (یہی ای میل/پاس ورڈ ویب سائٹ کے ADMIN LOGIN کا ہوگا۔)
5. SQL Editor میں یہ چلائیں (اپنی ای میل لکھ کر):
   insert into public.admin_users (user_id)
   select id from auth.users where email = 'آپ-کی-ایڈمن-ای-میل@gmail.com'
   on conflict do nothing;
6. Project Settings → API Keys سے یہ تین چیزیں کاپی کریں:
   - Project URL ........... (https://xxxx.supabase.co)
   - Publishable key ....... (sb_publishable_... یا anon key)
   - Secret key ............ (sb_secret_... یا service_role key)  ← یہ کسی کو نہ دکھائیں

---------------------------------------------------------------------
مرحلہ 2 — GitHub
---------------------------------------------------------------------
1. github.com پر نئی repository بنائیں (مثلاً obsesskin-website)، Private رکھ سکتی ہیں۔
2. "uploading an existing file" پر کلک کریں اور اس فولڈر کی ساری چیزیں (فولڈر کے اندر کی فائلیں،
   netlify اور supabase فولڈر سمیت) drag کر دیں → Commit changes۔

---------------------------------------------------------------------
مرحلہ 3 — Netlify
---------------------------------------------------------------------
1. netlify.com پر "Sign up with GitHub"۔
2. Add new site → Import an existing project → GitHub → اپنی repository چنیں۔
3. Build command خالی، Publish directory: .  ، Functions directory: netlify/functions
4. Deploy سے پہلے (یا بعد میں Site configuration → Environment variables میں) یہ تین variables ڈالیں:
   SUPABASE_URL                = Project URL
   SUPABASE_PUBLISHABLE_KEY    = Publishable key
   SUPABASE_SERVICE_ROLE_KEY   = Secret key
5. Deploys → Trigger deploy → Deploy site۔

---------------------------------------------------------------------
چیک کریں
---------------------------------------------------------------------
- ویب سائٹ کھولیں → مینو → ADMIN LOGIN → ایڈمن ای میل/پاس ورڈ۔
- اعلان (announcement) بدلیں → دوسرے فون پر ویب سائٹ کھولیں → نیا اعلان نظر آنا چاہیے۔
- ایک ٹیسٹ آرڈر دیں → ایڈمن ڈیش بورڈ → Orders میں نظر آنا چاہیے۔

حفاظت:
- Secret key صرف Netlify Environment variables میں ڈالیں — index.html، GitHub یا چیٹ میں کبھی نہیں۔
- Netlify پر صرف drag-and-drop سے upload نہ کریں؛ GitHub سے جوڑیں ورنہ functions نہیں چلیں گے۔

---------------------------------------------------------------------
مرحلہ 4 — ای میل نوٹیفکیشن (Gmail سے)
---------------------------------------------------------------------
- نیا آرڈر آئے تو آرڈر کی پوری تفصیل ایڈمن کی Gmail پر آئے گی۔
- کسٹمر نے ای میل دی ہو تو اسے آرڈر کنفرمیشن ملے گی۔
- ایڈمن اسٹیٹس، پیمنٹ، ڈسپیچ یا لوکیشن بدلے تو کسٹمر کو اپڈیٹ کی ای میل جائے گی۔

سیٹ اپ:
1. جس Gmail سے ای میل بھیجنی ہیں اس میں لاگ اِن کر کے myaccount.google.com → Security →
   "2-Step Verification" آن کریں۔
2. پھر myaccount.google.com/apppasswords کھولیں → نام لکھیں "OBSESSKIN" → Create۔
   16 حروف کا App Password ملے گا (یہ آپ کا اصل Gmail پاس ورڈ نہیں ہے)۔
3. Netlify → Site configuration → Environment variables میں ڈالیں:
   GMAIL_USER          = وہ Gmail ایڈریس
   GMAIL_APP_PASSWORD  = 16 حروف والا App Password
4. Trigger deploy کریں۔
5. ایڈمن ڈیش بورڈ → Email & Security میں "Admin notification Gmail" وہ ای میل لکھیں جس پر نئے آرڈر
   کی اطلاع چاہیے → Save Email Settings۔

نوٹ: Gmail سے روزانہ تقریباً 500 ای میلز تک بھیجی جا سکتی ہیں۔
