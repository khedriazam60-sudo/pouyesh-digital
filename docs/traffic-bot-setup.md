# راه‌اندازی ربات انتشار بله پویش

## آنچه پیاده‌سازی شده است
- `pouyesh-traffic.js`: شمارش بازدید صفحه و کلیک تماس، بدون ذخیره IP یا شناسه شخصی.
- `traffic-admin.html`: داشبورد آمار مدیر با ورود Supabase Auth.
- Edge Function با نام `pouyesh-traffic`: ثبت رویداد و ارائه آمار فقط به مدیر ثبت‌شده در `pouyesh_admins`.
- Edge Function با نام `pouyesh-bale-publisher`: ارسال اطلاعیه‌های تأییدشده به کانال بله.
- جدول `pouyesh_bale_outbox` و trigger: قرار دادن اطلاعیه‌های جدیدِ فعال و تأییدشده در صف انتشار.
- GitHub Actions هر ۳۰ دقیقه صف انتشار را بررسی می‌کند.

## تکمیل اتصال بله
1. در پیام‌رسان بله با `@botfather` یک بازو بسازید و توکن را دریافت کنید.
2. بازو را به کانال `@cafenetpouyesh` اضافه و مدیر کنید تا اجازه ارسال پیام داشته باشد.
3. در Supabase Dashboard > Project > Edge Functions > Secrets این دو secret را ثبت کنید:
   - `BALE_BOT_TOKEN`: توکن بازو
   - `POUYESH_PUBLISHER_SECRET`: یک رشته تصادفی قوی حداقل ۳۲ بایتی
4. همان مقدار `POUYESH_PUBLISHER_SECRET` را در GitHub > Settings > Secrets and variables > Actions > New repository secret با همین نام ثبت کنید.
5. در GitHub > Actions، workflow با نام POUYESH Bale Publisher را اجرا کنید. پس از تأیید دسترسی بازو به کانال، پیام‌های جدیدِ تأییدشده به‌صورت خودکار منتشر می‌شوند.

توکن بازو را در کد، issue یا پیام عمومی قرار ندهید. تا پیش از افزودن secrets و مدیر کردن بازو در کانال، انتشار عمداً غیرفعال می‌ماند.
