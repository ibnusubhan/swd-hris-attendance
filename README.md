# 👥 Internal HRIS & Selfie Attendance System

Aplikasi web internal untuk manajemen kehadiran berbasis foto selfie dan pengelolaan data karyawan dengan aturan shift serta zona waktu `Asia/Jakarta` (WIB).

---

## ✨ Fitur Utama

* **📸 Selfie Attendance & Verification**
  * Pencatatan kehadiran karyawan melalui kamera/foto selfie dengan penyimpanan terstruktur.
* **⏰ Shift & `Asia/Jakarta` Grace-Period Logic**
  * Perhitungan waktu kerja, toleransi keterlambatan (*grace period*), dan jam minimum sesuai jadwal shift serta zona waktu `Asia/Jakarta`.
* **👤 Employee & Employment Type Management**
  * Pengelolaan data karyawan lintas status kepegawaian (PKWT, Magang, Yayasan) serta rekapitulasi kehadiran.
* **🔒 HTTPS / SSL Deployment**
  * Dikonfigurasi agar berjalan aman di atas koneksi HTTPS/SSL untuk melindungi data akses dan sesi pengguna.

---

## 🛠️ Tech Stack

* **Backend:** Node.js, Express.js
* **Database:** PostgreSQL
* **Frontend:** HTML5, CSS3, JavaScript
* **Security & Hosting:** HTTPS/SSL, Local/Internal Server

---

## 🚀 Cara Menjalankan di Lokal

### 1. Clone Repositori
```bash
git clone [https://github.com/ibnusubhan/NAMA_REPO_HRIS.git](https://github.com/ibnusubhan/NAMA_REPO_HRIS.git)
cd NAMA_REPO_HRIS



2. Install Dependensi
Bash
npm install
3. Konfigurasi Environment (.env)
Siapkan file .env secara lokal untuk koneksi database PostgreSQL, port aplikasi, dan session secret (pastikan .env tetap berada di .gitignore).

4. Jalankan Aplikasi
Bash
npm start