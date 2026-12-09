# OT & การเงิน

เว็บแอปบันทึก **OT + รายรับจ่าย + ผ่อนชำระ + แชร์สมุดบัญชี** (เชื่อมต่อตรง Supabase Postgres + Google OAuth + RLS)

## ฟีเจอร์หลัก (Phase 1–6+)
- **ภาพรวม (Dashboard) & รายรับจ่ายอัตโนมัติ**: ดึงเงินเดือน+OT สุทธิประจำรอบเข้าสมุดส่วนตัวอัตโนมัติ, แสดงยอดติดลบ (`−฿...`) และป้าย **"ต้องหาเพิ่ม"** เมื่อรายจ่าย+ค่างวดเกินรายรับ, สัดส่วนหมวดจ่ายสูงสุด, ยอด OT รอบปัจจุบัน, งวด/บิลค้างและใกล้ครบกำหนด (พร้อมปุ่มกดจ่ายได้ทันที) และโหมดซ่อนตัวเลข (`****`)
- **รายรับจ่าย & แชร์สมุด**: สร้างสมุดส่วนตัว/สมุดแชร์หลายเล่ม, หมวดหมู่, กรองเดือน/หมวด, เชิญเพื่อนด้วย Gmail (`Owner` / `Editor` / `Viewer`) ผ่านลิงก์ `/invite/:id` และแสดงผู้บันทึกรายการในสมุดแชร์ (เงินเดือน/OT/ค่างวดส่วนตัวจะไม่ปะปนในสมุดแชร์)
- **OT & ตั้งค่าเงินเดือน/สวัสดิการ**: ตั้งค่าเงินเดือน, ตัวหารวัน, ชม./วัน, วันตัดรอบ (เช่น `20` = รอบ `21–20`), ตัวคูณ `1.5x / 1x / 3x`, ประวัติปรับเงินเดือน, ปุ่มกดด่วนวันทำงานปกติ, บันทึกชั่วโมงตรงหรือเวลา `24` ชม., แยกกะวันหยุด >8 ชม., รวมค่าอาหาร Normal + น้ำมัน + อาหาร OT, สรุปรายรับ–รายหัก และ export CSV
- **ผ่อน & บิลประจำ**:
  - **แบบมีกำหนดงวด:** สร้างแผนผ่อน (`1–600` งวด, กรอกยอดรวมหรือค่างวดต่อเดือน, รองรับระบุงวดจ่ายแล้วแบบย้อนหลัง, เศษสตางค์ลงงวดสุดท้าย), รองรับแผนปรับค่างวดตาม `MRR` + เงินต้นคงเหลือ
  - **แบบไม่มีกำหนด (บ้าน / บิลประจำ):** สำหรับค่างวดบ้านที่ไม่ทราบงวดแรกหรือบิลรายเดือนทุกประเภท (ค่าเน็ต ค่าไฟ ค่าน้ำ ค่าส่วนกลาง), ใส่/เว้น MRR ได้, แก้ยอดจริงตอนกดจ่ายได้, เตือนค้าง/ใกล้ครบ 7 วัน, กดจ่ายลงสมุดหรือมาร์คนอกสมุด
- **สำรองข้อมูล & PWA**: ดาวน์โหลดข้อมูลทั้งหมดเป็น JSON หรือ CSV (รายรับจ่าย, OT, ตารางผ่อน, บิลประจำ) และติดตั้งลงหน้าจอมือถือ/เดสก์ท็อปได้ผ่าน `manifest.webmanifest`

## ติดตั้งและรันบนเครื่อง
1. สร้างโปรเจกต์ Supabase (Postgres) แล้วรัน migration เรียงลำดับใน `supabase/migrations/0001_init.sql` ถึง `0013_pay_recurring_custom_amount.sql`
   ตรวจสอบว่า RLS เปิดครบทุกตารางด้วย:
   ```sql
   select tablename, rowsecurity from pg_tables where schemaname = 'public' order by tablename;
   ```
2. Google Cloud Console (`Google Auth Platform`):
   - สร้าง OAuth Client (`Web application`)
   - Authorized JavaScript origins: `http://localhost:5173` (และโดเมนจริงเมื่อขึ้น production)
   - Authorized redirect URIs: callback URL จาก Supabase > Authentication > Providers > Google
3. Supabase > Authentication:
   - เปิด **Google provider** (ใส่ Client ID / Secret) และ **ปิด Email provider** (ระบบคำเชิญอ้างอิงอีเมลที่ Google ยืนยัน)
   - URL Configuration: ตั้ง Site URL และ Redirect URLs เป็น `http://localhost:5173`
