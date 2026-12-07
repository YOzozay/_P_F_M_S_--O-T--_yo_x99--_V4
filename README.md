# OT & การเงิน

เว็บแอปบันทึก **OT + รายรับจ่าย + ผ่อนชำระ + แชร์สมุดบัญชี** (เชื่อมต่อตรง Supabase Postgres + Google OAuth + RLS)

## ฟีเจอร์หลัก (Phase 1–5)
- **ภาพรวม (Dashboard)**: รายรับ–รายจ่ายคงเหลือประจำเดือน, สัดส่วนหมวดจ่ายสูงสุด, ยอด OT รอบปัจจุบัน, งวดผ่อนชำระค้าง/ใกล้ครบกำหนด (พร้อมปุ่มกดจ่ายได้ทันที) และโหมดซ่อนตัวเลข (`****`)
- **รายรับจ่าย & แชร์สมุด**: สร้างสมุดส่วนตัว/สมุดแชร์หลายเล่ม, หมวดหมู่, กรองเดือน/หมวด, เชิญเพื่อนด้วย Gmail (`Owner` / `Editor` / `Viewer`) ผ่านลิงก์ `/invite/:id` และแสดงผู้บันทึกรายการในสมุดแชร์
- **OT & ตั้งค่าเงินเดือน/สวัสดิการ**: ตั้งค่าเงินเดือน, ตัวหารวัน, ชม./วัน, วันตัดรอบ (เช่น `20` = รอบ `21–20`), ตัวคูณ `1.5x / 1x / 3x`, ประวัติปรับเงินเดือน, ปุ่มกดด่วนวันทำงานปกติ, บันทึกชั่วโมงตรงหรือเวลา `24` ชม., แยกกะวันหยุด >8 ชม., รวมค่าอาหาร Normal + น้ำมัน + อาหาร OT, สรุปรายรับ–รายหัก และ export CSV
- **ผ่อนชำระ**: สร้างแผนผ่อน (`1–600` งวด, เศษสตางค์ลงงวดสุดท้ายอัตโนมัติ), เตือนค้าง/ใกล้ครบ 7 วัน, กดจ่ายงวดลงบัญชีรายจ่ายของสมุดที่เลือก
- **สำรองข้อมูล & PWA**: ดาวน์โหลดข้อมูลทั้งหมดเป็น JSON หรือ CSV (ทุกสมุด/ทุกเดือน) และติดตั้งลงหน้าจอมือถือ/เดสก์ท็อปได้ผ่าน `manifest.webmanifest`

## ติดตั้งและรันบนเครื่อง
1. สร้างโปรเจกต์ Supabase (Postgres) แล้วรัน migration เรียงลำดับใน `supabase/migrations/0001_init.sql` ถึง `0007_ot_meal_allowance.sql`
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
