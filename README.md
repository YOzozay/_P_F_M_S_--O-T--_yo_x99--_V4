# OT & การเงิน — เฟส 1

มีแล้ว: Google Login, รายรับจ่ายสมุดส่วนตัว (เพิ่ม/แก้/ลบ, หมวดหมู่, กรองเดือนและหมวด, สรุปยอด)
ยังไม่มี: OT, ผ่อนชำระ, หน้าแชร์ (ตารางใน DB พร้อมแล้ว)

## ติดตั้ง
1. สร้างโปรเจกต์ Supabase ใหม่ แล้วรัน `supabase/migrations/0001_init.sql` ใน SQL Editor
   (ถ้าเคยรัน schema.sql ไปแล้ว ไม่ต้องรันซ้ำ)
2. Google Cloud Console: สร้าง OAuth Client (Web application)
   - Authorized redirect URI = callback URL ที่หน้า Google provider ของ Supabase แสดง
3. Supabase > Authentication
   - เปิด Google provider (ใส่ Client ID / Secret) และปิด Email provider
   - URL Configuration: ตั้ง Site URL และเพิ่ม Redirect URL `http://localhost:5173`
4. รัน
   ```bash
   cp .env.example .env.local   # ใส่ URL และ anon/publishable key
   npm ci
   npm run dev
   ```
5. `npm test` (ต้องใช้ Node 22.6+) และ `npm run build`

## Deploy (Cloudflare Pages)
Build command `npm run build`, output `dist`, ตั้ง env `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`
แล้วเพิ่ม URL ของเว็บใน Redirect URLs ของ Supabase