4. รันบนเครื่อง:
   ```bash
   cp .env.example .env.local   # ใส่ VITE_SUPABASE_URL และ VITE_SUPABASE_ANON_KEY (publishable key)
   npm ci
   npm run dev
   ```
5. ทดสอบและ build:
   ```bash
   npm test
   npm run build
   ```

## Deploy ขึ้น Cloudflare Pages
1. เชื่อมต่อ **private GitHub repo** เข้ากับ **Cloudflare Pages**
2. ตั้งค่า Build:
   - Framework preset: `Vite` (หรือ None)
   - Build command: `npm run build`
   - Build output directory: `dist`
3. ตั้ง **Environment variables** (Production และ Preview ถ้าต้องการ):
   - `VITE_SUPABASE_URL`: URL ของโปรเจกต์ Supabase
   - `VITE_SUPABASE_ANON_KEY`: publishable key (`sb_publishable_...`) — **ห้าม** ใส่ `service_role` / secret key ใน frontend เด็ดขาด
4. ไฟล์ `public/_redirects` (`/* /index.html 200`) จะถูกคัดลอกเข้า `dist/_redirects` เพื่อรองรับลิงก์คำเชิญ `/invite/:id` บน Cloudflare Pages โดยไม่เกิด 404
5. หลัง deploy ได้ URL เช่น `https://<your-site>.pages.dev`:
   - นำ `https://<your-site>.pages.dev` ไปเพิ่มใน **Authorized JavaScript origins** ของ Google OAuth Client
   - นำ `https://<your-site>.pages.dev` ไปตั้งใน **Site URL** และ **Redirect URLs** ของ Supabase Authentication > URL Configuration

> **หมายเหตุสำคัญ (Supabase Free Plan)**: พื้นที่ฐานข้อมูลฟรี 500 MB ไม่มี backup อัตโนมัติ และโปรเจกต์จะหยุดชั่วคราวหากไม่มีการใช้งานครบ 7 วัน แนะนำให้กดดาวน์โหลดไฟล์สำรอง (JSON / CSV) ในหน้า **ตั้งค่า & แชร์** เป็นประจำครับ

## Telegram Bot (Phase 6 — บันทึกผ่านแชต)
1. สร้างบอทจาก `@BotFather` บน Telegram เพื่อรับ `Bot Token`
2. ตั้ง Secret บน Supabase Edge Function (`telegram-webhook`) ผ่าน Dashboard หรือ Supabase CLI (**ห้าม** ใส่ในโค้ด/Git):
   - `TELEGRAM_BOT_TOKEN`: token จาก `@BotFather`
   - `TELEGRAM_WEBHOOK_SECRET`: ข้อความสุ่มยาวสำหรับตรวจ header `X-Telegram-Bot-Api-Secret-Token`
   *(ตัวแปร `SUPABASE_URL` และ `SUPABASE_SERVICE_ROLE_KEY` ถูกฉีดเข้า Edge Runtime ฝั่งเซิร์ฟเวอร์อัตโนมัติ ห้ามนำ `service_role` ไปใส่ฝั่งเว็บ)*
3. ลงทะเบียน Webhook กับ Telegram (แทนค่า `<PROJECT_REF>`, `<BOT_TOKEN>`, `<WEBHOOK_SECRET>`):
   ```bash
   curl -X POST "https://api.telegram.org/bot<BOT_TOKEN>/setWebhook" \
     -H "Content-Type: application/json" \
     -d '{"url":"https://<PROJECT_REF>.supabase.co/functions/v1/telegram-webhook","secret_token":"<WEBHOOK_SECRET>"}'
   ```
4. เปิดหน้าเว็บ **ตั้งค่า & แชร์** → กด **สร้างรหัสเชื่อมต่อ 6 หลัก** แล้วส่ง `/link <รหัส>` ให้บอทใน Telegram (รองรับรายรับจ่าย, OT, `จ่ายงวด <ชื่อแผน>`, และ `จ่ายบิล <ชื่อบิล> [ยอด]`)
5. **ความเป็นส่วนตัว & ข้อควรระวัง LINE**: ข้อความผ่านบอท Telegram วิ่งผ่านเซิร์ฟเวอร์ของ Telegram (ไม่ได้เข้ารหัส end-to-end) และหากจะต่อยอด LINE Messaging API ในอนาคต ควรตรวจสอบประกาศเปลี่ยนแปลง Reply API ของ LINE (ตามข้อมูลรองที่มีกำหนด 1 ก.พ. 2027) กับเอกสารทางการของ LINE ก่อนพัฒนา adapter

