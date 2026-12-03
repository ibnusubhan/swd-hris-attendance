const express = require('express');
const cors = require('cors');
const path = require('path');
const nunjucks = require('nunjucks');
require('dotenv').config();

const pool = require('./db');
const app = express();
const PORT = process.env.PORT || 5050;

// >>> [PERBAIKAN BLOK 1: TRUST PROXY, COOKIE SESSION & CORS]
app.set('trust proxy', 1);

const env = nunjucks.configure(path.join(__dirname, 'templates'), {
    autoescape: true,
    express: app,
    noCache: true
});

env.addGlobal('url_for', function (routeName, params) {
    if (routeName === 'static') {
        const filename = params && params.filename ? String(params.filename).replace(/^\/+/, '') : '';
        return '/' + filename;
    }
    return '#';
});

let sessionMiddleware = null;
try {
    const session = require('express-session');
    sessionMiddleware = session({
        name: 'swd_hris_sid',
        secret: process.env.SESSION_SECRET || 'hris-sangwan-secret-2026',
        resave: false,
        saveUninitialized: false,
        proxy: true,
        cookie: {
            path: '/',
            httpOnly: true,
            sameSite: 'lax',
            secure: process.env.COOKIE_SECURE === 'true',
            maxAge: 1000 * 60 * 60 * 12
        }
    });
} catch (_) {
    const memorySessions = new Map();
    sessionMiddleware = (req, res, next) => {
        const rawCookie = String(req.headers.cookie || '');
        const match = /(?:^|;\s*)swd_hris_sid=([^;]+)/.exec(rawCookie);
        let sid = match ? decodeURIComponent(match[1]) : '';

        if (!sid || !memorySessions.has(sid)) {
            sid = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
            memorySessions.set(sid, {});
            res.setHeader('Set-Cookie', `swd_hris_sid=${encodeURIComponent(sid)}; Path=/; HttpOnly; SameSite=Lax`);
        }

        req.session = memorySessions.get(sid);
        req.session.save = (cb) => {
            memorySessions.set(sid, req.session);
            if (typeof cb === 'function') cb();
        };
        req.session.destroy = (cb) => {
            memorySessions.set(sid, {});
            if (typeof cb === 'function') cb();
        };
        next();
    };
}

app.use(cors({
    origin: true,
    credentials: true
}));
// <<< [AKHIR PERBAIKAN BLOK 1: TRUST PROXY, COOKIE SESSION & CORS]

app.use(express.json({ limit: '25mb' }));
app.use(express.urlencoded({ extended: true, limit: '25mb' }));
app.use(sessionMiddleware);

// >>> [PERBAIKAN BLOK 2: SINKRONISASI USER LOGIN PER-REQUEST & NUNJUCKS]
app.use((req, res, next) => {
    const activeUser = req.session && req.session.user ? req.session.user : null;
    req.user = activeUser;
    res.locals.currentUser = activeUser;
    next();
});

env.addGlobal('session', {
    get: function (key, defaultVal) {
        const u = (this && this.ctx && this.ctx.currentUser) || null;

        if (!u) {
            if (key === 'role' || key === 'user_role') return 'Guest';
            if (key === 'user_nama' || key === 'nama_lengkap') return 'Tamu';
            return defaultVal !== undefined ? defaultVal : null;
        }

        if (key === 'role' || key === 'user_role') return u.role || 'Karyawan';
        if (key === 'user_nama' || key === 'nama_lengkap') return u.nama_lengkap || u.username || 'User';
        if (key === 'username') return u.username || '';
        if (key === 'nik') return u.nik || '';
        if (key === 'departemen') return u.departemen || '';
        if (key === 'user_id' || key === 'id') return u.id || null;

        return u[key] !== undefined ? u[key] : (defaultVal !== undefined ? defaultVal : null);
    }
});
// <<< [AKHIR PERBAIKAN BLOK 2: SINKRONISASI USER LOGIN PER-REQUEST & NUNJUCKS]

// >>> [BLOK PROTEKSI ROUTE & ROLE MIDDLEWARE]
function normalizeRole(roleVal) {
    const r = String(roleVal || '').trim().toLowerCase();
    if (!r) return '';
    if (r.includes('superadmin') || r.includes('super admin')) return 'superadmin';
    if (r.includes('direktur') || r.includes('director')) return 'direktur';
    if (r.includes('manager') || r.includes('manajer')) return 'manager';
    if (r.includes('hrd')) return 'hrd';
    if (r.includes('supervisor') || r.includes('spv')) return 'supervisor';
    if (r.includes('admin')) return 'admin';
    if (r.includes('karyawan') || r.includes('employee')) return 'karyawan';
    if (r.includes('operator')) return 'operator';
    if (r.includes('staff') || r.includes('staf')) return 'staff';
    if (r === 'user') return 'user';
    return r;
}

function getActiveSessionUser(req) {
    const s = req.session;
    if (s) {
        const candidate = s.user || s.userInfo || s.authUser || s.currentUser || null;
        if (candidate && typeof candidate === 'object') {
            return candidate;
        }
        if (s.user_role || s.role || s.user_nama || s.username) {
            return {
                id: s.user_id || s.id || null,
                username: s.username || '',
                nama_lengkap: s.user_nama || s.nama_lengkap || s.nama || '',
                role: s.user_role || s.role || ''
            };
        }
    }
    return req.user || null;
}

function isApiRequest(req) {
    return req.path.startsWith('/api/') || (req.headers.accept || '').includes('application/json');
}

function getFallbackHomeByRole(roleVal) {
    const r = normalizeRole(roleVal);
    if (['karyawan', 'operator', 'staff', 'user', ''].includes(r)) {
        return { href: '/absensi-karyawan', label: 'Kembali ke Portal Karyawan' };
    }
    return { href: '/dashboard', label: 'Kembali ke Dashboard' };
}

function renderForbidden(req, res, message) {
    if (isApiRequest(req)) {
        return res.status(403).json({ success: false, message });
    }
    const activeUser = req.currentUser || getActiveSessionUser(req);
    const roleStr = (activeUser && (activeUser.role || activeUser.user_role)) || '';
    const home = getFallbackHomeByRole(roleStr);

    return res.status(403).send(`
        <!DOCTYPE html>
        <html lang="id">
        <head>
            <meta charset="UTF-8">
            <title>403 - Akses Ditolak</title>
            <link href="https://cdn.jsdelivr.net/npm/bootstrap@5.3.0/dist/css/bootstrap.min.css" rel="stylesheet">
        </head>
        <body class="bg-light d-flex align-items-center justify-content-center" style="min-height:100vh;">
            <div class="card shadow-sm border-0 p-4 rounded-4" style="max-width:460px;">
                <h5 class="fw-bold text-danger mb-2">403 - Akses Ditolak</h5>
                <p class="text-muted small mb-3">${message}</p>
                <a href="${home.href}" class="btn btn-primary btn-sm fw-semibold">${home.label}</a>
            </div>
        </body>
        </html>
    `);
}

function requireLogin(req, res, next) {
    const user = getActiveSessionUser(req);
    if (!user) {
        if (isApiRequest(req)) {
            return res.status(401).json({ success: false, message: 'Sesi berakhir atau belum login.' });
        }
        return res.redirect('/login');
    }
    req.currentUser = user;
    req.user = user;
    return next();
}

function requireRoles(...allowedRoles) {
    const allowedSet = new Set(allowedRoles.map((role) => normalizeRole(role)));
    return (req, res, next) => {
        const user = req.currentUser || getActiveSessionUser(req);
        if (!user) {
            if (isApiRequest(req)) {
                return res.status(401).json({ success: false, message: 'Belum login.' });
            }
            return res.redirect('/login');
        }

        const userRole = normalizeRole(user.role || user.user_role);
        if (!allowedSet.has(userRole)) {
            return renderForbidden(
                req,
                res,
                `Akses ditolak untuk role "${user.role || 'tidak dikenal'}".`
            );
        }

        req.currentUser = user;
        req.user = user;
        return next();
    };
}

function getSessionRole(req) {
    const u = getActiveSessionUser(req);
    return normalizeRole((u && (u.role || u.user_role)) || '');
}

function canInputOrManageKpi(req) {
    const role = getSessionRole(req);
    return role === 'hrd' || role === 'superadmin' || role === 'admin';
}
// <<< [AKHIR BLOK PROTEKSI ROUTE & ROLE MIDDLEWARE]

app.use(express.static(path.join(__dirname, 'static')));
app.use(express.static(path.join(__dirname, 'templates')));

// === AUTO-MIGRASI KOLOM BIODATA LENGKAP PADA TABEL KARYAWAN ===
let karyawanBiodataReadyPromise = null;

async function ensureKaryawanBiodataColumns() {
    if (karyawanBiodataReadyPromise) {
        return karyawanBiodataReadyPromise;
    }

    karyawanBiodataReadyPromise = (async () => {
        const ddl = `
            ALTER TABLE karyawan
                ADD COLUMN IF NOT EXISTS username VARCHAR(100),
                ADD COLUMN IF NOT EXISTS password VARCHAR(255) DEFAULT 'sangwan2027',
                ADD COLUMN IF NOT EXISTS nip VARCHAR(50),
                ADD COLUMN IF NOT EXISTS nik_ktp VARCHAR(32),
                ADD COLUMN IF NOT EXISTS tempat_lahir VARCHAR(100),
                ADD COLUMN IF NOT EXISTS tanggal_lahir DATE,
                ADD COLUMN IF NOT EXISTS agama VARCHAR(30),
                ADD COLUMN IF NOT EXISTS status_pernikahan VARCHAR(40),
                ADD COLUMN IF NOT EXISTS pendidikan_terakhir VARCHAR(50),
                ADD COLUMN IF NOT EXISTS golongan_darah VARCHAR(10),
                ADD COLUMN IF NOT EXISTS no_hp VARCHAR(30),
                ADD COLUMN IF NOT EXISTS email VARCHAR(120),
                ADD COLUMN IF NOT EXISTS alamat_ktp TEXT,
                ADD COLUMN IF NOT EXISTS alamat_domisili TEXT,
                ADD COLUMN IF NOT EXISTS departemen VARCHAR(100),
                ADD COLUMN IF NOT EXISTS tgl_habis_kontrak DATE,
                ADD COLUMN IF NOT EXISTS no_bpjs_kesehatan VARCHAR(50),
                ADD COLUMN IF NOT EXISTS no_bpjs_ketenagakerjaan VARCHAR(50),
                ADD COLUMN IF NOT EXISTS no_npwp VARCHAR(50),
                ADD COLUMN IF NOT EXISTS nama_bank VARCHAR(60),
                ADD COLUMN IF NOT EXISTS no_rekening VARCHAR(60),
                ADD COLUMN IF NOT EXISTS kontak_darurat_nama VARCHAR(100),
                ADD COLUMN IF NOT EXISTS kontak_darurat_hp VARCHAR(30),
                ADD COLUMN IF NOT EXISTS foto_profil TEXT,
                ADD COLUMN IF NOT EXISTS status_karyawan VARCHAR(30) DEFAULT 'PKWT';
        `;
        try {
            await pool.query(ddl);
            await pool.query(`ALTER TABLE karyawan ALTER COLUMN password SET DEFAULT 'sangwan2027'`);
        } catch (err) {
            karyawanBiodataReadyPromise = null;
            console.error('Warning ensureKaryawanBiodataColumns:', err.message);
        }
    })();

    return karyawanBiodataReadyPromise;
}
ensureKaryawanBiodataColumns();

function buildKaryawanPayload(b = {}) {
    const cleanNama = String(b.nama_lengkap || b.nama || '').trim();
    if (!cleanNama) return null;

    const rawUsername = String(b.username || '').trim();
    const emailPrefix = String(b.email || '').split('@')[0].trim();
    const nikVal = String(b.nik || '').trim();
    const nipVal = String(b.nip || '').trim();
    const namaSlug = cleanNama
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '.')
        .replace(/^\.+|\.+$/g, '');

    const finalUsername = (rawUsername || emailPrefix || nikVal || nipVal || namaSlug || `emp_${Date.now()}`).toLowerCase();
    const finalPassword = String(b.password || '').trim() || 'sangwan2027';

    const rawStatus = String(b.status_karyawan || b.status_kepegawaian || b.status || 'PKWT')
        .trim()
        .toUpperCase() || 'PKWT';

    const cutiVal = parseInt(b.jatah_cuti, 10);
    const finalCuti = Number.isNaN(cutiVal) ? 12 : cutiVal;

    const cleanDate = (val) => {
        const s = String(val || '').trim();
        if (!s || s === '-' || s.toLowerCase() === 'null') return null;
        return s;
    };

    return {
        finalUsername,
        finalPassword,
        nikVal: nikVal || null,
        nipVal: nipVal || null,
        nikKtp: String(b.nik_ktp || '').trim() || null,
        cleanNama,
        jenisKelamin: String(b.jenis_kelamin || b.jk || 'Laki-laki').trim() || 'Laki-laki',
        tempatLahir: String(b.tempat_lahir || '').trim() || null,
        tanggalLahir: cleanDate(b.tanggal_lahir),
        agama: String(b.agama || '').trim() || null,
        statusPernikahan: String(b.status_pernikahan || '').trim() || null,
        pendidikanTerakhir: String(b.pendidikan_terakhir || '').trim() || null,
        golonganDarah: String(b.golongan_darah || '').trim() || null,
        noHp: String(b.no_hp || b.telepon || b.hp || '').trim() || null,
        email: String(b.email || '').trim() || null,
        alamatKtp: String(b.alamat_ktp || '').trim() || null,
        alamatDomisili: String(b.alamat_domisili || b.alamat || '').trim() || null,
        jabatan: String(b.jabatan || '').trim() || '-',
        departemen: String(b.departemen || b.dept || '').trim() || '-',
        rawStatus,
        tglDiterima: cleanDate(b.tgl_diterima || b.tanggal_diterima || b.tgl_masuk),
        tglHabisKontrak: cleanDate(b.tgl_habis_kontrak || b.tanggal_habis_kontrak),
        finalCuti,
        noBpjsKesehatan: String(b.no_bpjs_kesehatan || b.bpjs_kesehatan || '').trim() || null,
        noBpjsKetenagakerjaan: String(b.no_bpjs_ketenagakerjaan || b.bpjs_tk || b.bpjs_ketenagakerjaan || '').trim() || null,
        noNpwp: String(b.no_npwp || b.npwp || '').trim() || null,
        namaBank: String(b.nama_bank || b.bank || '').trim() || null,
        noRekening: String(b.no_rekening || b.rekening || '').trim() || null,
        kontakDaruratNama: String(b.kontak_darurat_nama || '').trim() || null,
        kontakDaruratHp: String(b.kontak_darurat_hp || '').trim() || null,
        fotoProfil: String(b.foto_profil || '').trim() || null
    };
}

async function insertKaryawanRecord(clientOrPool, b = {}) {
    const p = buildKaryawanPayload(b);
    if (!p) return null;

    const insertRes = await clientOrPool.query(
        `INSERT INTO karyawan (
            username, password, nik, nip, nik_ktp, nama_lengkap, jenis_kelamin,
            tempat_lahir, tanggal_lahir, agama, status_pernikahan, pendidikan_terakhir, golongan_darah,
            no_hp, email, alamat_ktp, alamat_domisili,
            jabatan, departemen, status_karyawan, status_kepegawaian,
            tgl_diterima, tgl_habis_kontrak, jatah_cuti,
            no_bpjs_kesehatan, no_bpjs_ketenagakerjaan, no_npwp,
            nama_bank, no_rekening, kontak_darurat_nama, kontak_darurat_hp,
            foto_profil, is_active
         )
         VALUES (
            $1, $2, $3, $4, $5, $6, $7,
            $8, $9::date, $10, $11, $12, $13,
            $14, $15, $16, $17,
            $18, $19, $20, $20,
            $21::date, $22::date, $23,
            $24, $25, $26,
            $27, $28, $29, $30,
            $31, true
         )
         RETURNING id, username, nik, nip, nama_lengkap, status_karyawan`,
        [
            p.finalUsername,
            p.finalPassword,
            p.nikVal,
            p.nipVal,
            p.nikKtp,
            p.cleanNama,
            p.jenisKelamin,
            p.tempatLahir,
            p.tanggalLahir,
            p.agama,
            p.statusPernikahan,
            p.pendidikanTerakhir,
            p.golonganDarah,
            p.noHp,
            p.email,
            p.alamatKtp,
            p.alamatDomisili,
            p.jabatan,
            p.departemen,
            p.rawStatus,
            p.tglDiterima,
            p.tglHabisKontrak,
            p.finalCuti,
            p.noBpjsKesehatan,
            p.noBpjsKetenagakerjaan,
            p.noNpwp,
            p.namaBank,
            p.noRekening,
            p.kontakDaruratNama,
            p.kontakDaruratHp,
            p.fotoProfil
        ]
    );

    return insertRes.rows[0] || null;
}

function parseDelimitedTextToRows(rawText) {
    const lines = String(rawText || '')
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);

    if (lines.length === 0) return [];

    const firstLine = lines[0];
    const commaCount = (firstLine.match(/,/g) || []).length;
    const semiCount = (firstLine.match(/;/g) || []).length;
    const tabCount = (firstLine.match(/\t/g) || []).length;

    let delimiter = ',';
    if (tabCount > commaCount && tabCount >= semiCount) delimiter = '\t';
    else if (semiCount > commaCount) delimiter = ';';

    const splitLine = (line) => {
        const out = [];
        let cur = '';
        let inQuotes = false;
        for (let i = 0; i < line.length; i++) {
            const ch = line[i];
            if (ch === '"') {
                if (inQuotes && line[i + 1] === '"') {
                    cur += '"';
                    i++;
                } else {
                    inQuotes = !inQuotes;
                }
            } else if (ch === delimiter && !inQuotes) {
                out.push(cur.trim());
                cur = '';
            } else {
                cur += ch;
            }
        }
        out.push(cur.trim());
        return out;
    };

    const headerCols = splitLine(lines[0]).map((h) =>
        h.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '')
    );

    const knownHeaders = new Set([
        'nama', 'nama_lengkap', 'nik', 'nip', 'nik_ktp', 'jenis_kelamin', 'jk',
        'tempat_lahir', 'tanggal_lahir', 'agama', 'status_pernikahan', 'pendidikan_terakhir',
        'golongan_darah', 'no_hp', 'telepon', 'hp', 'email', 'alamat_ktp', 'alamat_domisili',
        'alamat', 'jabatan', 'departemen', 'dept', 'status_karyawan', 'status_kepegawaian',
        'status', 'tgl_diterima', 'tanggal_diterima', 'tgl_masuk', 'tgl_habis_kontrak',
        'jatah_cuti', 'username', 'password', 'no_bpjs_kesehatan', 'bpjs_kesehatan',
        'no_bpjs_ketenagakerjaan', 'bpjs_tk', 'no_npwp', 'npwp', 'nama_bank', 'bank',
        'no_rekening', 'rekening', 'kontak_darurat_nama', 'kontak_darurat_hp'
    ]);

    const hasHeader = headerCols.some((c) => knownHeaders.has(c));
    const startIdx = hasHeader ? 1 : 0;
    const defaultOrder = [
        'nama_lengkap', 'nik', 'jabatan', 'departemen', 'status_karyawan',
        'jenis_kelamin', 'no_hp', 'email', 'tgl_diterima', 'tgl_habis_kontrak',
        'username', 'password'
    ];

    const rows = [];
    for (let i = startIdx; i < lines.length; i++) {
        const cols = splitLine(lines[i]);
        if (cols.every((c) => !c)) continue;
        const obj = {};
        cols.forEach((val, idx) => {
            const key = hasHeader ? (headerCols[idx] || `col_${idx}`) : (defaultOrder[idx] || `col_${idx}`);
            obj[key] = val;
        });
        rows.push(obj);
    }
    return rows;
}

async function handleBulkImportKaryawan(req, res) {
    const b = req.body || {};
    let rows = [];

    if (Array.isArray(b.rows)) {
        rows = b.rows;
    } else if (Array.isArray(b.items)) {
        rows = b.items;
    } else if (Array.isArray(b.data)) {
        rows = b.data;
    } else if (typeof b.csv_text === 'string' && b.csv_text.trim()) {
        rows = parseDelimitedTextToRows(b.csv_text);
    } else if (typeof b.raw_text === 'string' && b.raw_text.trim()) {
        rows = parseDelimitedTextToRows(b.raw_text);
    } else if (typeof b.text === 'string' && b.text.trim()) {
        rows = parseDelimitedTextToRows(b.text);
    }

    if (!Array.isArray(rows) || rows.length === 0) {
        return res.json({
            success: false,
            message: 'Tidak ada data karyawan yang bisa di-import. Pastikan minimal ada kolom nama_lengkap / nama.'
        });
    }

    await ensureKaryawanBiodataColumns();

    const client = await pool.connect();
    let insertedCount = 0;
    const skippedRows = [];
    const insertedList = [];

    try {
        await client.query('BEGIN');

        for (let i = 0; i < rows.length; i++) {
            const row = rows[i] || {};
            const namaCek = String(row.nama_lengkap || row.nama || '').trim();
            if (!namaCek) {
                skippedRows.push({ baris: i + 1, alasan: 'Nama lengkap kosong' });
                continue;
            }

            try {
                const saved = await insertKaryawanRecord(client, row);
                if (saved) {
                    insertedCount++;
                    insertedList.push(saved);
                } else {
                    skippedRows.push({ baris: i + 1, nama: namaCek, alasan: 'Data tidak valid' });
                }
            } catch (rowErr) {
                skippedRows.push({ baris: i + 1, nama: namaCek, alasan: rowErr.message });
            }
        }

        await client.query('COMMIT');

        return res.json({
            success: insertedCount > 0,
            inserted: insertedCount,
            skipped: skippedRows.length,
            skipped_detail: skippedRows,
            data: insertedList,
            message: insertedCount > 0
                ? `Berhasil import ${insertedCount} karyawan baru${skippedRows.length > 0 ? ` (${skippedRows.length} baris dilewati)` : ''}.`
                : 'Tidak ada karyawan baru yang berhasil disimpan.'
        });
    } catch (err) {
        await client.query('ROLLBACK');
        console.error('Error bulk import karyawan:', err.message);
        return res.status(500).json({ success: false, message: 'Gagal memproses import data karyawan.' });
    } finally {
        client.release();
    }
}

// === AUTO-MIGRASI TABEL SPKL LEMBUR ===
let spklSchemaReadyPromise = null;

async function ensureSpklSchema() {
    if (spklSchemaReadyPromise) {
        return spklSchemaReadyPromise;
    }

    spklSchemaReadyPromise = (async () => {
        try {
            await pool.query(`
                CREATE TABLE IF NOT EXISTS lembur_spkl (
                    id SERIAL PRIMARY KEY,
                    karyawan_id INTEGER NOT NULL REFERENCES karyawan(id) ON DELETE CASCADE,
                    tanggal DATE NOT NULL DEFAULT CURRENT_DATE,
                    hari_label VARCHAR(40),
                    bagian VARCHAR(100),
                    shift_label VARCHAR(60),
                    rencana_mulai VARCHAR(10),
                    rencana_selesai VARCHAR(10),
                    rencana_jumlah VARCHAR(30),
                    alasan_lembur TEXT NOT NULL DEFAULT '-',
                    aktual_mulai VARCHAR(10),
                    aktual_selesai VARCHAR(10),
                    aktual_jumlah VARCHAR(30),
                    keterangan TEXT DEFAULT '-',
                    status_lembur VARCHAR(20) DEFAULT 'Berjalan',
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                );
            `);
        } catch (err) {
            spklSchemaReadyPromise = null;
            console.error('Warning ensureSpklSchema:', err.message);
        }
    })();

    return spklSchemaReadyPromise;
}
ensureSpklSchema();

// >>> [PERBAIKAN BLOK 3: ROUTE LOGIN, SESSION, ME & DASHBOARD]
app.get(['/', '/login'], (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.render('login.html');
});

app.get('/logout', (req, res) => {
    if (req.session && typeof req.session.destroy === 'function') {
        return req.session.destroy(() => res.redirect('/login'));
    }
    if (req.session) req.session.user = null;
    return res.redirect('/login');
});

app.post('/api/session', (req, res) => {
    const u = (req.body && req.body.user) ? req.body.user : req.body;
    if (!u || (!u.username && !u.nama_lengkap && !u.nik)) {
        return res.json({ success: false, message: 'Data user session tidak valid.' });
    }

    const sessionUser = {
        id: u.id || null,
        nik: u.nik || '',
        username: u.username || u.nik || '',
        nama_lengkap: u.nama_lengkap || u.username || 'User',
        role: u.role || 'Karyawan',
        departemen: u.departemen || ''
    };

    req.session.user = sessionUser;

    if (typeof req.session.save === 'function') {
        return req.session.save((saveErr) => {
            if (saveErr) {
                console.error('Error simpan /api/session:', saveErr.message);
            }
            return res.json({ success: true, user: sessionUser });
        });
    }

    return res.json({ success: true, user: sessionUser });
});

app.get('/api/me', (req, res) => {
    res.set('Cache-Control', 'no-store');
    const activeUser = getActiveSessionUser(req);
    return res.json({
        success: Boolean(activeUser),
        user: activeUser
    });
});

app.post('/api/logout', (req, res) => {
    if (req.session && typeof req.session.destroy === 'function') {
        req.session.destroy(() => {
            res.json({ success: true, message: 'Logout berhasil.' });
        });
        return;
    }
    if (req.session) req.session.user = null;
    return res.json({ success: true, message: 'Logout berhasil.' });
});

app.post('/api/login', async (req, res) => {
    const usernameInput = String((req.body && req.body.username) || '').trim();
    const passwordInput = String((req.body && req.body.password) || '');

    if (!usernameInput || !passwordInput) {
        return res.json({ success: false, message: 'Username dan Password wajib diisi!' });
    }

    try {
        let user = null;
        let sourceType = 'users';

        const userRes = await pool.query(
            `SELECT id, username, password, nama_lengkap, role, departemen
             FROM users
             WHERE LOWER(TRIM(COALESCE(username, ''))) = LOWER($1)
               AND password = $2
             LIMIT 1`,
            [usernameInput, passwordInput]
        );

        if (userRes.rows.length > 0) {
            user = userRes.rows[0];
        }

        if (!user) {
            try {
                const empRes = await pool.query(
                    `SELECT
                        id,
                        to_jsonb(karyawan)->>'nik' AS nik,
                        to_jsonb(karyawan)->>'nip' AS nip,
                        to_jsonb(karyawan)->>'username' AS username,
                        COALESCE(to_jsonb(karyawan)->>'nama_lengkap', to_jsonb(karyawan)->>'username', $1) AS nama_lengkap,
                        COALESCE(to_jsonb(karyawan)->>'role', 'Karyawan') AS role,
                        to_jsonb(karyawan)->>'departemen' AS departemen
                     FROM karyawan
                     WHERE (
                         LOWER(TRIM(COALESCE(to_jsonb(karyawan)->>'username', ''))) = LOWER($1)
                         OR LOWER(TRIM(COALESCE(to_jsonb(karyawan)->>'nik', ''))) = LOWER($1)
                         OR LOWER(TRIM(COALESCE(to_jsonb(karyawan)->>'nip', ''))) = LOWER($1)
                     )
                       AND to_jsonb(karyawan)->>'password' = $2
                       AND COALESCE((to_jsonb(karyawan)->>'is_active')::boolean, true) = true
                     LIMIT 1`,
                    [usernameInput, passwordInput]
                );

                if (empRes.rows.length > 0) {
                    user = empRes.rows[0];
                    sourceType = 'karyawan';
                }
            } catch (empErr) {
                console.error('Warning query karyawan saat login:', empErr.message);
            }
        }

        if (user) {
            const resolvedRole = user.role || (sourceType === 'karyawan' ? 'Karyawan' : 'Admin');
            const sessionUser = {
                id: user.id,
                nik: user.nik || '',
                username: user.username || usernameInput,
                nama_lengkap: user.nama_lengkap || user.username || usernameInput,
                role: resolvedRole,
                departemen: user.departemen || '',
                source: sourceType
            };

            req.session.user = sessionUser;

            if (typeof req.session.save === 'function') {
                return req.session.save((saveErr) => {
                    if (saveErr) {
                        console.error('Error simpan session saat login:', saveErr.message);
                    }
                    return res.json({
                        success: true,
                        message: 'Login Berhasil',
                        user: sessionUser
                    });
                });
            }

            return res.json({
                success: true,
                message: 'Login Berhasil',
                user: sessionUser
            });
        }

        return res.json({
            success: false,
            message: 'Username atau Password salah, atau akun tidak aktif!'
        });
    } catch (err) {
        console.error('Error saat login:', err.message);
        return res.status(500).json({ success: false, message: 'Terjadi kesalahan pada server database.' });
    }
});

app.get('/dashboard', requireRoles('superadmin', 'hrd', 'admin', 'direktur', 'manager'), (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.render('dashboard.html');
});
// <<< [AKHIR PERBAIKAN BLOK 3: ROUTE LOGIN, SESSION, ME & DASHBOARD]

// === ENDPOINT DASHBOARD: STATISTIK KARTU, KONTRAK H-30 & CHART ===
app.get('/api/stats', requireLogin, async (req, res) => {
    try {
        const summaryRes = await pool.query(`
            SELECT
                COUNT(*)::int AS total,
                COUNT(*) FILTER (WHERE UPPER(COALESCE(NULLIF(status_karyawan, ''), NULLIF(status_kepegawaian, ''), '')) = 'PKWTT')::int AS pkwtt,
                COUNT(*) FILTER (WHERE UPPER(COALESCE(NULLIF(status_karyawan, ''), NULLIF(status_kepegawaian, ''), '')) = 'PKWT')::int AS pkwt,
                COUNT(*) FILTER (WHERE UPPER(COALESCE(NULLIF(status_karyawan, ''), NULLIF(status_kepegawaian, ''), '')) IN ('MAGANG', 'YAYASAN'))::int AS magang
            FROM karyawan
            WHERE COALESCE(is_active, true) = true
        `);

        let expiringCount = 0;
        try {
            const expRes = await pool.query(`
                SELECT COUNT(*)::int AS expiring_count
                FROM karyawan
                WHERE COALESCE(is_active, true) = true
                  AND UPPER(COALESCE(NULLIF(status_karyawan, ''), NULLIF(status_kepegawaian, ''), '')) IN ('PKWT', 'MAGANG', 'YAYASAN')
                  AND COALESCE(tgl_habis_kontrak, (to_jsonb(karyawan)->>'tgl_berakhir_kontrak')::date) IS NOT NULL
                  AND COALESCE(tgl_habis_kontrak, (to_jsonb(karyawan)->>'tgl_berakhir_kontrak')::date) >= CURRENT_DATE
                  AND COALESCE(tgl_habis_kontrak, (to_jsonb(karyawan)->>'tgl_berakhir_kontrak')::date) <= (CURRENT_DATE + INTERVAL '30 days')
            `);
            expiringCount = expRes.rows[0]?.expiring_count || 0;
        } catch (_) {}

        const jabRes = await pool.query(`
            SELECT
                COALESCE(NULLIF(TRIM(jabatan), ''), 'Belum Diatur') AS jabatan,
                COUNT(*)::int AS jumlah
            FROM karyawan
            WHERE COALESCE(is_active, true) = true
            GROUP BY COALESCE(NULLIF(TRIM(jabatan), ''), 'Belum Diatur')
            ORDER BY jumlah DESC
        `);

        const row = summaryRes.rows[0] || { total: 0, pkwtt: 0, pkwt: 0, magang: 0 };

        return res.json({
            success: true,
            summary: {
                TOTAL: row.total,
                PKWTT: row.pkwtt,
                PKWT: row.pkwt,
                MAGANG: row.magang
            },
            expiring_count: expiringCount,
            chart_jabatan: {
                labels: jabRes.rows.map(r => r.jabatan),
                data: jabRes.rows.map(r => r.jumlah)
            }
        });
    } catch (err) {
        console.error('Error GET /api/stats:', err.message);
        return res.status(500).json({ success: false, message: 'Gagal memuat statistik' });
    }
});

// === ROUTE HALAMAN MASTER KARYAWAN, PORTAL MANDIRI & RIWAYAT PENGAJUAN ===
app.get('/master-karyawan', requireRoles('superadmin', 'hrd', 'admin'), (req, res) => {
    res.render('master_karyawan.html');
});

app.get('/absensi-karyawan', requireLogin, (req, res) => {
    res.render('absensi_karyawan.html', {
        export_absensi_excel: '/api/absensi/export'
    });
});

app.get('/riwayat-pengajuan', requireLogin, (req, res) => {
    res.set('Cache-Control', 'no-store');
    const activeUser = getActiveSessionUser(req);
    res.render('riwayat_pengajuan_karyawan.html', {
        page_title: 'Riwayat Pengajuan Cuti & Izin',
        currentUser: activeUser
    }, (err, html) => {
        if (!err) return res.send(html);
        res.render('riwayat_pengajuan.html', {
            page_title: 'Riwayat Pengajuan Cuti & Izin',
            currentUser: activeUser
        }, (err2, html2) => {
            if (!err2) return res.send(html2);
            return res.status(500).send('Template riwayat_pengajuan_karyawan.html tidak ditemukan di folder templates.');
        });
    });
});

// === ENDPOINT LIST KARYAWAN AKTIF (BIODATA LENGKAP) ===
app.get('/api/karyawan', requireLogin, async (req, res) => {
    const search = (req.query.search || '').trim();
    const status = (req.query.status || '').trim();

    try {
        let sql = `
            SELECT
                id,
                COALESCE(nik, '-') AS nik,
                COALESCE(nip, '') AS nip,
                COALESCE(nik_ktp, '') AS nik_ktp,
                COALESCE(nama_lengkap, '-') AS nama_lengkap,
                COALESCE(jenis_kelamin, '-') AS jenis_kelamin,
                COALESCE(tempat_lahir, '') AS tempat_lahir,
                TO_CHAR(tanggal_lahir, 'YYYY-MM-DD') AS tanggal_lahir,
                COALESCE(agama, '') AS agama,
                COALESCE(status_pernikahan, '') AS status_pernikahan,
                COALESCE(pendidikan_terakhir, '') AS pendidikan_terakhir,
                COALESCE(golongan_darah, '') AS golongan_darah,
                COALESCE(no_hp, '') AS no_hp,
                COALESCE(email, '') AS email,
                COALESCE(alamat_ktp, '') AS alamat_ktp,
                COALESCE(alamat_domisili, '') AS alamat_domisili,
                COALESCE(jabatan, '-') AS jabatan,
                COALESCE(departemen, '-') AS departemen,
                UPPER(TRIM(COALESCE(NULLIF(status_karyawan, ''), NULLIF(status_kepegawaian, ''), 'PKWT'))) AS status_karyawan,
                UPPER(TRIM(COALESCE(NULLIF(status_karyawan, ''), NULLIF(status_kepegawaian, ''), 'PKWT'))) AS status_kepegawaian,
                TO_CHAR(tgl_diterima, 'YYYY-MM-DD') AS tgl_diterima,
                TO_CHAR(tgl_diterima, 'YYYY-MM-DD') AS tanggal_diterima,
                TO_CHAR(tgl_habis_kontrak, 'YYYY-MM-DD') AS tgl_habis_kontrak,
                COALESCE(jatah_cuti, 12)::int AS jatah_cuti,
                COALESCE(no_bpjs_kesehatan, '') AS no_bpjs_kesehatan,
                COALESCE(no_bpjs_ketenagakerjaan, '') AS no_bpjs_ketenagakerjaan,
                COALESCE(no_npwp, '') AS no_npwp,
                COALESCE(nama_bank, '') AS nama_bank,
                COALESCE(no_rekening, '') AS no_rekening,
                COALESCE(kontak_darurat_nama, '') AS kontak_darurat_nama,
                COALESCE(kontak_darurat_hp, '') AS kontak_darurat_hp,
                COALESCE(foto_profil, '') AS foto_profil,
                COALESCE(is_active, true) AS is_active
            FROM karyawan
            WHERE COALESCE(is_active, true) = true
        `;

        const params = [];
        if (status) {
            params.push(status.toUpperCase());
            sql += ` AND UPPER(TRIM(COALESCE(NULLIF(status_karyawan, ''), NULLIF(status_kepegawaian, ''), 'PKWT'))) = $${params.length}`;
        }
        if (search) {
            params.push(`%${search}%`);
            sql += ` AND (
                COALESCE(nama_lengkap, '') ILIKE $${params.length}
                OR COALESCE(nik, '') ILIKE $${params.length}
                OR COALESCE(nip, '') ILIKE $${params.length}
                OR COALESCE(jabatan, '') ILIKE $${params.length}
                OR COALESCE(departemen, '') ILIKE $${params.length}
            )`;
        }

        sql += ` ORDER BY nama_lengkap ASC, id ASC`;

        const result = await pool.query(sql, params);
        return res.json({ success: true, data: result.rows });
    } catch (err) {
        console.error('Error GET /api/karyawan:', err.message);
        return res.status(500).json({ success: false, message: 'Gagal memuat data karyawan' });
    }
});

// === ENDPOINT IMPORT KARYAWAN SEKALIGUS (CSV / EXCEL / ROWS) ===
app.post([
    '/api/karyawan/import',
    '/api/karyawan/import-csv',
    '/api/karyawan/import-xlsx',
    '/api/karyawan/bulk'
], requireRoles('superadmin', 'hrd', 'admin'), handleBulkImportKaryawan);

// === ENDPOINT DETAIL 1 KARYAWAN (BIODATA LENGKAP) ===
app.get('/api/karyawan/:id', requireLogin, async (req, res) => {
    const empId = parseInt(req.params.id, 10);
    if (!empId) return res.json({ success: false, message: 'ID karyawan tidak valid' });

    try {
        const result = await pool.query(
            `SELECT
                id,
                COALESCE(nik, '') AS nik,
                COALESCE(nip, '') AS nip,
                COALESCE(nik_ktp, '') AS nik_ktp,
                COALESCE(nama_lengkap, '') AS nama_lengkap,
                COALESCE(jenis_kelamin, '') AS jenis_kelamin,
                COALESCE(tempat_lahir, '') AS tempat_lahir,
                TO_CHAR(tanggal_lahir, 'YYYY-MM-DD') AS tanggal_lahir,
                COALESCE(agama, '') AS agama,
                COALESCE(status_pernikahan, '') AS status_pernikahan,
                COALESCE(pendidikan_terakhir, '') AS pendidikan_terakhir,
                COALESCE(golongan_darah, '') AS golongan_darah,
                COALESCE(no_hp, '') AS no_hp,
                COALESCE(email, '') AS email,
                COALESCE(alamat_ktp, '') AS alamat_ktp,
                COALESCE(alamat_domisili, '') AS alamat_domisili,
                COALESCE(jabatan, '') AS jabatan,
                COALESCE(departemen, '') AS departemen,
                UPPER(TRIM(COALESCE(NULLIF(status_karyawan, ''), NULLIF(status_kepegawaian, ''), 'PKWT'))) AS status_karyawan,
                UPPER(TRIM(COALESCE(NULLIF(status_karyawan, ''), NULLIF(status_kepegawaian, ''), 'PKWT'))) AS status_kepegawaian,
                TO_CHAR(tgl_diterima, 'YYYY-MM-DD') AS tgl_diterima,
                TO_CHAR(tgl_diterima, 'YYYY-MM-DD') AS tanggal_diterima,
                TO_CHAR(tgl_habis_kontrak, 'YYYY-MM-DD') AS tgl_habis_kontrak,
                COALESCE(jatah_cuti, 12)::int AS jatah_cuti,
                COALESCE(no_bpjs_kesehatan, '') AS no_bpjs_kesehatan,
                COALESCE(no_bpjs_ketenagakerjaan, '') AS no_bpjs_ketenagakerjaan,
                COALESCE(no_npwp, '') AS no_npwp,
                COALESCE(nama_bank, '') AS nama_bank,
                COALESCE(no_rekening, '') AS no_rekening,
                COALESCE(kontak_darurat_nama, '') AS kontak_darurat_nama,
                COALESCE(kontak_darurat_hp, '') AS kontak_darurat_hp,
                COALESCE(foto_profil, '') AS foto_profil
             FROM karyawan
             WHERE id = $1
             LIMIT 1`,
            [empId]
        );

        if (result.rows.length === 0) {
            return res.json({ success: false, message: 'Data karyawan tidak ditemukan' });
        }
        return res.json({ success: true, data: result.rows[0] });
    } catch (err) {
        console.error('Error GET /api/karyawan/:id:', err.message);
        return res.status(500).json({ success: false, message: 'Gagal mengambil detail karyawan' });
    }
});

// === ENDPOINT TAMBAH KARYAWAN BARU ===
app.post('/api/karyawan', requireRoles('superadmin', 'hrd', 'admin'), async (req, res) => {
    const b = req.body || {};
    const cleanNama = String(b.nama_lengkap || '').trim();
    if (!cleanNama) {
        return res.json({ success: false, message: 'Nama lengkap karyawan wajib diisi.' });
    }

    await ensureKaryawanBiodataColumns();

    try {
        const saved = await insertKaryawanRecord(pool, b);
        return res.json({
            success: true,
            message: `Karyawan ${saved.nama_lengkap} (${saved.status_karyawan}) berhasil ditambahkan.`,
            data: saved
        });
    } catch (err) {
        console.error('Error POST /api/karyawan:', err.message);
        return res.status(500).json({ success: false, message: 'Gagal menyimpan data karyawan baru.' });
    }
});

// === ENDPOINT UPDATE KARYAWAN ===
app.put('/api/karyawan/:id', requireRoles('superadmin', 'hrd', 'admin'), async (req, res) => {
    const empId = parseInt(req.params.id, 10);
    if (!empId) return res.json({ success: false, message: 'ID karyawan tidak valid.' });

    const b = req.body || {};
    const rawStatus = (b.status_karyawan || b.status_kepegawaian || 'PKWT').trim().toUpperCase();
    const cutiVal = parseInt(b.jatah_cuti, 10);

    try {
        await pool.query(
            `UPDATE karyawan
             SET nik = NULLIF($1, ''),
                 nip = NULLIF($2, ''),
                 nik_ktp = NULLIF($3, ''),
                 nama_lengkap = COALESCE(NULLIF($4, ''), nama_lengkap),
                 jenis_kelamin = NULLIF($5, ''),
                 tempat_lahir = NULLIF($6, ''),
                 tanggal_lahir = $7::date,
                 agama = NULLIF($8, ''),
                 status_pernikahan = NULLIF($9, ''),
                 pendidikan_terakhir = NULLIF($10, ''),
                 golongan_darah = NULLIF($11, ''),
                 no_hp = NULLIF($12, ''),
                 email = NULLIF($13, ''),
                 alamat_ktp = NULLIF($14, ''),
                 alamat_domisili = NULLIF($15, ''),
                 jabatan = NULLIF($16, ''),
                 departemen = NULLIF($17, ''),
                 status_karyawan = $18,
                 status_kepegawaian = $18,
                 tgl_diterima = $19::date,
                 tgl_habis_kontrak = $20::date,
                 jatah_cuti = COALESCE($21, jatah_cuti),
                 no_bpjs_kesehatan = NULLIF($22, ''),
                 no_bpjs_ketenagakerjaan = NULLIF($23, ''),
                 no_npwp = NULLIF($24, ''),
                 nama_bank = NULLIF($25, ''),
                 no_rekening = NULLIF($26, ''),
                 kontak_darurat_nama = NULLIF($27, ''),
                 kontak_darurat_hp = NULLIF($28, ''),
                 foto_profil = COALESCE(NULLIF($29, ''), foto_profil)
             WHERE id = $30`,
            [
                (b.nik || '').trim(),
                (b.nip || '').trim(),
                (b.nik_ktp || '').trim(),
                (b.nama_lengkap || '').trim(),
                (b.jenis_kelamin || '').trim(),
                (b.tempat_lahir || '').trim(),
                (b.tanggal_lahir || '').trim() || null,
                (b.agama || '').trim(),
                (b.status_pernikahan || '').trim(),
                (b.pendidikan_terakhir || '').trim(),
                (b.golongan_darah || '').trim(),
                (b.no_hp || '').trim(),
                (b.email || '').trim(),
                (b.alamat_ktp || '').trim(),
                (b.alamat_domisili || '').trim(),
                (b.jabatan || '').trim(),
                (b.departemen || '').trim(),
                rawStatus,
                (b.tgl_diterima || b.tanggal_diterima || '').trim() || null,
                (b.tgl_habis_kontrak || '').trim() || null,
                Number.isNaN(cutiVal) ? null : cutiVal,
                (b.no_bpjs_kesehatan || '').trim(),
                (b.no_bpjs_ketenagakerjaan || '').trim(),
                (b.no_npwp || '').trim(),
                (b.nama_bank || '').trim(),
                (b.no_rekening || '').trim(),
                (b.kontak_darurat_nama || '').trim(),
                (b.kontak_darurat_hp || '').trim(),
                (b.foto_profil || '').trim(),
                empId
            ]
        );

        return res.json({ success: true, message: 'Biodata lengkap karyawan berhasil diperbarui.' });
    } catch (err) {
        console.error('Error PUT /api/karyawan/:id:', err.message);
        return res.status(500).json({ success: false, message: 'Gagal memperbarui biodata karyawan.' });
    }
});

// === ENDPOINT RIWAYAT ABSENSI & ALPHA PER KARYAWAN ===
app.get('/api/karyawan/:id/rekap-absensi', requireLogin, async (req, res) => {
    const empId = parseInt(req.params.id, 10);
    const startDate = (req.query.start_date || '').trim();
    const endDate = (req.query.end_date || '').trim();

    if (!empId) return res.json({ success: false, message: 'ID karyawan tidak valid.' });

    try {
        let sql = `
            SELECT
                a.id,
                a.karyawan_id,
                TO_CHAR(a.tanggal, 'YYYY-MM-DD') AS tanggal,
                TO_CHAR(a.jam_masuk, 'HH24:MI:SS') AS jam_masuk,
                TO_CHAR(a.jam_keluar, 'HH24:MI:SS') AS jam_keluar,
                COALESCE(a.status_kehadiran, 'HADIR') AS status_kehadiran,
                COALESCE(a.menit_terlambat, 0)::int AS menit_terlambat,
                COALESCE(NULLIF(TRIM(a.total_jam_lembur), ''), '-') AS total_jam_lembur,
                COALESCE(a.keterangan, '') AS keterangan,
                COALESCE(s.nama_shift, 'Reguler') AS nama_shift
            FROM absensi a
            LEFT JOIN master_shift s ON a.shift_id = s.id
            WHERE a.karyawan_id = $1
        `;
        const params = [empId];

        if (startDate && endDate) {
            params.push(startDate, endDate);
            sql += ` AND a.tanggal >= $${params.length - 1}::date AND a.tanggal <= $${params.length}::date`;
        }

        sql += ` ORDER BY a.tanggal DESC, a.id DESC LIMIT 200`;

        const rowsRes = await pool.query(sql, params);
        const rows = rowsRes.rows;

        const summary = rows.reduce((acc, r) => {
            const st = String(r.status_kehadiran || '').toUpperCase();
            if (st === 'HADIR') acc.hadir++;
            else if (st === 'TERLAMBAT') { acc.terlambat++; acc.hadir++; }
            else if (st === 'SAKIT') acc.sakit++;
            else if (st === 'CUTI') acc.cuti++;
            else if (st === 'IZIN') acc.izin++;
            else if (st === 'ALPHA') acc.alpha++;
            return acc;
        }, { hadir: 0, terlambat: 0, sakit: 0, cuti: 0, izin: 0, alpha: 0 });

        return res.json({ success: true, summary, data: rows });
    } catch (err) {
        console.error('Error GET /api/karyawan/:id/rekap-absensi:', err.message);
        return res.status(500).json({ success: false, message: 'Gagal memuat riwayat absensi karyawan.' });
    }
});

app.get('/api/absensi/my/:id', requireLogin, async (req, res) => {
    const empId = parseInt(req.params.id, 10);
    if (!empId) return res.json({ success: false, message: 'ID karyawan tidak valid.' });

    try {
        const result = await pool.query(
            `SELECT
                a.id,
                a.karyawan_id,
                TO_CHAR(a.tanggal, 'YYYY-MM-DD') AS tanggal,
                TO_CHAR(a.jam_masuk, 'HH24:MI:SS') AS jam_masuk,
                TO_CHAR(a.jam_keluar, 'HH24:MI:SS') AS jam_keluar,
                COALESCE(a.status_kehadiran, 'HADIR') AS status_kehadiran,
                COALESCE(a.menit_terlambat, 0)::int AS menit_terlambat,
                COALESCE(NULLIF(TRIM(a.total_jam_lembur), ''), '-') AS total_jam_lembur,
                a.latitude,
                a.longitude,
                COALESCE(s.nama_shift, 'Reguler') AS nama_shift,
                COALESCE(k.jatah_cuti, 12)::int AS jatah_cuti
             FROM absensi a
             LEFT JOIN karyawan k ON a.karyawan_id = k.id
             LEFT JOIN master_shift s ON a.shift_id = s.id
             WHERE a.karyawan_id = $1
             ORDER BY a.tanggal DESC, a.id DESC
             LIMIT 300`,
            [empId]
        );
        return res.json({ success: true, data: result.rows });
    } catch (err) {
        console.error('Error GET /api/absensi/my/:id:', err.message);
        return res.status(500).json({ success: false, message: 'Gagal memuat riwayat absensi pribadi.' });
    }
});

app.post('/api/karyawan/reset-cuti-tahunan', requireRoles('superadmin', 'hrd', 'admin'), async (req, res) => {
    try {
        const upd = await pool.query(
            `UPDATE karyawan
             SET jatah_cuti = 12
             WHERE COALESCE(is_active, true) = true`
        );
        return res.json({
            success: true,
            message: `Jatah cuti tahunan berhasil direset ke 12 hari untuk ${upd.rowCount || 0} karyawan aktif.`
        });
    } catch (err) {
        console.error('Error POST /api/karyawan/reset-cuti-tahunan:', err.message);
        return res.status(500).json({ success: false, message: 'Gagal mereset jatah cuti tahunan.' });
    }
});

app.get('/absensi-admin', requireRoles('superadmin', 'hrd', 'admin', 'direktur', 'manager'), (req, res) => {
    res.render('absensi_admin.html');
});

app.get('/api/absensi', requireLogin, async (req, res) => {
    const startDate = (req.query.start_date || '').trim();
    const endDate = (req.query.end_date || '').trim();
    const status = (req.query.status || '').trim();
    const search = (req.query.search || '').trim();

    try {
        let sql = `
            SELECT
                a.id,
                a.karyawan_id,
                TO_CHAR(a.tanggal, 'YYYY-MM-DD') AS tanggal,
                TO_CHAR(a.jam_masuk, 'HH24:MI:SS') AS jam_masuk,
                TO_CHAR(a.jam_keluar, 'HH24:MI:SS') AS jam_keluar,
                a.status_kehadiran,
                COALESCE(a.menit_terlambat, 0)::int AS menit_terlambat,
                TO_CHAR(a.jam_lembur_mulai, 'HH24:MI') AS jam_lembur_mulai,
                TO_CHAR(a.jam_lembur_selesai, 'HH24:MI') AS jam_lembur_selesai,
                COALESCE(NULLIF(TRIM(a.total_jam_lembur), ''), '-') AS total_jam_lembur,
                COALESCE(NULLIF(TRIM(a.status_lembur), ''), 'Pending') AS status_lembur,
                a.foto_masuk,
                a.foto_keluar,
                a.latitude,
                a.longitude,
                k.nik,
                k.nama_lengkap,
                COALESCE(k.jabatan, '-') AS jabatan,
                COALESCE(s.nama_shift, 'Reguler') AS nama_shift
            FROM absensi a
            LEFT JOIN karyawan k ON a.karyawan_id = k.id
            LEFT JOIN master_shift s ON a.shift_id = s.id
        `;

        const params = [];
        const whereClauses = [];

        if (startDate && endDate) {
            params.push(startDate, endDate);
            whereClauses.push(`a.tanggal >= $${params.length - 1}::date AND a.tanggal <= $${params.length}::date`);
        } else if (startDate) {
            params.push(startDate);
            whereClauses.push(`a.tanggal >= $${params.length}::date`);
        } else if (endDate) {
            params.push(endDate);
            whereClauses.push(`a.tanggal <= $${params.length}::date`);
        }

        if (status) {
            params.push(status);
            whereClauses.push(`UPPER(COALESCE(a.status_kehadiran, '')) = UPPER($${params.length})`);
        }

        if (search) {
            params.push(`%${search}%`);
            whereClauses.push(`(COALESCE(k.nama_lengkap, '') ILIKE $${params.length} OR COALESCE(k.nik, '') ILIKE $${params.length} OR COALESCE(k.jabatan, '') ILIKE $${params.length})`);
        }

        if (whereClauses.length > 0) {
            sql += ` WHERE ` + whereClauses.join(' AND ');
        }

        sql += ` ORDER BY a.tanggal DESC, a.id DESC LIMIT 1000`;

        const result = await pool.query(sql, params);
        return res.json({ success: true, data: result.rows });
    } catch (err) {
        console.error('Error GET /api/absensi:', err.message);
        return res.status(500).json({ success: false, message: 'Gagal memuat data absensi' });
    }
});

app.get('/api/absensi/export', requireLogin, async (req, res) => {
    const startDate = (req.query.start_date || '').trim();
    const endDate = (req.query.end_date || '').trim();
    const status = (req.query.status || '').trim();
    const search = (req.query.search || '').trim();

    try {
        let sql = `
            SELECT
                TO_CHAR(a.tanggal, 'YYYY-MM-DD') AS tanggal,
                COALESCE(k.nik, '-') AS nik,
                COALESCE(k.nama_lengkap, '-') AS nama_lengkap,
                COALESCE(k.jabatan, '-') AS jabatan,
                COALESCE(s.nama_shift, 'Reguler') AS nama_shift,
                COALESCE(TO_CHAR(a.jam_masuk, 'HH24:MI:SS'), '-') AS jam_masuk,
                COALESCE(TO_CHAR(a.jam_keluar, 'HH24:MI:SS'), '-') AS jam_keluar,
                COALESCE(a.status_kehadiran, '-') AS status_kehadiran,
                COALESCE(a.menit_terlambat, 0)::int AS menit_terlambat,
                COALESCE(TO_CHAR(a.jam_lembur_mulai, 'HH24:MI'), '-') AS jam_lembur_mulai,
                COALESCE(TO_CHAR(a.jam_lembur_selesai, 'HH24:MI'), '-') AS jam_lembur_selesai,
                COALESCE(NULLIF(TRIM(a.total_jam_lembur), ''), '-') AS total_jam_lembur,
                COALESCE(NULLIF(TRIM(a.status_lembur), ''), '-') AS status_lembur,
                COALESCE(a.latitude, '') AS latitude,
                COALESCE(a.longitude, '') AS longitude
            FROM absensi a
            LEFT JOIN karyawan k ON a.karyawan_id = k.id
            LEFT JOIN master_shift s ON a.shift_id = s.id
        `;

        const params = [];
        const whereClauses = [];

        if (startDate && endDate) {
            params.push(startDate, endDate);
            whereClauses.push(`a.tanggal >= $${params.length - 1}::date AND a.tanggal <= $${params.length}::date`);
        } else if (startDate) {
            params.push(startDate);
            whereClauses.push(`a.tanggal >= $${params.length}::date`);
        } else if (endDate) {
            params.push(endDate);
            whereClauses.push(`a.tanggal <= $${params.length}::date`);
        }

        if (status) {
            params.push(status);
            whereClauses.push(`UPPER(COALESCE(a.status_kehadiran, '')) = UPPER($${params.length})`);
        }

        if (search) {
            params.push(`%${search}%`);
            whereClauses.push(`(COALESCE(k.nama_lengkap, '') ILIKE $${params.length} OR COALESCE(k.nik, '') ILIKE $${params.length} OR COALESCE(k.jabatan, '') ILIKE $${params.length})`);
        }

        if (whereClauses.length > 0) {
            sql += ` WHERE ` + whereClauses.join(' AND ');
        }

        sql += ` ORDER BY a.tanggal DESC, a.id DESC`;

        const result = await pool.query(sql, params);

        const headers = [
            'Tanggal', 'NIK', 'Nama Lengkap', 'Jabatan', 'Shift Kerja',
            'Jam Masuk', 'Jam Keluar', 'Status Kehadiran', 'Terlambat (Menit)',
            'Lembur Mulai', 'Lembur Selesai', 'Total Lembur', 'Status Lembur',
            'Latitude', 'Longitude'
        ];

        const escapeCsv = (val) => `"${String(val ?? '').replace(/"/g, '""')}"`;

        const csvLines = [
            headers.map(escapeCsv).join(','),
            ...result.rows.map(r => [
                r.tanggal, r.nik, r.nama_lengkap, r.jabatan, r.nama_shift,
                r.jam_masuk, r.jam_keluar, r.status_kehadiran, r.menit_terlambat,
                r.jam_lembur_mulai, r.jam_lembur_selesai, r.total_jam_lembur, r.status_lembur,
                r.latitude, r.longitude
            ].map(escapeCsv).join(','))
        ];

        const filename = `rekap-absensi-${startDate || 'all'}-sd-${endDate || 'all'}.csv`;
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        return res.status(200).send('\uFEFF' + csvLines.join('\r\n'));
    } catch (err) {
        console.error('Error GET /api/absensi/export:', err.message);
        return res.status(500).json({ success: false, message: 'Gagal mengekspor data absensi' });
    }
});

app.get('/api/shift', requireLogin, async (req, res) => {
    try {
        const result = await pool.query(`SELECT * FROM master_shift ORDER BY id ASC`);
        return res.json({ success: true, data: result.rows });
    } catch (err) {
        console.error('Error GET /api/shift:', err.message);
        return res.status(500).json({ success: false, message: 'Gagal memuat data shift' });
    }
});

let alphaScheduleConfig = {
    regular_cutoff_hour: 0,
    regular_cutoff_minute: 0,
    include_pkwtt: true,
    include_pkwt: true,
    night_cutoff_hour: 8,
    night_cutoff_minute: 0,
    include_magang: true
};

function getOperationalShiftDateWIB(isNightEligible = false) {
    const nowWib = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Jakarta' }));
    const totalMinutesNow = nowWib.getHours() * 60 + nowWib.getMinutes();

    const cutHour = isNightEligible ? alphaScheduleConfig.night_cutoff_hour : alphaScheduleConfig.regular_cutoff_hour;
    const cutMinute = isNightEligible ? alphaScheduleConfig.night_cutoff_minute : alphaScheduleConfig.regular_cutoff_minute;
    const totalMinutesCutoff = (Number(cutHour) || 0) * 60 + (Number(cutMinute) || 0);

    if (totalMinutesNow < totalMinutesCutoff) {
        nowWib.setDate(nowWib.getDate() - 1);
    }

    const y = nowWib.getFullYear();
    const m = String(nowWib.getMonth() + 1).padStart(2, '0');
    const d = String(nowWib.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

function isMagangOrYayasan(statusKaryawan) {
    const st = String(statusKaryawan || '').trim().toUpperCase();
    return st === 'MAGANG' || st === 'YAYASAN';
}

app.get('/api/absensi/alpha-config', requireRoles('superadmin', 'hrd', 'admin'), (req, res) => {
    return res.json({
        success: true,
        config: alphaScheduleConfig,
        active_shift_date_regular: getOperationalShiftDateWIB(false),
        active_shift_date_night: getOperationalShiftDateWIB(true)
    });
});

app.post('/api/absensi/alpha-config', requireRoles('superadmin', 'hrd', 'admin'), (req, res) => {
    const {
        regular_cutoff_hour,
        regular_cutoff_minute,
        night_cutoff_hour,
        night_cutoff_minute,
        include_pkwtt,
        include_pkwt,
        include_magang
    } = req.body;

    alphaScheduleConfig = {
        regular_cutoff_hour: Math.min(23, Math.max(0, parseInt(regular_cutoff_hour ?? 0, 10) || 0)),
        regular_cutoff_minute: Math.min(59, Math.max(0, parseInt(regular_cutoff_minute ?? 0, 10) || 0)),
        night_cutoff_hour: Math.min(23, Math.max(0, parseInt(night_cutoff_hour ?? 8, 10) || 0)),
        night_cutoff_minute: Math.min(59, Math.max(0, parseInt(night_cutoff_minute ?? 0, 10) || 0)),
        include_pkwtt: include_pkwtt !== false,
        include_pkwt: include_pkwt !== false,
        include_magang: include_magang !== false
    };

    return res.json({
        success: true,
        message: 'Pengaturan jadwal cut-off PKWT/PKWTT & Magang/Yayasan berhasil disimpan.',
        config: alphaScheduleConfig
    });
});

async function insertAlphaForGroup(statusList, activeShiftDate, startDate = null, endDate = null, labelKeterangan = 'Auto-generate Alpha') {
    if (!statusList || statusList.length === 0) return 0;

    const hasCustomRange = Boolean(startDate && endDate);
    const querySql = hasCustomRange
        ? `
            WITH date_series AS (
                SELECT d::date AS tgl
                FROM generate_series($1::date, LEAST($2::date, ($3::date - INTERVAL '1 day')::date), '1 day'::interval) d
                WHERE EXTRACT(ISODOW FROM d) < 6
            ),
            active_emp AS (
                SELECT
                    id,
                    tgl_diterima,
                    UPPER(TRIM(COALESCE(
                        NULLIF(to_jsonb(karyawan)->>'status_karyawan', ''),
                        NULLIF(to_jsonb(karyawan)->>'status_kepegawaian', ''),
                        'PKWT'
                    ))) AS emp_status
                FROM karyawan
                WHERE COALESCE(is_active, true) = true
            )
            INSERT INTO absensi (karyawan_id, tanggal, status_kehadiran, menit_terlambat, keterangan)
            SELECT
                e.id,
                ds.tgl,
                'ALPHA',
                0,
                $5
            FROM active_emp e
            CROSS JOIN date_series ds
            WHERE e.emp_status = ANY($4::text[])
              AND (e.tgl_diterima IS NULL OR ds.tgl >= e.tgl_diterima)
              AND NOT EXISTS (
                  SELECT 1 FROM absensi a WHERE a.karyawan_id = e.id AND a.tanggal = ds.tgl
              )
            RETURNING id
        `
        : `
            WITH target_date AS (
                SELECT ($1::date - INTERVAL '1 day')::date AS tgl
            ),
            active_emp AS (
                SELECT
                    id,
                    tgl_diterima,
                    UPPER(TRIM(COALESCE(
                        NULLIF(to_jsonb(karyawan)->>'status_karyawan', ''),
                        NULLIF(to_jsonb(karyawan)->>'status_kepegawaian', ''),
                        'PKWT'
                    ))) AS emp_status
                FROM karyawan
                WHERE COALESCE(is_active, true) = true
            )
            INSERT INTO absensi (karyawan_id, tanggal, status_kehadiran, menit_terlambat, keterangan)
            SELECT
                e.id,
                td.tgl,
                'ALPHA',
                0,
                $3
            FROM active_emp e
            CROSS JOIN target_date td
            WHERE e.emp_status = ANY($2::text[])
              AND EXTRACT(ISODOW FROM td.tgl) < 6
              AND (e.tgl_diterima IS NULL OR td.tgl >= e.tgl_diterima)
              AND NOT EXISTS (
                  SELECT 1 FROM absensi a WHERE a.karyawan_id = e.id AND a.tanggal = td.tgl
              )
            RETURNING id
        `;

    const params = hasCustomRange
        ? [startDate, endDate, activeShiftDate, statusList, labelKeterangan]
        : [activeShiftDate, statusList, labelKeterangan];

    const res = await pool.query(querySql, params);
    return res.rowCount || 0;
}

async function runAutoAlphaGenerator(startDate = null, endDate = null, mode = 'ALL') {
    let totalInserted = 0;

    if (mode === 'ALL' || mode === 'REGULAR') {
        const regularStatuses = [];
        if (alphaScheduleConfig.include_pkwtt) regularStatuses.push('PKWTT', 'TETAP');
        if (alphaScheduleConfig.include_pkwt) regularStatuses.push('PKWT', 'KONTRAK');

        if (regularStatuses.length > 0) {
            const regShiftDate = getOperationalShiftDateWIB(false);
            totalInserted += await insertAlphaForGroup(
                regularStatuses,
                regShiftDate,
                startDate,
                endDate,
                'Auto-generate Alpha (Operasional Reguler PKWT/PKWTT)'
            );
        }
    }

    if (mode === 'ALL' || mode === 'NIGHT') {
        if (alphaScheduleConfig.include_magang) {
            const nightShiftDate = getOperationalShiftDateWIB(true);
            totalInserted += await insertAlphaForGroup(
                ['MAGANG', 'YAYASAN'],
                nightShiftDate,
                startDate,
                endDate,
                'Auto-generate Alpha (Shift Magang/Yayasan)'
            );
        }
    }

    return totalInserted;
}

app.post('/api/absensi/generate-alpha', requireRoles('superadmin', 'hrd', 'admin'), async (req, res) => {
    const startDate = (req.body.start_date || '').trim();
    const endDate = (req.body.end_date || '').trim();
    const mode = (req.body.mode || 'ALL').trim().toUpperCase();

    if (!startDate || !endDate) {
        return res.json({ success: false, message: 'Rentang tanggal mulai dan selesai wajib diisi.' });
    }

    try {
        const insertedCount = await runAutoAlphaGenerator(startDate, endDate, mode);
        return res.json({
            success: true,
            inserted: insertedCount,
            message: insertedCount > 0
                ? `Berhasil mencatat ${insertedCount} data ALPHA untuk hari kerja yang terlewat.`
                : `Tidak ada data baru yang perlu ditandai ALPHA pada periode tersebut.`
        });
    } catch (err) {
        console.error('Error POST /api/absensi/generate-alpha:', err.message);
        return res.status(500).json({ success: false, message: 'Gagal memproses generate Alpha di database.' });
    }
});

app.post('/api/absensi/selfie/checkin', requireLogin, async (req, res) => {
    const { karyawan_id, shift_id, image, latitude, longitude } = req.body;
    if (!karyawan_id) {
        return res.json({ success: false, message: 'Karyawan wajib dipilih.' });
    }

    const LATE_GRACE_MINUTES = 10;

    try {
        const empRes = await pool.query(
            `SELECT status_karyawan FROM karyawan WHERE id = $1 LIMIT 1`,
            [karyawan_id]
        );
        const statusKaryawan = empRes.rows[0]?.status_karyawan || 'PKWT';
        const isNightEligible = isMagangOrYayasan(statusKaryawan);
        const shiftDate = getOperationalShiftDateWIB(isNightEligible);

        let shiftStartTimeStr = isNightEligible ? '20:00:00' : '08:00:00';
        let shiftName = 'Reguler';

        if (shift_id) {
            const shiftRes = await pool.query(
                `SELECT
                    COALESCE(
                        NULLIF(TRIM(to_jsonb(master_shift)->>'jam_masuk'), ''),
                        NULLIF(TRIM(to_jsonb(master_shift)->>'jam_mulai'), ''),
                        NULLIF(TRIM(to_jsonb(master_shift)->>'start_time'), ''),
                        $2
                    ) AS start_time_val,
                    COALESCE(NULLIF(TRIM(nama_shift), ''), 'Shift') AS nama_shift
                 FROM master_shift
                 WHERE id = $1
                 LIMIT 1`,
                [shift_id, shiftStartTimeStr]
            );
            if (shiftRes.rows.length > 0) {
                shiftStartTimeStr = shiftRes.rows[0].start_time_val || shiftStartTimeStr;
                shiftName = shiftRes.rows[0].nama_shift || shiftName;
            }
        }

        const lateCalcRes = await pool.query(
            `WITH calc AS (
                SELECT
                    (NOW() AT TIME ZONE 'Asia/Jakarta')::time AS jam_masuk_now,
                    FLOOR(
                        EXTRACT(EPOCH FROM (
                            NOW() - (($1::date + $2::time) AT TIME ZONE 'Asia/Jakarta')
                        )) / 60.0
                    )::int AS selisih_menit
            )
            SELECT
                TO_CHAR(jam_masuk_now, 'HH24:MI:SS') AS jam_masuk_fmt,
                GREATEST(0, selisih_menit) AS menit_terlambat,
                CASE
                    WHEN selisih_menit > $3 THEN 'TERLAMBAT'
                    ELSE 'HADIR'
                END AS status_kehadiran
            FROM calc`,
            [shiftDate, shiftStartTimeStr, LATE_GRACE_MINUTES]
        );

        const calcRow = lateCalcRes.rows[0] || {
            jam_masuk_fmt: '08:00:00',
            menit_terlambat: 0,
            status_kehadiran: 'HADIR'
        };

        const menitTerlambat = Number(calcRow.menit_terlambat) || 0;
        const statusKehadiran = calcRow.status_kehadiran || 'HADIR';

        const existing = await pool.query(
            `SELECT id, jam_masuk FROM absensi WHERE karyawan_id = $1 AND tanggal = $2::date ORDER BY id DESC LIMIT 1`,
            [karyawan_id, shiftDate]
        );

        if (existing.rows.length > 0 && existing.rows[0].jam_masuk) {
            return res.json({
                success: false,
                message: `Karyawan sudah melakukan Check-In untuk tanggal shift ${shiftDate}.`
            });
        }

        if (existing.rows.length > 0) {
            await pool.query(
                `UPDATE absensi
                 SET shift_id = COALESCE($1, shift_id),
                     jam_masuk = $2::time,
                     status_kehadiran = $3,
                     menit_terlambat = $4,
                     foto_masuk = COALESCE($5, foto_masuk),
                     latitude = COALESCE($6, latitude),
                     longitude = COALESCE($7, longitude)
                 WHERE id = $8`,
                [
                    shift_id || null,
                    calcRow.jam_masuk_fmt,
                    statusKehadiran,
                    menitTerlambat,
                    image || null,
                    latitude || null,
                    longitude || null,
                    existing.rows[0].id
                ]
            );
        } else {
            await pool.query(
                `INSERT INTO absensi (
                    karyawan_id, shift_id, tanggal, jam_masuk,
                    status_kehadiran, menit_terlambat, foto_masuk, latitude, longitude
                 )
                 VALUES ($1, $2, $3::date, $4::time, $5, $6, $7, $8, $9)`,
                [
                    karyawan_id,
                    shift_id || null,
                    shiftDate,
                    calcRow.jam_masuk_fmt,
                    statusKehadiran,
                    menitTerlambat,
                    image || null,
                    latitude || null,
                    longitude || null
                ]
            );
        }

        const infoStatus = statusKehadiran === 'TERLAMBAT'
            ? `TERLAMBAT (${menitTerlambat} menit, batas toleransi ${LATE_GRACE_MINUTES} menit dari jam shift ${shiftStartTimeStr})`
            : `HADIR (terlambat ${menitTerlambat} menit, masih dalam batas toleransi ${LATE_GRACE_MINUTES} menit)`;

        return res.json({
            success: true,
            status_kehadiran: statusKehadiran,
            menit_terlambat: menitTerlambat,
            message: `Check-In selfie berhasil dicatat [${infoStatus}] • Shift ${shiftName} (${shiftDate}).`
        });
    } catch (err) {
        console.error('Error POST /api/absensi/selfie/checkin:', err.message);
        return res.status(500).json({ success: false, message: 'Gagal memproses Check-In selfie.' });
    }
});

app.post('/api/absensi/selfie/checkout', requireLogin, async (req, res) => {
    const { karyawan_id, image, latitude, longitude } = req.body;
    if (!karyawan_id) {
        return res.json({ success: false, message: 'Karyawan wajib dipilih.' });
    }

    const MIN_WORK_HOURS = 8;
    const MIN_WORK_MINUTES = MIN_WORK_HOURS * 60;

    try {
        const empRes = await pool.query(`SELECT status_karyawan FROM karyawan WHERE id = $1 LIMIT 1`, [karyawan_id]);
        const statusKaryawan = empRes.rows[0]?.status_karyawan || 'PKWT';
        const shiftDate = getOperationalShiftDateWIB(isMagangOrYayasan(statusKaryawan));

        const existing = await pool.query(
            `SELECT
                id,
                TO_CHAR(tanggal, 'YYYY-MM-DD') AS tgl_absen,
                TO_CHAR(jam_masuk, 'HH24:MI:SS') AS jam_masuk_str,
                jam_keluar,
                EXTRACT(EPOCH FROM (
                    NOW() - ((tanggal::timestamp + jam_masuk) AT TIME ZONE 'Asia/Jakarta')
                )) / 60.0 AS menit_bekerja
             FROM absensi
             WHERE karyawan_id = $1
               AND jam_masuk IS NOT NULL
               AND (tanggal = $2::date OR (tanggal = ($2::date - INTERVAL '1 day')::date AND jam_keluar IS NULL))
             ORDER BY tanggal DESC, id DESC
             LIMIT 1`,
            [karyawan_id, shiftDate]
        );

        if (existing.rows.length === 0) {
            return res.json({ success: false, message: 'Belum ada data Check-In aktif untuk karyawan tersebut.' });
        }

        const row = existing.rows[0];
        const menitBekerja = Number(row.menit_bekerja ?? 0);

        if (menitBekerja < MIN_WORK_MINUTES) {
            const sisaMenit = Math.max(1, Math.ceil(MIN_WORK_MINUTES - menitBekerja));
            const sisaJam = Math.floor(sisaMenit / 60);
            const sisaMenitBagian = sisaMenit % 60;
            const durasiJam = (Math.max(0, menitBekerja) / 60).toFixed(1);

            const sisaLabel = sisaJam > 0
                ? `${sisaJam} jam ${sisaMenitBagian} menit`
                : `${sisaMenitBagian} menit`;

            return res.json({
                success: false,
                message: `Belum bisa Check-Out. Minimal waktu kerja adalah ${MIN_WORK_HOURS} jam (saat ini baru ${durasiJam} jam sejak Check-In ${row.jam_masuk_str}; kurang ${sisaLabel}).`
            });
        }

        await pool.query(
            `UPDATE absensi
             SET jam_keluar = (NOW() AT TIME ZONE 'Asia/Jakarta')::time,
                 foto_keluar = COALESCE($1, foto_keluar),
                 latitude = COALESCE($2, latitude),
                 longitude = COALESCE($3, longitude)
             WHERE id = $4`,
            [image || null, latitude || null, longitude || null, row.id]
        );

        return res.json({
            success: true,
            message: `Check-Out selfie berhasil dicatat (Tanggal Shift: ${row.tgl_absen}, durasi ${(menitBekerja / 60).toFixed(1)} jam).`
        });
    } catch (err) {
        console.error('Error POST /api/absensi/selfie/checkout:', err.message);
        return res.status(500).json({ success: false, message: 'Gagal memproses Check-Out selfie.' });
    }
});

let lastAutoAlphaRegularDate = '';
let lastAutoAlphaNightDate = '';

setInterval(async () => {
    try {
        const nowWib = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Jakarta' }));
        const totalMinutesNow = nowWib.getHours() * 60 + nowWib.getMinutes();

        const regShiftDate = getOperationalShiftDateWIB(false);
        const regTrigger = alphaScheduleConfig.regular_cutoff_hour * 60 + alphaScheduleConfig.regular_cutoff_minute + 5;
        if (totalMinutesNow >= regTrigger && lastAutoAlphaRegularDate !== regShiftDate) {
            lastAutoAlphaRegularDate = regShiftDate;
            const cReg = await runAutoAlphaGenerator(null, null, 'REGULAR');
            if (cReg > 0) console.log(`[AUTO-ALPHA PKWTT/PKWT Shift ${regShiftDate}] Tercatat ${cReg} baris ALPHA.`);
        }

        const nightShiftDate = getOperationalShiftDateWIB(true);
        const nightTrigger = alphaScheduleConfig.night_cutoff_hour * 60 + alphaScheduleConfig.night_cutoff_minute + 5;
        if (totalMinutesNow >= nightTrigger && lastAutoAlphaNightDate !== nightShiftDate) {
            lastAutoAlphaNightDate = nightShiftDate;
            const cNight = await runAutoAlphaGenerator(null, null, 'NIGHT');
            if (cNight > 0) console.log(`[AUTO-ALPHA MAGANG/YAYASAN Shift ${nightShiftDate}] Tercatat ${cNight} baris ALPHA.`);
        }
    } catch (err) {
        console.error('[AUTO-ALPHA SCHEDULER ERROR]:', err.message);
    }
}, 60 * 1000);

app.get('/approval-cuti', requireLogin, (req, res) => {
    res.render('approval_cuti.html');
});

async function fetchMyPengajuanHistory(req) {
    const activeUser = getActiveSessionUser(req) || {};
    const role = normalizeRole(activeUser.role || activeUser.user_role);
    const isAdminAll = ['superadmin', 'hrd', 'admin'].includes(role) && String(req.query.all || '').trim() === '1';

    const empId = parseInt(req.query.karyawan_id || activeUser.karyawan_id || activeUser.id || '', 10) || null;
    const nik = String(req.query.nik || activeUser.nik || '').trim();
    const nama = String(req.query.nama_lengkap || activeUser.nama_lengkap || activeUser.username || '').trim();

    let sql = `
        SELECT
            p.id,
            p.karyawan_id,
            COALESCE(p.jenis, 'Cuti') AS jenis,
            TO_CHAR(p.tgl_mulai, 'YYYY-MM-DD') AS tgl_mulai,
            TO_CHAR(p.tgl_selesai, 'YYYY-MM-DD') AS tgl_selesai,
            COALESCE(p.jumlah_hari, 1)::int AS jumlah_hari,
            COALESCE(p.keterangan, '-') AS keterangan,
            COALESCE(p.jalur, 'General') AS jalur,
            COALESCE(p.status_atasan_1, 'Pending') AS status_atasan_1,
            COALESCE(p.status_atasan_2, to_jsonb(p)->>'status_atasan', 'Pending') AS status_atasan_2,
            COALESCE(p.status_hrd, 'Pending') AS status_hrd,
            COALESCE(p.cuti_terpotong, false) AS cuti_terpotong,
            COALESCE(k.nik, '-') AS nik,
            COALESCE(k.nama_lengkap, '-') AS nama_lengkap,
            COALESCE(k.jabatan, '-') AS jabatan,
            COALESCE(k.departemen, '-') AS departemen,
            COALESCE(k.jatah_cuti, 12)::int AS sisa_cuti
        FROM pengajuan_cuti p
        LEFT JOIN karyawan k ON p.karyawan_id = k.id
        WHERE 1=1
    `;
    const params = [];

    if (!isAdminAll) {
        const conds = [];
        if (empId) {
            params.push(empId);
            conds.push(`p.karyawan_id = $${params.length}`);
        }
        if (nik) {
            params.push(nik);
            conds.push(`LOWER(TRIM(COALESCE(k.nik, ''))) = LOWER($${params.length})`);
        }
        if (nama) {
            params.push(nama);
            conds.push(`LOWER(TRIM(COALESCE(k.nama_lengkap, ''))) = LOWER($${params.length})`);
        }
        if (conds.length > 0) {
            sql += ` AND (${conds.join(' OR ')})`;
        }
    }

    sql += ` ORDER BY p.id DESC LIMIT 200`;
    const result = await pool.query(sql, params);
    return result.rows;
}

async function handleSelfChangePassword(req, res) {
    const b = req.body || {};
    const activeUser = getActiveSessionUser(req) || {};

    const oldPassword = String(
        b.password_lama ?? b.current_password ?? b.old_password ?? b.passwordLama ?? ''
    ).trim();
    const newPassword = String(
        b.password_baru ?? b.new_password ?? b.passwordBaru ?? ''
    ).trim();
    const confirmPassword = b.konfirmasi_password ?? b.confirm_password ?? b.password_baru_konfirmasi ?? null;

    if (!oldPassword || !newPassword) {
        return res.json({ success: false, message: 'Password lama dan password baru wajib diisi.' });
    }
    if (confirmPassword !== null && String(confirmPassword).trim() !== newPassword) {
        return res.json({ success: false, message: 'Konfirmasi password baru tidak cocok.' });
    }
    if (newPassword.length < 4) {
        return res.json({ success: false, message: 'Password baru minimal 4 karakter.' });
    }

    const empId = parseInt(b.karyawan_id || b.id || activeUser.karyawan_id || activeUser.id || '', 10) || null;
    const nik = String(b.nik || activeUser.nik || '').trim();
    const username = String(b.username || activeUser.username || '').trim();

    try {
        await pool.query(`ALTER TABLE karyawan ADD COLUMN IF NOT EXISTS password VARCHAR(255) DEFAULT 'sangwan2027'`);

        const conds = [];
        const params = [];

        if (empId) {
            params.push(empId);
            conds.push(`id = $${params.length}`);
        }
        if (nik) {
            params.push(nik);
            conds.push(`LOWER(TRIM(COALESCE(nik, ''))) = LOWER($${params.length})`);
        }
        if (username) {
            params.push(username);
            conds.push(`(LOWER(TRIM(COALESCE(username, ''))) = LOWER($${params.length}) OR LOWER(TRIM(COALESCE(nama_lengkap, ''))) = LOWER($${params.length}))`);
        }

        if (conds.length === 0) {
            return res.json({ success: false, message: 'Identitas karyawan pada sesi tidak ditemukan.' });
        }

        const empRes = await pool.query(
            `SELECT id, password
             FROM karyawan
             WHERE (${conds.join(' OR ')})
               AND COALESCE(is_active, true) = true
             ORDER BY id ASC
             LIMIT 1`,
            params
        );

        if (empRes.rows.length > 0) {
            const emp = empRes.rows[0];
            if (!emp.password || String(emp.password) !== oldPassword) {
                return res.json({ success: false, message: 'Password lama tidak sesuai.' });
            }

            await pool.query(
                `UPDATE karyawan SET password = $1 WHERE id = $2`,
                [newPassword, emp.id]
            );

            return res.json({ success: true, message: 'Password mandiri karyawan berhasil diperbarui.' });
        }

        const userConds = [];
        const userParams = [];
        if (username) {
            userParams.push(username);
            userConds.push(`LOWER(TRIM(COALESCE(username, ''))) = LOWER($${userParams.length})`);
        }
        if (empId) {
            userParams.push(empId);
            userConds.push(`id = $${userParams.length}`);
        }

        if (userConds.length > 0) {
            const uRes = await pool.query(
                `SELECT id, password FROM users WHERE (${userConds.join(' OR ')}) LIMIT 1`,
                userParams
            );
            if (uRes.rows.length > 0) {
                if (String(uRes.rows[0].password) !== oldPassword) {
                    return res.json({ success: false, message: 'Password lama tidak sesuai.' });
                }
                await pool.query(`UPDATE users SET password = $1 WHERE id = $2`, [newPassword, uRes.rows[0].id]);
                return res.json({ success: true, message: 'Password berhasil diperbarui.' });
            }
        }

        return res.json({ success: false, message: 'Data akun karyawan tidak ditemukan.' });
    } catch (err) {
        console.error('Error ganti password mandiri:', err.message);
        return res.status(500).json({ success: false, message: 'Terjadi kesalahan saat mengubah password.' });
    }
}

app.post([
    '/api/karyawan/change-password',
    '/api/karyawan/ganti-password',
    '/api/change-password',
    '/change-password'
], requireLogin, handleSelfChangePassword);

app.put([
    '/api/karyawan/change-password',
    '/api/karyawan/ganti-password',
    '/api/change-password',
    '/change-password'
], requireLogin, handleSelfChangePassword);

app.get('/api/pengajuan/my-history', requireLogin, async (req, res) => {
    try {
        const rows = await fetchMyPengajuanHistory(req);
        return res.json({ success: true, data: rows });
    } catch (err) {
        console.error('Error GET /api/pengajuan/my-history:', err.message);
        return res.status(500).json({ success: false, message: 'Gagal memuat riwayat pengajuan.' });
    }
});

app.get('/api/pengajuan/riwayat-saya', requireLogin, async (req, res) => {
    try {
        const rows = await fetchMyPengajuanHistory(req);
        return res.json({ success: true, data: rows });
    } catch (err) {
        console.error('Error GET /api/pengajuan/riwayat-saya:', err.message);
        return res.status(500).json({ success: false, message: 'Gagal memuat riwayat pengajuan.' });
    }
});

app.delete('/api/pengajuan/delete/:id', requireLogin, async (req, res) => {
    const id = parseInt(req.params.id, 10);
    if (!id) {
        return res.json({ success: false, message: 'ID pengajuan tidak valid.' });
    }

    const client = await pool.connect();
    try {
        await client.query('BEGIN');

        const found = await client.query(
            `SELECT * FROM pengajuan_cuti WHERE id = $1 FOR UPDATE`,
            [id]
        );

        if (found.rows.length === 0) {
            await client.query('ROLLBACK');
            return res.json({ success: false, message: 'Data pengajuan tidak ditemukan.' });
        }

        const row = found.rows[0];
        const s1 = String(row.status_atasan_1 || 'Pending').toLowerCase();
        const s2 = String(row.status_atasan_2 || row.status_atasan || 'Pending').toLowerCase();
        const shrd = String(row.status_hrd || 'Pending').toLowerCase();

        if (s1 !== 'pending' || s2 !== 'pending' || shrd !== 'pending') {
            await client.query('ROLLBACK');
            return res.json({ success: false, message: 'Pengajuan sudah diproses dan tidak bisa dibatalkan.' });
        }

        if (row.cuti_terpotong && row.karyawan_id) {
            const hari = Math.max(1, parseInt(row.jumlah_hari, 10) || 1);
            await client.query(
                `UPDATE karyawan SET jatah_cuti = COALESCE(jatah_cuti, 0) + $1 WHERE id = $2`,
                [hari, row.karyawan_id]
            );
        }

        await client.query(`DELETE FROM pengajuan_cuti WHERE id = $1`, [id]);
        await client.query('COMMIT');

        return res.json({ success: true, message: 'Pengajuan berhasil dibatalkan.' });
    } catch (err) {
        await client.query('ROLLBACK');
        console.error('Error DELETE /api/pengajuan/delete/:id:', err.message);
        return res.status(500).json({ success: false, message: 'Gagal membatalkan pengajuan.' });
    } finally {
        client.release();
    }
});

app.get('/api/pengajuan/list', requireLogin, async (req, res) => {
    try {
        const result = await pool.query(`
            SELECT
                p.*,
                TO_CHAR(p.tgl_mulai, 'YYYY-MM-DD') AS tgl_mulai_fmt,
                TO_CHAR(p.tgl_selesai, 'YYYY-MM-DD') AS tgl_selesai_fmt,
                k.nik,
                k.nama_lengkap,
                COALESCE(k.jabatan, '-') AS jabatan,
                COALESCE(k.departemen, '-') AS departemen
            FROM pengajuan_cuti p
            LEFT JOIN karyawan k ON p.karyawan_id = k.id
            ORDER BY p.id DESC
            LIMIT 200
        `);

        const rows = result.rows.map(r => {
            const s1 = r.status_atasan_1 || 'Pending';
            const s2 = r.status_atasan_2 || r.status_atasan || 'Pending';
            const shrd = r.status_hrd || 'Pending';
            return {
                ...r,
                tgl_mulai: r.tgl_mulai_fmt || r.tgl_mulai,
                tgl_selesai: r.tgl_selesai_fmt || r.tgl_selesai,
                status_atasan_1: s1,
                status_atasan_2: s2,
                status_atasan: s2,
                status_hrd: shrd
            };
        });

        return res.json({ success: true, data: rows });
    } catch (err) {
        console.error('Error GET /api/pengajuan/list:', err.message);
        return res.status(500).json({ success: false, message: 'Gagal memuat data pengajuan' });
    }
});

app.get('/api/pengajuan/list-supervisor', requireLogin, async (req, res) => {
    try {
        const result = await pool.query(`
            SELECT
                p.*,
                TO_CHAR(p.tgl_mulai, 'YYYY-MM-DD') AS tgl_mulai_fmt,
                TO_CHAR(p.tgl_selesai, 'YYYY-MM-DD') AS tgl_selesai_fmt,
                k.nik,
                k.nama_lengkap,
                COALESCE(k.jabatan, '-') AS jabatan,
                COALESCE(k.departemen, '-') AS departemen
            FROM pengajuan_cuti p
            LEFT JOIN karyawan k ON p.karyawan_id = k.id
            WHERE COALESCE(p.jalur, '') ILIKE '%spv%'
               OR COALESCE(p.jalur, '') ILIKE '%supervisor%'
               OR COALESCE(p.jalur, '') ILIKE '%leader%'
               OR COALESCE(k.jabatan, '') ILIKE '%spv%'
               OR COALESCE(k.jabatan, '') ILIKE '%supervisor%'
               OR COALESCE(k.jabatan, '') ILIKE '%leader%'
            ORDER BY p.id DESC
            LIMIT 200
        `);

        const rows = result.rows.map(r => {
            const s2 = r.status_atasan_2 || r.status_atasan || 'Pending';
            const shrd = r.status_hrd || 'Pending';
            return {
                ...r,
                tgl_mulai: r.tgl_mulai_fmt || r.tgl_mulai,
                tgl_selesai: r.tgl_selesai_fmt || r.tgl_selesai,
                status_atasan_2: s2,
                status_hrd: shrd
            };
        });

        return res.json({ success: true, data: rows });
    } catch (err) {
        console.error('Error GET /api/pengajuan/list-supervisor:', err.message);
        return res.status(500).json({ success: false, message: 'Gagal memuat data pengajuan supervisor' });
    }
});

app.put('/api/pengajuan/approve/:id', requireLogin, async (req, res) => {
    const id = parseInt(req.params.id, 10);
    const { tahap, status } = req.body || {};

    const allowedTahap = ['atasan_1', 'atasan_2', 'hrd'];
    const allowedStatus = ['Approved', 'Rejected', 'Pending'];

    if (!id || !allowedTahap.includes(tahap) || !allowedStatus.includes(status)) {
        return res.json({ success: false, message: 'Parameter tahap atau status tidak valid.' });
    }

    const client = await pool.connect();
    try {
        await client.query('BEGIN');

        const beforeRes = await client.query(
            `SELECT * FROM pengajuan_cuti WHERE id = $1 FOR UPDATE`,
            [id]
        );

        if (beforeRes.rows.length === 0) {
            await client.query('ROLLBACK');
            return res.json({ success: false, message: 'Data pengajuan tidak ditemukan.' });
        }

        const beforeRow = beforeRes.rows[0];
        const wasFullyApproved =
            String(beforeRow.status_atasan_1 || 'Pending').toLowerCase() === 'approved' &&
            String(beforeRow.status_atasan_2 || 'Pending').toLowerCase() === 'approved' &&
            String(beforeRow.status_hrd || 'Pending').toLowerCase() === 'approved';

        let updateSql = '';
        if (tahap === 'atasan_1') {
            updateSql = `UPDATE pengajuan_cuti SET status_atasan_1 = $1 WHERE id = $2 RETURNING *`;
        } else if (tahap === 'atasan_2') {
            updateSql = `UPDATE pengajuan_cuti SET status_atasan_2 = $1 WHERE id = $2 RETURNING *`;
        } else {
            updateSql = `UPDATE pengajuan_cuti SET status_hrd = $1 WHERE id = $2 RETURNING *`;
        }

        const updRes = await client.query(updateSql, [status, id]);
        const row = updRes.rows[0];

        const s1 = String(row.status_atasan_1 || 'Pending').toLowerCase();
        const s2 = String(row.status_atasan_2 || 'Pending').toLowerCase();
        const shrd = String(row.status_hrd || 'Pending').toLowerCase();

        const isFullyApproved = s1 === 'approved' && s2 === 'approved' && shrd === 'approved';
        const isCutiJenis = String(row.jenis || '').toLowerCase().includes('cuti');
        const hariDipakai = Math.max(1, parseInt(row.jumlah_hari, 10) || 1);

        let sisaCutiTerbaru = null;
        let infoPotongCuti = '';

        if (isFullyApproved) {
            await syncAbsensiFromApprovedPengajuan(client, row);

            if (isCutiJenis && !row.cuti_terpotong && row.karyawan_id) {
                const empRes = await client.query(
                    `UPDATE karyawan
                     SET jatah_cuti = GREATEST(0, COALESCE(jatah_cuti, 12) - $1)
                     WHERE id = $2
                     RETURNING jatah_cuti`,
                    [hariDipakai, row.karyawan_id]
                );

                await client.query(
                    `UPDATE pengajuan_cuti SET cuti_terpotong = true WHERE id = $1`,
                    [id]
                );

                sisaCutiTerbaru = empRes.rows[0]?.jatah_cuti ?? null;
                infoPotongCuti = ` Jatah cuti terpotong ${hariDipakai} hari (sisa: ${sisaCutiTerbaru} hari).`;
            }
        } else if (wasFullyApproved && !isFullyApproved && isCutiJenis && row.cuti_terpotong && row.karyawan_id) {
            const restoreRes = await client.query(
                `UPDATE karyawan
                 SET jatah_cuti = COALESCE(jatah_cuti, 0) + $1
                 WHERE id = $2
                 RETURNING jatah_cuti`,
                [hariDipakai, row.karyawan_id]
            );

            await client.query(
                `UPDATE pengajuan_cuti SET cuti_terpotong = false WHERE id = $1`,
                [id]
            );

            sisaCutiTerbaru = restoreRes.rows[0]?.jatah_cuti ?? null;
            infoPotongCuti = ` Jatah cuti dikembalikan ${hariDipakai} hari (sisa: ${sisaCutiTerbaru} hari).`;
        }

        await client.query('COMMIT');

        return res.json({
            success: true,
            message: `Pengajuan berhasil di-${status} untuk tahap ${tahap.toUpperCase()}.${infoPotongCuti}`,
            sisa_cuti: sisaCutiTerbaru,
            data: row
        });
    } catch (err) {
        await client.query('ROLLBACK');
        console.error('Error PUT /api/pengajuan/approve/:id:', err.message);
        return res.status(500).json({ success: false, message: 'Gagal memproses approval dan pemotongan cuti.' });
    } finally {
        client.release();
    }
});

async function handleCreatePengajuan(req, res, forcedJenis = '') {
    const b = req.body || {};
    const karyawanId = parseInt(b.karyawan_id || (req.user && req.user.id), 10) || null;

    const rawJenis = forcedJenis || b.jenis || b.jenis_pengajuan || b.tipe || b.kategori || 'Cuti';
    const kategoriCuti = String(b.kategori_cuti || '').trim();
    const jenisFinal = kategoriCuti
        ? `${String(rawJenis).trim()} - ${kategoriCuti}`
        : String(rawJenis || 'Cuti').trim();

    const tglMulai = String(b.tgl_mulai || b.tanggal_mulai || b.dari_tanggal || b.tanggal || '').trim();
    const tglSelesai = String(b.tgl_selesai || b.tanggal_selesai || b.sampai_tanggal || tglMulai).trim();

    if (!tglMulai) {
        return res.status(400).json({ success: false, message: 'Tanggal pengajuan wajib diisi.' });
    }

    const startD = new Date(`${tglMulai}T00:00:00`);
    const endD = new Date(`${tglSelesai || tglMulai}T00:00:00`);
    let jumlahHari = parseInt(b.jumlah_hari || b.durasi_hari, 10);
    if (!jumlahHari || jumlahHari < 1) {
        if (!Number.isNaN(startD.getTime()) && !Number.isNaN(endD.getTime())) {
            const diffDays = Math.round((endD - startD) / (1000 * 60 * 60 * 24)) + 1;
            jumlahHari = Math.max(1, diffDays);
        } else {
            jumlahHari = 1;
        }
    }

    const alasan = String(b.alasan || '').trim();
    const catatan = String(b.catatan || b.keterangan || '').trim();
    const keteranganGabungan = alasan && catatan && alasan !== catatan
        ? `${alasan} (${catatan})`
        : (alasan || catatan || '-');

    const jalur = String(b.jalur || 'General').trim() || 'General';

    try {
        const ins = await pool.query(
            `INSERT INTO pengajuan_cuti (
                karyawan_id, jenis, tgl_mulai, tgl_selesai, jumlah_hari,
                keterangan, jalur, status_atasan_1, status_atasan_2, status_hrd
             )
             VALUES ($1, $2, $3::date, $4::date, $5, $6, $7, 'Pending', 'Pending', 'Pending')
             RETURNING *`,
            [
                karyawanId,
                jenisFinal,
                tglMulai,
                tglSelesai || tglMulai,
                jumlahHari,
                keteranganGabungan,
                jalur
            ]
        );

        return res.json({
            success: true,
            message: `Pengajuan "${jenisFinal}" (${jumlahHari} hari) berhasil dikirim.`,
            data: ins.rows[0]
        });
    } catch (err) {
        console.error('Error POST pengajuan:', err.message);
        return res.status(500).json({ success: false, message: 'Gagal menyimpan pengajuan ke database.' });
    }
}

app.post(['/api/pengajuan', '/api/pengajuan/ajukan'], requireLogin, (req, res) => handleCreatePengajuan(req, res));
app.post('/api/pengajuan/cuti', requireLogin, (req, res) => handleCreatePengajuan(req, res, 'Cuti'));
app.post('/api/pengajuan/izin', requireLogin, (req, res) => handleCreatePengajuan(req, res, 'Izin'));

// === RUTE HALAMAN MENU SIDEBAR (TANPA DUPLIKASI /manajemen-user) ===
const sidebarPageRoutes = [
    {
        path: '/karyawan-resign',
        template: 'karyawan_resign.html',
        title: 'Karyawan Resign',
        roles: ['superadmin', 'hrd', 'admin']
    },
    {
        path: '/departemen-jabatan',
        template: 'departemen_admin.html',
        title: 'Departemen & Jabatan',
        roles: ['superadmin', 'hrd', 'admin']
    },
    {
        path: '/manajemen-kontrak',
        template: 'manajemen_kontrak.html',
        title: 'Manajemen Kontrak',
        roles: ['superadmin', 'hrd', 'admin']
    },
    {
        path: '/kpi-admin',
        template: 'kpi_admin.html',
        title: 'Dashboard & Laporan KPI',
        roles: ['superadmin', 'hrd', 'admin', 'direktur', 'manager']
    },
    {
        path: '/quiz-karyawan',
        template: 'quiz_karyawan.html',
        title: 'Quiz KPI Karyawan',
        roles: ['superadmin', 'hrd', 'admin', 'direktur', 'manager', 'supervisor', 'karyawan', 'operator', 'staff', 'user']
    }
];

sidebarPageRoutes.forEach(r => {
    app.get(r.path, requireRoles(...r.roles), (req, res) => {
        const activeUser = getActiveSessionUser(req);
        const canInputKpi = canInputOrManageKpi(req);

        res.render(r.template, {
            page_title: r.title,
            currentUser: activeUser,
            can_input_kpi: canInputKpi,
            is_viewer_only: !canInputKpi
        }, (err, html) => {
            if (err) {
                return res.status(200).send(`
                    <!DOCTYPE html>
                    <html lang="id">
                    <head>
                        <meta charset="UTF-8">
                        <title>${r.title} - HRIS APP</title>
                        <link href="https://cdn.jsdelivr.net/npm/bootstrap@5.3.0/dist/css/bootstrap.min.css" rel="stylesheet">
                    </head>
                    <body class="bg-light p-4">
                        <div class="container">
                            <div class="card shadow-sm border-0 p-4 rounded-4">
                                <h5 class="fw-bold mb-2">${r.title}</h5>
                                <p class="text-muted small mb-3">Route <code>${r.path}</code> sudah aktif di server.</p>
                                <a href="/master-karyawan" class="btn btn-primary btn-sm fw-semibold">Kembali ke Master Karyawan</a>
                            </div>
                        </div>
                    </body>
                    </html>
                `);
            }
            return res.send(html);
        });
    });
});

// === ENDPOINT KARYAWAN RESIGN (LIST & REAKTIVASI) ===
app.get('/api/karyawan-resign', requireRoles('superadmin', 'hrd', 'admin'), async (req, res) => {
    const search = (req.query.search || '').trim();

    try {
        await pool.query(`
            ALTER TABLE karyawan
                ADD COLUMN IF NOT EXISTS tgl_resign DATE,
                ADD COLUMN IF NOT EXISTS alasan_resign TEXT
        `);

        let sql = `
            SELECT
                id,
                COALESCE(nik, '-') AS nik,
                COALESCE(nip, '') AS nip,
                COALESCE(nama_lengkap, '-') AS nama_lengkap,
                COALESCE(jenis_kelamin, '-') AS jenis_kelamin,
                COALESCE(jabatan, '-') AS jabatan,
                COALESCE(departemen, '-') AS departemen,
                UPPER(TRIM(COALESCE(NULLIF(status_karyawan, ''), NULLIF(status_kepegawaian, ''), 'PKWT'))) AS status_karyawan,
                TO_CHAR(tgl_diterima, 'YYYY-MM-DD') AS tgl_diterima,
                TO_CHAR(tgl_resign, 'YYYY-MM-DD') AS tgl_resign,
                COALESCE(alasan_resign, '-') AS alasan_resign
            FROM karyawan
            WHERE COALESCE(is_active, true) = false
        `;
        const params = [];

        if (search) {
            params.push(`%${search}%`);
            sql += ` AND (
                COALESCE(nama_lengkap, '') ILIKE $${params.length}
                OR COALESCE(nik, '') ILIKE $${params.length}
                OR COALESCE(nip, '') ILIKE $${params.length}
                OR COALESCE(jabatan, '') ILIKE $${params.length}
                OR COALESCE(departemen, '') ILIKE $${params.length}
            )`;
        }

        sql += ` ORDER BY tgl_resign DESC NULLS LAST, id DESC`;

        const result = await pool.query(sql, params);
        return res.json({ success: true, data: result.rows });
    } catch (err) {
        console.error('Error GET /api/karyawan-resign:', err.message);
        return res.status(500).json({ success: false, message: 'Gagal memuat data karyawan resign.' });
    }
});

app.put('/api/karyawan/:id/resign', requireRoles('superadmin', 'hrd', 'admin'), async (req, res) => {
    const empId = parseInt(req.params.id, 10);
    const tglResign = (req.body.tgl_resign || '').trim() || null;
    const alasanResign = (req.body.alasan_resign || '').trim() || 'Resign';

    if (!empId) return res.json({ success: false, message: 'ID karyawan tidak valid.' });

    try {
        await pool.query(
            `ALTER TABLE karyawan
             ADD COLUMN IF NOT EXISTS tgl_resign DATE,
             ADD COLUMN IF NOT EXISTS alasan_resign TEXT`
        );

        await pool.query(
            `UPDATE karyawan
             SET is_active = false,
                 tgl_resign = COALESCE($1::date, CURRENT_DATE),
                 alasan_resign = $2
             WHERE id = $3`,
            [tglResign, alasanResign, empId]
        );

        return res.json({ success: true, message: 'Status karyawan berhasil dipindahkan ke Karyawan Resign.' });
    } catch (err) {
        console.error('Error PUT /api/karyawan/:id/resign:', err.message);
        return res.status(500).json({ success: false, message: 'Gagal memproses resign karyawan.' });
    }
});

app.put('/api/karyawan/:id/aktifkan-kembali', requireRoles('superadmin', 'hrd', 'admin'), async (req, res) => {
    const empId = parseInt(req.params.id, 10);
    if (!empId) return res.json({ success: false, message: 'ID karyawan tidak valid.' });

    try {
        await pool.query(
            `UPDATE karyawan
             SET is_active = true,
                 tgl_resign = NULL,
                 alasan_resign = NULL
             WHERE id = $1`,
            [empId]
        );

        return res.json({ success: true, message: 'Karyawan berhasil diaktifkan kembali ke daftar aktif.' });
    } catch (err) {
        console.error('Error PUT /api/karyawan/:id/aktifkan-kembali:', err.message);
        return res.status(500).json({ success: false, message: 'Gagal mengaktifkan kembali karyawan.' });
    }
});

// === AUTO-MIGRASI MASTER DEPARTEMEN & JABATAN ===
let deptJabatanReadyPromise = null;

async function ensureMasterDeptJabatan() {
    if (deptJabatanReadyPromise) {
        return deptJabatanReadyPromise;
    }

    deptJabatanReadyPromise = (async () => {
        try {
            await pool.query(`
                CREATE TABLE IF NOT EXISTS master_departemen (
                    id SERIAL PRIMARY KEY,
                    kode_dept VARCHAR(30),
                    nama_departemen VARCHAR(100) UNIQUE NOT NULL,
                    keterangan TEXT,
                    created_at TIMESTAMP DEFAULT NOW()
                );
            `);

            await pool.query(`
                CREATE TABLE IF NOT EXISTS master_jabatan (
                    id SERIAL PRIMARY KEY,
                    departemen_id INT REFERENCES master_departemen(id) ON DELETE SET NULL,
                    nama_jabatan VARCHAR(100) UNIQUE NOT NULL,
                    level_jabatan VARCHAR(50),
                    keterangan TEXT,
                    created_at TIMESTAMP DEFAULT NOW()
                );
            `);

            await pool.query(`
                INSERT INTO master_departemen (nama_departemen)
                SELECT DISTINCT TRIM(departemen)
                FROM karyawan
                WHERE departemen IS NOT NULL AND TRIM(departemen) NOT IN ('', '-')
                ON CONFLICT (nama_departemen) DO NOTHING;
            `);

            await pool.query(`
                INSERT INTO master_jabatan (nama_jabatan)
                SELECT DISTINCT TRIM(jabatan)
                FROM karyawan
                WHERE jabatan IS NOT NULL AND TRIM(jabatan) NOT IN ('', '-')
                ON CONFLICT (nama_jabatan) DO NOTHING;
            `);
        } catch (err) {
            deptJabatanReadyPromise = null;
            console.error('Warning ensureMasterDeptJabatan:', err.message);
        }
    })();

    return deptJabatanReadyPromise;
}
ensureMasterDeptJabatan();

app.get('/api/departemen', requireLogin, async (req, res) => {
    try {
        await ensureMasterDeptJabatan();
        const result = await pool.query(`
            SELECT
                d.id,
                COALESCE(d.kode_dept, '-') AS kode_dept,
                d.nama_departemen,
                COALESCE(d.keterangan, '') AS keterangan,
                COUNT(k.id)::int AS jumlah_karyawan
            FROM master_departemen d
            LEFT JOIN karyawan k
                ON UPPER(TRIM(COALESCE(k.departemen, ''))) = UPPER(TRIM(d.nama_departemen))
               AND COALESCE(k.is_active, true) = true
            GROUP BY d.id, d.kode_dept, d.nama_departemen, d.keterangan
            ORDER BY d.nama_departemen ASC
        `);
        return res.json({ success: true, data: result.rows });
    } catch (err) {
        console.error('Error GET /api/departemen:', err.message);
        return res.status(500).json({ success: false, message: 'Gagal memuat master departemen.' });
    }
});

app.post('/api/departemen', requireRoles('superadmin', 'hrd', 'admin'), async (req, res) => {
    const kodeDept = (req.body.kode_dept || '').trim().toUpperCase() || null;
    const namaDept = (req.body.nama_departemen || '').trim();
    const keterangan = (req.body.keterangan || '').trim() || null;

    if (!namaDept) return res.json({ success: false, message: 'Nama departemen wajib diisi.' });

    try {
        await ensureMasterDeptJabatan();
        await pool.query(
            `INSERT INTO master_departemen (kode_dept, nama_departemen, keterangan)
             VALUES ($1, $2, $3)
             ON CONFLICT (nama_departemen)
             DO UPDATE SET kode_dept = COALESCE($1, master_departemen.kode_dept), keterangan = COALESCE($3, master_departemen.keterangan)`,
            [kodeDept, namaDept, keterangan]
        );
        return res.json({ success: true, message: `Departemen "${namaDept}" berhasil disimpan.` });
    } catch (err) {
        console.error('Error POST /api/departemen:', err.message);
        return res.status(500).json({ success: false, message: 'Gagal menyimpan departemen.' });
    }
});

app.delete('/api/departemen/:id', requireRoles('superadmin', 'hrd', 'admin'), async (req, res) => {
    const id = parseInt(req.params.id, 10);
    if (!id) return res.json({ success: false, message: 'ID tidak valid.' });
    try {
        await ensureMasterDeptJabatan();
        await pool.query(`DELETE FROM master_departemen WHERE id = $1`, [id]);
        return res.json({ success: true, message: 'Departemen berhasil dihapus.' });
    } catch (err) {
        console.error('Error DELETE /api/departemen/:id:', err.message);
        return res.status(500).json({ success: false, message: 'Gagal menghapus departemen.' });
    }
});

app.get('/api/jabatan', requireLogin, async (req, res) => {
    try {
        await ensureMasterDeptJabatan();
        const result = await pool.query(`
            SELECT
                j.id,
                j.departemen_id,
                COALESCE(d.nama_departemen, '-') AS nama_departemen,
                j.nama_jabatan,
                COALESCE(j.level_jabatan, '-') AS level_jabatan,
                COALESCE(j.keterangan, '') AS keterangan,
                COUNT(k.id)::int AS jumlah_karyawan
            FROM master_jabatan j
            LEFT JOIN master_departemen d ON j.departemen_id = d.id
            LEFT JOIN karyawan k
                ON UPPER(TRIM(COALESCE(k.jabatan, ''))) = UPPER(TRIM(j.nama_jabatan))
               AND COALESCE(k.is_active, true) = true
            GROUP BY j.id, j.departemen_id, d.nama_departemen, j.nama_jabatan, j.level_jabatan, j.keterangan
            ORDER BY j.nama_jabatan ASC
        `);
        return res.json({ success: true, data: result.rows });
    } catch (err) {
        console.error('Error GET /api/jabatan:', err.message);
        return res.status(500).json({ success: false, message: 'Gagal memuat master jabatan.' });
    }
});

app.post('/api/jabatan', requireRoles('superadmin', 'hrd', 'admin'), async (req, res) => {
    const departemenId = parseInt(req.body.departemen_id, 10) || null;
    const namaJabatan = (req.body.nama_jabatan || '').trim();
    const levelJabatan = (req.body.level_jabatan || '').trim() || 'Staff';
    const keterangan = (req.body.keterangan || '').trim() || null;

    if (!namaJabatan) return res.json({ success: false, message: 'Nama jabatan wajib diisi.' });

    try {
        await ensureMasterDeptJabatan();
        await pool.query(
            `INSERT INTO master_jabatan (departemen_id, nama_jabatan, level_jabatan, keterangan)
             VALUES ($1, $2, $3, $4)
             ON CONFLICT (nama_jabatan)
             DO UPDATE SET
                departemen_id = COALESCE($1, master_jabatan.departemen_id),
                level_jabatan = COALESCE($3, master_jabatan.level_jabatan),
                keterangan = COALESCE($4, master_jabatan.keterangan)`,
            [departemenId, namaJabatan, levelJabatan, keterangan]
        );
        return res.json({ success: true, message: `Jabatan "${namaJabatan}" berhasil disimpan.` });
    } catch (err) {
        console.error('Error POST /api/jabatan:', err.message);
        return res.status(500).json({ success: false, message: 'Gagal menyimpan jabatan.' });
    }
});

app.delete('/api/jabatan/:id', requireRoles('superadmin', 'hrd', 'admin'), async (req, res) => {
    const id = parseInt(req.params.id, 10);
    if (!id) return res.json({ success: false, message: 'ID tidak valid.' });
    try {
        await ensureMasterDeptJabatan();
        await pool.query(`DELETE FROM master_jabatan WHERE id = $1`, [id]);
        return res.json({ success: true, message: 'Jabatan berhasil dihapus.' });
    } catch (err) {
        console.error('Error DELETE /api/jabatan/:id:', err.message);
        return res.status(500).json({ success: false, message: 'Gagal menghapus jabatan.' });
    }
});

app.get('/api/kontrak', requireRoles('superadmin', 'hrd', 'admin'), async (req, res) => {
    const filter = (req.query.filter || 'ALL').trim().toUpperCase();
    const search = (req.query.search || '').trim();

    try {
        let sql = `
            SELECT
                id,
                COALESCE(nik, '-') AS nik,
                COALESCE(nip, '') AS nip,
                COALESCE(nama_lengkap, '-') AS nama_lengkap,
                COALESCE(jabatan, '-') AS jabatan,
                COALESCE(departemen, '-') AS departemen,
                UPPER(TRIM(COALESCE(NULLIF(status_karyawan, ''), NULLIF(status_kepegawaian, ''), 'PKWT'))) AS status_karyawan,
                TO_CHAR(tgl_diterima, 'YYYY-MM-DD') AS tgl_diterima,
                TO_CHAR(tgl_habis_kontrak, 'YYYY-MM-DD') AS tgl_habis_kontrak,
                CASE
                    WHEN tgl_habis_kontrak IS NULL THEN NULL
                    ELSE (tgl_habis_kontrak - CURRENT_DATE)::int
                END AS sisa_hari
            FROM karyawan
            WHERE COALESCE(is_active, true) = true
              AND UPPER(TRIM(COALESCE(NULLIF(status_karyawan, ''), NULLIF(status_kepegawaian, ''), 'PKWT'))) IN ('PKWT', 'KONTRAK', 'MAGANG', 'YAYASAN')
        `;
        const params = [];

        if (filter === 'EXPIRING') {
            sql += ` AND tgl_habis_kontrak IS NOT NULL AND tgl_habis_kontrak >= CURRENT_DATE AND tgl_habis_kontrak <= (CURRENT_DATE + INTERVAL '30 days')`;
        } else if (filter === 'EXPIRED') {
            sql += ` AND tgl_habis_kontrak IS NOT NULL AND tgl_habis_kontrak < CURRENT_DATE`;
        } else if (filter === 'UNSET') {
            sql += ` AND tgl_habis_kontrak IS NULL`;
        }

        if (search) {
            params.push(`%${search}%`);
            sql += ` AND (
                COALESCE(nama_lengkap, '') ILIKE $${params.length}
                OR COALESCE(nik, '') ILIKE $${params.length}
                OR COALESCE(nip, '') ILIKE $${params.length}
                OR COALESCE(jabatan, '') ILIKE $${params.length}
                OR COALESCE(departemen, '') ILIKE $${params.length}
            )`;
        }

        sql += ` ORDER BY tgl_habis_kontrak ASC NULLS LAST, nama_lengkap ASC`;

        const result = await pool.query(sql, params);
        return res.json({ success: true, data: result.rows });
    } catch (err) {
        console.error('Error GET /api/kontrak:', err.message);
        return res.status(500).json({ success: false, message: 'Gagal memuat data manajemen kontrak.' });
    }
});

app.put('/api/kontrak/:id/update', requireRoles('superadmin', 'hrd', 'admin'), async (req, res) => {
    const empId = parseInt(req.params.id, 10);
    const { status_karyawan, tgl_habis_kontrak } = req.body;

    if (!empId) return res.json({ success: false, message: 'ID karyawan tidak valid.' });

    const cleanStatus = (status_karyawan || 'PKWT').trim().toUpperCase();
    const cleanTgl = cleanStatus === 'PKWTT' ? null : ((tgl_habis_kontrak || '').trim() || null);

    try {
        await pool.query(
            `UPDATE karyawan
             SET status_karyawan = $1,
                 status_kepegawaian = $1,
                 tgl_habis_kontrak = $2::date
             WHERE id = $3`,
            [cleanStatus, cleanTgl, empId]
        );

        return res.json({
            success: true,
            message: cleanStatus === 'PKWTT'
                ? 'Status karyawan berhasil diangkat menjadi PKWTT (Tetap).'
                : `Kontrak karyawan (${cleanStatus}) berhasil diperbarui s/d ${cleanTgl || '-'}.`
        });
    } catch (err) {
        console.error('Error PUT /api/kontrak/:id/update:', err.message);
        return res.status(500).json({ success: false, message: 'Gagal memperbarui kontrak karyawan.' });
    }
});

// === AUTO-MIGRASI & ENDPOINT MANAJEMEN KPI + BANK SOAL QUIZ OTOMATIS ===
let kpiSchemaReadyPromise = null;

let quizRulesConfig = {
    frekuensi_per_bulan: 2,
    jumlah_soal_per_quiz: 20,
    soal_sikap: 7,
    soal_produktivitas: 7,
    soal_kualitas: 6,
    aktif_untuk_karyawan: true
};

const SAMPLE_QUIZ_QUESTIONS = [
    { aspek: 'SIKAP', pertanyaan: 'Ketika instruksi kerja baru diberikan oleh atasan atau leader, sikap terbaik Anda adalah...', opsi_a: 'Menanyakan poin penting yang belum jelas lalu menjalankan sesuai SOP', opsi_b: 'Menunda sampai diingatkan kembali', opsi_c: 'Mengerjakan dengan cara sendiri tanpa konfirmasi', opsi_d: 'Mengeluh ke rekan kerja sebelum mencoba', jawaban_benar: 'A', bobot: 1 },
    { aspek: 'SIKAP', pertanyaan: 'Bagaimana tindakan Anda saat melihat area kerja kotor atau alat kerja tidak pada tempatnya (prinsip 5S)?', opsi_a: 'Merapikan dan membersihkannya segera sesuai standar 5S', opsi_b: 'Membiarkannya karena bukan shift Anda', opsi_c: 'Menunggu petugas kebersihan saja', opsi_d: 'Melangkahinya saja agar cepat selesai', jawaban_benar: 'A', bobot: 1 },
    { aspek: 'SIKAP', pertanyaan: 'Jika Anda berhalangan hadir atau terlambat karena kendala darurat, langkah yang tepat adalah...', opsi_a: 'Menginformasikan ke atasan/HRD secepatnya beserta alasan yang jelas', opsi_b: 'Tidak memberi kabar dan baru menjelaskan minggu depan', opsi_c: 'Menitip pesan lisan tidak resmi saja', opsi_d: 'Mematikan ponsel agar tidak dihubungi', jawaban_benar: 'A', bobot: 1 },
    { aspek: 'SIKAP', pertanyaan: 'Dalam kerja sama tim di area kerja, sikap yang paling mendukung kelancaran proses adalah...', opsi_a: 'Komunikasi terbuka, saling mendukung, dan menjaga etika', opsi_b: 'Bekerja sendiri tanpa peduli target tim', opsi_c: 'Menyalahkan rekan saat ada kendala', opsi_d: 'Menyimpan informasi penting yang dibutuhkan tim', jawaban_benar: 'A', bobot: 1 },
    { aspek: 'SIKAP', pertanyaan: 'Penggunaan Alat Pelindung Diri (APD) selama di area operasional seharusnya dilakukan...', opsi_a: 'Secara konsisten sejak masuk area kerja hingga selesai', opsi_b: 'Hanya saat ada kunjungan manajemen atau tamu', opsi_c: 'Hanya saat terasa tidak nyaman', opsi_d: 'Opsional jika pekerjaan terlihat ringan', jawaban_benar: 'A', bobot: 1 },
    { aspek: 'SIKAP', pertanyaan: 'Ketika menerima masukan atau koreksi atas hasil kerja, respons yang profesional adalah...', opsi_a: 'Menerima dengan terbuka dan menjadikannya bahan perbaikan', opsi_b: 'Membela diri tanpa memeriksa fakta kerja', opsi_c: 'Merasa tersinggung dan enggan berdiskusi', opsi_d: 'Mengabaikan catatan evaluasi tersebut', jawaban_benar: 'A', bobot: 1 },
    { aspek: 'SIKAP', pertanyaan: 'Kedisiplinan waktu saat jam masuk, istirahat, dan pulang kerja mencerminkan...', opsi_a: 'Komitmen dan tanggung jawab profesional terhadap pekerjaan', opsi_b: 'Formalitas administratif semata', opsi_c: 'Sesuai mood harian saja', opsi_d: 'Tergantung pengawasan langsung', jawaban_benar: 'A', bobot: 1 },

    { aspek: 'PRODUKTIVITAS', pertanyaan: 'Untuk menjaga target output harian tetap tercapai tanpa terburu-buru, langkah awal yang tepat adalah...', opsi_a: 'Mempersiapkan material, alat, dan urutan kerja sebelum mulai', opsi_b: 'Langsung bekerja tanpa mengecek kebutuhan material', opsi_c: 'Menumpuk pekerjaan di akhir jam kerja', opsi_d: 'Menunggu instruksi satu per satu', jawaban_benar: 'A', bobot: 1 },
    { aspek: 'PRODUKTIVITAS', pertanyaan: 'Jika terjadi kendala teknis atau antrean proses yang menghambat alur kerja, Anda sebaiknya...', opsi_a: 'Segera melapor ke atasan/terkait dan mencatat hambatan secara akurat', opsi_b: 'Mendiamkan hingga waktu kerja habis', opsi_c: 'Memperbaiki di luar kewenangan tanpa izin', opsi_d: 'Menghentikan pekerjaan tanpa laporan', jawaban_benar: 'A', bobot: 1 },
    { aspek: 'PRODUKTIVITAS', pertanyaan: 'Cara paling efektif mengelola waktu selama jam operasional adalah...', opsi_a: 'Memprioritaskan tugas mendesak dan terukur sesuai target', opsi_b: 'Mengerjakan hal paling mudah dulu dan menunda yang penting', opsi_c: 'Sering berpindah tugas tanpa menyelesaikan satu langkah', opsi_d: 'Menghabiskan waktu sebelum target mingguan terpantau', jawaban_benar: 'A', bobot: 1 },
    { aspek: 'PRODUKTIVITAS', pertanyaan: 'Saat target harian berpotensi tertinggal di tengah shift, tindakan proaktif yang tepat adalah...', opsi_a: 'Mengevaluasi bottleneck dan berkoordinasi dengan leader sejak dini', opsi_b: 'Menunggu hingga akhir shift baru melapor', opsi_c: 'Mengurangi langkah pengecekan wajib', opsi_d: 'Menyerahkan seluruhnya tanpa catatan', jawaban_benar: 'A', bobot: 1 },
    { aspek: 'PRODUKTIVITAS', pertanyaan: 'Pencatatan data / laporan output harian yang baik seharusnya...', opsi_a: 'Akurat, tepat waktu, dan sesuai kondisi aktual di lapangan', opsi_b: 'Diisi perkiraan angka tanpa cek ulang', opsi_c: 'Dirapel sekaligus di akhir bulan', opsi_d: 'Dikosongkan jika angka kurang bagus', jawaban_benar: 'A', bobot: 1 },
    { aspek: 'PRODUKTIVITAS', pertanyaan: 'Bagaimana Anda menyikapi perubahan prioritas atau target kerja mendadak?', opsi_a: 'Menyesuaikan rencana kerja dengan cepat dan tetap menjaga akurasi', opsi_b: 'Menolak perubahan meski urgensi tinggi', opsi_c: 'Bingung dan menghentikan progres yang sudah jalan', opsi_d: 'Mengabaikan prioritas baru', jawaban_benar: 'A', bobot: 1 },
    { aspek: 'PRODUKTIVITAS', pertanyaan: 'Efisiensi kerja yang sehat dan berkelanjutan ditandai dengan...', opsi_a: 'Hasil tepat sasaran, minim pemborosan waktu/material, dan aman', opsi_b: 'Bekerja super cepat tapi mengabaikan standar', opsi_c: 'Lembur terus akibat kurang perencanaan', opsi_d: 'Banyak revisi berulang', jawaban_benar: 'A', bobot: 1 },

    { aspek: 'KUALITAS', pertanyaan: 'Sebelum menyerahkan atau melanjutkan hasil kerja ke tahap berikutnya, Anda seharusnya...', opsi_a: 'Melakukan pengecekan mandiri (self-check) sesuai standar kualitas', opsi_b: 'Langsung menyerahkan tanpa memeriksa ulang', opsi_c: 'Mengandalkan pemeriksa akhir sepenuhnya', opsi_d: 'Menutup hasil kerja secepatnya', jawaban_benar: 'A', bobot: 1 },
    { aspek: 'KUALITAS', pertanyaan: 'Jika ditemukan hasil kerja atau item yang tidak sesuai standar (NG / defect), langkah tepat adalah...', opsi_a: 'Memisahkan/menandai item tersebut dan melaporkannya sesuai prosedur', opsi_b: 'Mencampurkannya dengan item yang bagus', opsi_c: 'Menyembunyikannya agar tidak ketahuan', opsi_d: 'Membiarkannya lolos ke proses lanjut', jawaban_benar: 'A', bobot: 1 },
    { aspek: 'KUALITAS', pertanyaan: 'Mengapa mengikuti Work Instruction (WI) / SOP secara konsisten sangat penting bagi kualitas?', opsi_a: 'Menjamin hasil kerja konsisten, terstandar, dan meminimalkan kesalahan', opsi_b: 'Hanya sebagai syarat dokumen audit saja', opsi_c: 'Bisa dilewati jika sudah merasa berpengalaman', opsi_d: 'Hanya berlaku untuk karyawan baru', jawaban_benar: 'A', bobot: 1 },
    { aspek: 'KUALITAS', pertanyaan: 'Saat menggunakan alat ukur, perangkat, atau form pemeriksaan, hal yang wajib dipastikan adalah...', opsi_a: 'Kondisi alat/form layak pakai dan pembacaan dilakukan teliti', opsi_b: 'Langsung mengisi angka standar tanpa mengecek', opsi_c: 'Menggunakan alat rusak karena terburu-buru', opsi_d: 'Mengabaikan skala/satuan ukuran', jawaban_benar: 'A', bobot: 1 },
    { aspek: 'KUALITAS', pertanyaan: 'Bagaimana cara mencegah kesalahan berulang (human error) pada pekerjaan rutin?', opsi_a: 'Mencari akar penyebab dan menerapkan checklist pengecekan', opsi_b: 'Menganggap kesalahan wajar terjadi terus', opsi_c: 'Menyalahkan kondisi sekitar saja', opsi_d: 'Menghindari evaluasi kesalahan', jawaban_benar: 'A', bobot: 1 },
    { aspek: 'KUALITAS', pertanyaan: 'Kualitas kerja yang baik berdampak langsung pada...', opsi_a: 'Kepercayaan pelanggan, reputasi perusahaan, dan efisiensi biaya', opsi_b: 'Bertambahnya komplain dan retur', opsi_c: 'Pekerjaan ulang yang sia-sia', opsi_d: 'Menurunnya standar operasional', jawaban_benar: 'A', bobot: 1 }
];

async function ensureKpiSchema() {
    if (kpiSchemaReadyPromise) {
        return kpiSchemaReadyPromise;
    }

    kpiSchemaReadyPromise = (async () => {
        try {
            await pool.query(`
                CREATE TABLE IF NOT EXISTS penilaian_kpi (
                    id SERIAL PRIMARY KEY,
                    karyawan_id INT REFERENCES karyawan(id) ON DELETE CASCADE,
                    periode VARCHAR(30) NOT NULL,
                    skor_kehadiran NUMERIC(5,2) DEFAULT 0,
                    skor_produktivitas NUMERIC(5,2) DEFAULT 0,
                    skor_kualitas NUMERIC(5,2) DEFAULT 0,
                    skor_disiplin NUMERIC(5,2) DEFAULT 0,
                    total_skor NUMERIC(5,2) DEFAULT 0,
                    predikat VARCHAR(30),
                    catatan TEXT,
                    created_at TIMESTAMP DEFAULT NOW(),
                    updated_at TIMESTAMP DEFAULT NOW()
                );
            `);

            await pool.query(`
                CREATE TABLE IF NOT EXISTS kpi_quiz_mingguan (
                    id SERIAL PRIMARY KEY,
                    karyawan_id INT REFERENCES karyawan(id) ON DELETE CASCADE,
                    periode_bulan VARCHAR(7) NOT NULL,
                    sesi_ke INT NOT NULL DEFAULT 1,
                    skor_sikap NUMERIC(5,2) DEFAULT 0,
                    skor_produktivitas NUMERIC(5,2) DEFAULT 0,
                    skor_kualitas NUMERIC(5,2) DEFAULT 0,
                    rata_quiz NUMERIC(5,2) DEFAULT 0,
                    catatan TEXT,
                    created_at TIMESTAMP DEFAULT NOW(),
                    updated_at TIMESTAMP DEFAULT NOW(),
                    UNIQUE(karyawan_id, periode_bulan, sesi_ke)
                );
            `);

            await pool.query(`
                CREATE TABLE IF NOT EXISTS kpi_quiz_soal (
                    id SERIAL PRIMARY KEY,
                    kode_soal VARCHAR(30),
                    aspek VARCHAR(20) NOT NULL DEFAULT 'SIKAP',
                    pertanyaan TEXT NOT NULL,
                    opsi_a TEXT NOT NULL,
                    opsi_b TEXT NOT NULL,
                    opsi_c TEXT NOT NULL,
                    opsi_d TEXT NOT NULL,
                    jawaban_benar VARCHAR(2) NOT NULL DEFAULT 'A',
                    bobot NUMERIC(5,2) DEFAULT 1,
                    is_active BOOLEAN DEFAULT true,
                    created_at TIMESTAMP DEFAULT NOW()
                );
            `);

            await pool.query(`
                CREATE TABLE IF NOT EXISTS kpi_quiz_sesi_karyawan (
                    id SERIAL PRIMARY KEY,
                    karyawan_id INT REFERENCES karyawan(id) ON DELETE CASCADE,
                    periode_bulan VARCHAR(7) NOT NULL,
                    sesi_ke INT NOT NULL DEFAULT 1,
                    soal_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
                    jawaban_json JSONB NOT NULL DEFAULT '{}'::jsonb,
                    jumlah_benar INT DEFAULT 0,
                    total_soal INT DEFAULT 20,
                    skor_sikap NUMERIC(5,2) DEFAULT 0,
                    skor_produktivitas NUMERIC(5,2) DEFAULT 0,
                    skor_kualitas NUMERIC(5,2) DEFAULT 0,
                    skor_total NUMERIC(5,2) DEFAULT 0,
                    submitted_at TIMESTAMP DEFAULT NOW(),
                    UNIQUE(karyawan_id, periode_bulan, sesi_ke)
                );
            `);
        } catch (err) {
            kpiSchemaReadyPromise = null;
            throw err;
        }
    })();

    return kpiSchemaReadyPromise;
}

function normalizeAspek(raw) {
    const up = String(raw || '').trim().toUpperCase();
    if (up.startsWith('PROD')) return 'PRODUKTIVITAS';
    if (up.startsWith('KUAL') || up.startsWith('QUAL')) return 'KUALITAS';
    return 'SIKAP';
}

function hitungPredikatKpi(skor) {
    const n = Number(skor) || 0;
    if (n >= 90) return 'Sangat Baik (A)';
    if (n >= 75) return 'Baik (B)';
    if (n >= 60) return 'Cukup (C)';
    return 'Perlu Pembinaan (D)';
}

async function hitungKehadiranOtomatisBulanan(karyawanId, periodeBulan) {
    const match = /^(\d{4})-(\d{2})$/.exec((periodeBulan || '').trim());
    if (!match) return { skor: 100, detail: { hadir: 0, terlambat: 0, alpha: 0, izin_sakit_cuti: 0, total_hari_kerja: 0 } };

    const year = parseInt(match[1], 10);
    const monthIndex = parseInt(match[2], 10) - 1;
    const startDate = `${match[1]}-${match[2]}-01`;
    const lastDay = new Date(year, monthIndex + 1, 0).getDate();
    const endDate = `${match[1]}-${match[2]}-${String(lastDay).padStart(2, '0')}`;

    const todayWib = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Jakarta' }));
    const todayStr = `${todayWib.getFullYear()}-${String(todayWib.getMonth() + 1).padStart(2, '0')}-${String(todayWib.getDate()).padStart(2, '0')}`;
    const effectiveEnd = endDate > todayStr ? todayStr : endDate;

    const workdaysRes = await pool.query(
        `SELECT COUNT(*)::int AS hari_kerja
         FROM generate_series($1::date, $2::date, '1 day'::interval) d
         WHERE EXTRACT(ISODOW FROM d) < 6`,
        [startDate, effectiveEnd]
    );
    const hariKerja = Math.max(1, workdaysRes.rows[0]?.hari_kerja || 22);

    const absRes = await pool.query(
        `SELECT
            COUNT(*) FILTER (WHERE UPPER(COALESCE(status_kehadiran, '')) IN ('HADIR', 'TERLAMBAT'))::int AS hadir,
            COUNT(*) FILTER (WHERE UPPER(COALESCE(status_kehadiran, '')) = 'TERLAMBAT')::int AS terlambat,
            COUNT(*) FILTER (WHERE UPPER(COALESCE(status_kehadiran, '')) = 'ALPHA')::int AS alpha,
            COUNT(*) FILTER (WHERE UPPER(COALESCE(status_kehadiran, '')) IN ('IZIN', 'SAKIT', 'CUTI'))::int AS izin_sakit_cuti
         FROM absensi
         WHERE karyawan_id = $1
           AND tanggal >= $2::date
           AND tanggal <= $3::date`,
        [karyawanId, startDate, effectiveEnd]
    );

    const a = absRes.rows[0] || { hadir: 0, terlambat: 0, alpha: 0, izin_sakit_cuti: 0 };

    const rawSkor = 100 - (a.alpha * 8) - (a.terlambat * 2) - (a.izin_sakit_cuti * 1);
    const skorFinal = Number(Math.min(100, Math.max(0, rawSkor)).toFixed(2));

    return {
        skor: skorFinal,
        detail: {
            ...a,
            total_hari_kerja: hariKerja,
            rentang: `${startDate} s/d ${effectiveEnd}`
        }
    };
}

async function syncPenilaianKpiBulananOtomatis(karyawanId, periodeBulan) {
    await ensureKpiSchema();
    const hadirInfo = await hitungKehadiranOtomatisBulanan(karyawanId, periodeBulan);
    const sKehadiran = hadirInfo.skor;

    const quizRes = await pool.query(
        `SELECT
            sesi_ke,
            COALESCE(skor_sikap, 0)::numeric(5,2) AS skor_sikap,
            COALESCE(skor_produktivitas, 0)::numeric(5,2) AS skor_produktivitas,
            COALESCE(skor_kualitas, 0)::numeric(5,2) AS skor_kualitas
         FROM kpi_quiz_mingguan
         WHERE karyawan_id = $1 AND periode_bulan = $2
         ORDER BY sesi_ke ASC`,
        [karyawanId, periodeBulan]
    );

    const quizzes = quizRes.rows;
    let sDisiplin = 85;
    let sProduktivitas = 85;
    let sKualitas = 85;

    if (quizzes.length > 0) {
        sDisiplin = Number((quizzes.reduce((s, q) => s + Number(q.skor_sikap || 0), 0) / quizzes.length).toFixed(2));
        sProduktivitas = Number((quizzes.reduce((s, q) => s + Number(q.skor_produktivitas || 0), 0) / quizzes.length).toFixed(2));
        sKualitas = Number((quizzes.reduce((s, q) => s + Number(q.skor_kualitas || 0), 0) / quizzes.length).toFixed(2));
    }

    const totalSkor = Number(((sKehadiran + sDisiplin + sProduktivitas + sKualitas) / 4).toFixed(2));
    const predikat = hitungPredikatKpi(totalSkor);

    const existing = await pool.query(
        `SELECT id FROM penilaian_kpi WHERE karyawan_id = $1 AND periode = $2 LIMIT 1`,
        [karyawanId, periodeBulan]
    );

    if (existing.rows.length > 0) {
        await pool.query(
            `UPDATE penilaian_kpi
             SET skor_kehadiran = $1,
                 skor_produktivitas = $2,
                 skor_kualitas = $3,
                 skor_disiplin = $4,
                 total_skor = $5,
                 predikat = $6,
                 updated_at = NOW()
             WHERE id = $7`,
            [sKehadiran, sProduktivitas, sKualitas, sDisiplin, totalSkor, predikat, existing.rows[0].id]
        );
    } else {
        await pool.query(
            `INSERT INTO penilaian_kpi (
                karyawan_id, periode, skor_kehadiran, skor_produktivitas,
                skor_kualitas, skor_disiplin, total_skor, predikat
             )
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
            [karyawanId, periodeBulan, sKehadiran, sProduktivitas, sKualitas, sDisiplin, totalSkor, predikat]
        );
    }

    return {
        skor_kehadiran: sKehadiran,
        skor_disiplin: sDisiplin,
        skor_produktivitas: sProduktivitas,
        skor_kualitas: sKualitas,
        total_skor: totalSkor,
        predikat
    };
}

app.get('/api/kpi/quiz/config', requireLogin, async (req, res) => {
    try {
        await ensureKpiSchema();
        const cntRes = await pool.query(`
            SELECT
                COUNT(*)::int AS total_soal,
                COUNT(*) FILTER (WHERE aspek = 'SIKAP')::int AS total_sikap,
                COUNT(*) FILTER (WHERE aspek = 'PRODUKTIVITAS')::int AS total_produktivitas,
                COUNT(*) FILTER (WHERE aspek = 'KUALITAS')::int AS total_kualitas
            FROM kpi_quiz_soal
            WHERE COALESCE(is_active, true) = true
        `);

        return res.json({
            success: true,
            config: {
                ...quizRulesConfig,
                frekuensi_per_bulan: 2,
                jumlah_soal_per_quiz: 20
            },
            bank_stats: cntRes.rows[0] || { total_soal: 0, total_sikap: 0, total_produktivitas: 0, total_kualitas: 0 }
        });
    } catch (err) {
        console.error('Error GET /api/kpi/quiz/config:', err.message);
        return res.status(500).json({ success: false, message: 'Gagal memuat konfigurasi quiz.' });
    }
});

app.post('/api/kpi/quiz/config', requireRoles('superadmin', 'hrd', 'admin'), async (req, res) => {
    const b = req.body || {};
    const sikap = Math.max(0, parseInt(b.soal_sikap ?? 7, 10) || 0);
    const prod = Math.max(0, parseInt(b.soal_produktivitas ?? 7, 10) || 0);
    const kual = Math.max(0, parseInt(b.soal_kualitas ?? 6, 10) || 0);

    quizRulesConfig = {
        frekuensi_per_bulan: 2,
        jumlah_soal_per_quiz: 20,
        soal_sikap: sikap,
        soal_produktivitas: prod,
        soal_kualitas: kual,
        aktif_untuk_karyawan: b.aktif_untuk_karyawan !== false
    };

    return res.json({
        success: true,
        message: 'Pengaturan Quiz (2x/bulan, 20 soal random) berhasil disimpan.',
        config: quizRulesConfig
    });
});

app.get('/api/kpi/quiz/soal', requireRoles('superadmin', 'hrd', 'admin'), async (req, res) => {
    const aspek = (req.query.aspek || '').trim().toUpperCase();
    const search = (req.query.search || '').trim();
    const limit = Math.min(500, Math.max(10, parseInt(req.query.limit || '100', 10) || 100));

    try {
        await ensureKpiSchema();

        let sql = `
            SELECT
                id,
                COALESCE(kode_soal, '') AS kode_soal,
                aspek,
                pertanyaan,
                opsi_a,
                opsi_b,
                opsi_c,
                opsi_d,
                jawaban_benar,
                COALESCE(bobot, 1)::numeric(5,2) AS bobot
            FROM kpi_quiz_soal
            WHERE COALESCE(is_active, true) = true
        `;
        const params = [];

        if (aspek && aspek !== 'ALL') {
            params.push(normalizeAspek(aspek));
            sql += ` AND aspek = $${params.length}`;
        }

        if (search) {
            params.push(`%${search}%`);
            sql += ` AND (COALESCE(pertanyaan, '') ILIKE $${params.length} OR COALESCE(kode_soal, '') ILIKE $${params.length})`;
        }

        params.push(limit);
        sql += ` ORDER BY id DESC LIMIT $${params.length}`;

        const listRes = await pool.query(sql, params);
        const statsRes = await pool.query(`
            SELECT
                COUNT(*)::int AS total_soal,
                COUNT(*) FILTER (WHERE aspek = 'SIKAP')::int AS total_sikap,
                COUNT(*) FILTER (WHERE aspek = 'PRODUKTIVITAS')::int AS total_produktivitas,
                COUNT(*) FILTER (WHERE aspek = 'KUALITAS')::int AS total_kualitas
            FROM kpi_quiz_soal
            WHERE COALESCE(is_active, true) = true
        `);

        return res.json({
            success: true,
            stats: statsRes.rows[0] || { total_soal: 0, total_sikap: 0, total_produktivitas: 0, total_kualitas: 0 },
            data: listRes.rows
        });
    } catch (err) {
        console.error('Error GET /api/kpi/quiz/soal:', err.message);
        return res.status(500).json({ success: false, message: 'Gagal memuat bank soal quiz.' });
    }
});

app.post('/api/kpi/quiz/soal', requireRoles('superadmin', 'hrd', 'admin'), async (req, res) => {
    const b = req.body || {};
    const aspek = normalizeAspek(b.aspek);
    const pertanyaan = String(b.pertanyaan || '').trim();
    const opsiA = String(b.opsi_a || '').trim();
    const opsiB = String(b.opsi_b || '').trim();
    const opsiC = String(b.opsi_c || '').trim();
    const opsiD = String(b.opsi_d || '').trim();
    const kunciRaw = String(b.jawaban_benar || 'A').trim().toUpperCase();
    const jawabanBenar = ['A', 'B', 'C', 'D'].includes(kunciRaw) ? kunciRaw : 'A';
    const bobot = Math.max(0.5, Number(b.bobot) || 1);
    const kodeSoal = String(b.kode_soal || '').trim() || null;

    if (!pertanyaan || !opsiA || !opsiB || !opsiC || !opsiD) {
        return res.json({ success: false, message: 'Pertanyaan dan pilihan jawaban A, B, C, D wajib diisi.' });
    }

    try {
        await ensureKpiSchema();
        const ins = await pool.query(
            `INSERT INTO kpi_quiz_soal (kode_soal, aspek, pertanyaan, opsi_a, opsi_b, opsi_c, opsi_d, jawaban_benar, bobot, is_active)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, true)
             RETURNING id`,
            [kodeSoal, aspek, pertanyaan, opsiA, opsiB, opsiC, opsiD, jawabanBenar, bobot]
        );
        return res.json({ success: true, message: `Soal aspek ${aspek} berhasil ditambahkan ke bank soal.`, id: ins.rows[0]?.id });
    } catch (err) {
        console.error('Error POST /api/kpi/quiz/soal:', err.message);
        return res.status(500).json({ success: false, message: 'Gagal menyimpan soal ke bank soal.' });
    }
});

app.post('/api/kpi/quiz/soal/import-csv', requireRoles('superadmin', 'hrd', 'admin'), async (req, res) => {
    const b = req.body || {};
    let items = [];

    if (Array.isArray(b.items)) {
        items = b.items;
    } else if (typeof b.csv_text === 'string' && b.csv_text.trim()) {
        const lines = b.csv_text
            .split(/\r?\n/)
            .map(l => l.trim())
            .filter(Boolean);

        const delimiter = lines[0] && lines[0].includes(';') && !lines[0].includes(',') ? ';' : ',';

        const parseCsvLine = (line) => {
            const out = [];
            let cur = '';
            let inQuotes = false;
            for (let i = 0; i < line.length; i++) {
                const ch = line[i];
                if (ch === '"') {
                    if (inQuotes && line[i + 1] === '"') {
                        cur += '"';
                        i++;
                    } else {
                        inQuotes = !inQuotes;
                    }
                } else if (ch === delimiter && !inQuotes) {
                    out.push(cur.trim());
                    cur = '';
                } else {
                    cur += ch;
                }
            }
            out.push(cur.trim());
            return out;
        };

        lines.forEach((line, idx) => {
            const cols = parseCsvLine(line);
            const firstLower = String(cols[0] || '').toLowerCase();
            if (idx === 0 && (firstLower === 'aspek' || firstLower === 'kode_soal' || firstLower === 'kategori')) {
                return;
            }
            if (cols.length >= 6) {
                items.push({
                    aspek: cols[0],
                    pertanyaan: cols[1],
                    opsi_a: cols[2],
                    opsi_b: cols[3],
                    opsi_c: cols[4],
                    opsi_d: cols[5],
                    jawaban_benar: cols[6] || 'A',
                    bobot: cols[7] || 1
                });
            }
        });
    }

    if (items.length === 0) {
        return res.json({
            success: false,
            message: 'Tidak ada baris soal valid ditemukan. Format CSV: aspek,pertanyaan,opsi_a,opsi_b,opsi_c,opsi_d,jawaban_benar,bobot'
        });
    }

    try {
        await ensureKpiSchema();
        let inserted = 0;

        for (const it of items) {
            const aspek = normalizeAspek(it.aspek);
            const pertanyaan = String(it.pertanyaan || '').trim();
            const opsiA = String(it.opsi_a || '').trim();
            const opsiB = String(it.opsi_b || '').trim();
            const opsiC = String(it.opsi_c || '').trim();
            const opsiD = String(it.opsi_d || '').trim();
            const kunciRaw = String(it.jawaban_benar || 'A').trim().toUpperCase();
            const kunci = ['A', 'B', 'C', 'D'].includes(kunciRaw) ? kunciRaw : 'A';
            const bobot = Math.max(0.5, Number(it.bobot) || 1);

            if (!pertanyaan || !opsiA || !opsiB || !opsiC || !opsiD) continue;

            await pool.query(
                `INSERT INTO kpi_quiz_soal (aspek, pertanyaan, opsi_a, opsi_b, opsi_c, opsi_d, jawaban_benar, bobot, is_active)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, true)`,
                [aspek, pertanyaan, opsiA, opsiB, opsiC, opsiD, kunci, bobot]
            );
            inserted++;
        }

        return res.json({
            success: true,
            inserted,
            message: `Berhasil meng-import ${inserted} soal ke bank soal KPI.`
        });
    } catch (err) {
        console.error('Error POST /api/kpi/quiz/soal/import-csv:', err.message);
        return res.status(500).json({ success: false, message: 'Gagal meng-import soal dari CSV.' });
    }
});

app.post('/api/kpi/quiz/soal/seed-sample', requireRoles('superadmin', 'hrd', 'admin'), async (req, res) => {
    try {
        await ensureKpiSchema();
        let added = 0;

        for (const q of SAMPLE_QUIZ_QUESTIONS) {
            const exists = await pool.query(
                `SELECT id FROM kpi_quiz_soal WHERE pertanyaan = $1 LIMIT 1`,
                [q.pertanyaan]
            );
            if (exists.rows.length === 0) {
                await pool.query(
                    `INSERT INTO kpi_quiz_soal (aspek, pertanyaan, opsi_a, opsi_b, opsi_c, opsi_d, jawaban_benar, bobot, is_active)
                     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, true)`,
                    [q.aspek, q.pertanyaan, q.opsi_a, q.opsi_b, q.opsi_c, q.opsi_d, q.jawaban_benar, q.bobot]
                );
                added++;
            }
        }

        return res.json({
            success: true,
            added,
            message: added > 0
                ? `Berhasil menambahkan ${added} soal standar ke bank soal (total 20 soal siap diacak).`
                : 'Soal contoh standar sudah tersedia di bank soal.'
        });
    } catch (err) {
        console.error('Error POST /api/kpi/quiz/soal/seed-sample:', err.message);
        return res.status(500).json({ success: false, message: 'Gagal memuat contoh soal.' });
    }
});

app.delete('/api/kpi/quiz/soal/:id', requireRoles('superadmin', 'hrd', 'admin'), async (req, res) => {
    const id = parseInt(req.params.id, 10);
    if (!id) return res.json({ success: false, message: 'ID soal tidak valid.' });

    try {
        await ensureKpiSchema();
        await pool.query(`DELETE FROM kpi_quiz_soal WHERE id = $1`, [id]);
        return res.json({ success: true, message: 'Soal berhasil dihapus dari bank soal.' });
    } catch (err) {
        console.error('Error DELETE /api/kpi/quiz/soal/:id:', err.message);
        return res.status(500).json({ success: false, message: 'Gagal menghapus soal.' });
    }
});

async function pickRandom20Questions() {
    const targetTotal = 20;
    const cSikap = Math.max(0, Number(quizRulesConfig.soal_sikap) || 7);
    const cProd = Math.max(0, Number(quizRulesConfig.soal_produktivitas) || 7);
    const cKual = Math.max(0, Number(quizRulesConfig.soal_kualitas) || 6);

    const pickByAspek = async (aspek, cnt, excludeIds = []) => {
        if (cnt <= 0) return [];
        const params = [aspek, cnt];
        let sql = `
            SELECT id, aspek, pertanyaan, opsi_a, opsi_b, opsi_c, opsi_d, COALESCE(bobot, 1)::numeric(5,2) AS bobot
            FROM kpi_quiz_soal
            WHERE COALESCE(is_active, true) = true
              AND aspek = $1
        `;
        if (excludeIds.length > 0) {
            params.push(excludeIds);
            sql += ` AND NOT (id = ANY($3::int[]))`;
        }
        sql += ` ORDER BY RANDOM() LIMIT $2`;
        const r = await pool.query(sql, params);
        return r.rows;
    };

    const sRows = await pickByAspek('SIKAP', cSikap, []);
    const pRows = await pickByAspek('PRODUKTIVITAS', cProd, sRows.map(x => x.id));
    const kRows = await pickByAspek('KUALITAS', cKual, [...sRows, ...pRows].map(x => x.id));

    let combined = [...sRows, ...pRows, ...kRows];

    if (combined.length < targetTotal) {
        const usedIds = combined.map(x => x.id);
        const needed = targetTotal - combined.length;
        const params = [needed];
        let fillSql = `
            SELECT id, aspek, pertanyaan, opsi_a, opsi_b, opsi_c, opsi_d, COALESCE(bobot, 1)::numeric(5,2) AS bobot
            FROM kpi_quiz_soal
            WHERE COALESCE(is_active, true) = true
        `;
        if (usedIds.length > 0) {
            params.push(usedIds);
            fillSql += ` AND NOT (id = ANY($2::int[]))`;
        }
        fillSql += ` ORDER BY RANDOM() LIMIT $1`;
        const extra = await pool.query(fillSql, params);
        combined = [...combined, ...extra.rows];
    }

    return combined.slice(0, targetTotal).sort(() => Math.random() - 0.5);
}

app.get('/api/kpi/quiz/soal-aktif', requireLogin, async (req, res) => {
    const karyawanId = parseInt(req.query.karyawan_id, 10);
    const periodeBulan = String(req.query.periode_bulan || req.query.periode || '').trim();
    const sesiKe = parseInt(req.query.sesi_ke, 10) === 2 ? 2 : 1;

    if (!karyawanId || !periodeBulan) {
        return res.json({ success: false, message: 'karyawan_id dan periode_bulan wajib diisi.' });
    }

    try {
        await ensureKpiSchema();

        const existingSession = await pool.query(
            `SELECT *
             FROM kpi_quiz_sesi_karyawan
             WHERE karyawan_id = $1 AND periode_bulan = $2 AND sesi_ke = $3
             LIMIT 1`,
            [karyawanId, periodeBulan, sesiKe]
        );

        if (existingSession.rows.length > 0) {
            const row = existingSession.rows[0];
            const soalIds = Array.isArray(row.soal_ids) ? row.soal_ids.map(Number).filter(Boolean) : [];
            let questions = [];
            if (soalIds.length > 0) {
                const qRes = await pool.query(
                    `SELECT id, aspek, pertanyaan, opsi_a, opsi_b, opsi_c, opsi_d, COALESCE(bobot, 1)::numeric(5,2) AS bobot
                     FROM kpi_quiz_soal
                     WHERE id = ANY($1::int[])`,
                    [soalIds]
                );
                const mapQ = new Map(qRes.rows.map(item => [Number(item.id), item]));
                questions = soalIds.map(id => mapQ.get(id)).filter(Boolean);
            }

            return res.json({
                success: true,
                already_submitted: true,
                periode_bulan: periodeBulan,
                sesi_ke: sesiKe,
                jumlah_soal: questions.length,
                result: {
                    jumlah_benar: row.jumlah_benar,
                    total_soal: row.total_soal,
                    skor_sikap: Number(row.skor_sikap || 0),
                    skor_produktivitas: Number(row.skor_produktivitas || 0),
                    skor_kualitas: Number(row.skor_kualitas || 0),
                    skor_total: Number(row.skor_total || 0),
                    jawaban_json: row.jawaban_json || {}
                },
                questions
            });
        }

        const picked = await pickRandom20Questions();
        if (picked.length === 0) {
            return res.json({
                success: false,
                empty_bank: true,
                message: 'Bank soal KPI masih kosong. Silakan tambahkan/import soal di menu HRD.'
            });
        }

        return res.json({
            success: true,
            already_submitted: false,
            periode_bulan: periodeBulan,
            sesi_ke: sesiKe,
            jumlah_soal: picked.length,
            questions: picked
        });
    } catch (err) {
        console.error('Error GET /api/kpi/quiz/soal-aktif:', err.message);
        return res.status(500).json({ success: false, message: 'Gagal memuat soal quiz.' });
    }
});

app.post('/api/kpi/quiz/submit', requireLogin, async (req, res) => {
    const b = req.body || {};
    const karyawanId = parseInt(b.karyawan_id, 10);
    const periodeBulan = String(b.periode_bulan || b.periode || '').trim();
    const sesiKe = parseInt(b.sesi_ke, 10) === 2 ? 2 : 1;
    const answers = (b.answers && typeof b.answers === 'object') ? b.answers : {};
    const questionIds = Array.isArray(b.question_ids) ? b.question_ids.map(Number).filter(Boolean) : Object.keys(answers).map(Number).filter(Boolean);

    if (!karyawanId || !periodeBulan || questionIds.length === 0) {
        return res.json({ success: false, message: 'Data quiz atau jawaban belum lengkap.' });
    }

    try {
        await ensureKpiSchema();

        const qRes = await pool.query(
            `SELECT id, aspek, jawaban_benar, COALESCE(bobot, 1)::numeric(5,2) AS bobot
             FROM kpi_quiz_soal
             WHERE id = ANY($1::int[])`,
            [questionIds]
        );

        const aspectTotals = {
            SIKAP: { earned: 0, max: 0, count: 0, correct: 0 },
            PRODUKTIVITAS: { earned: 0, max: 0, count: 0, correct: 0 },
            KUALITAS: { earned: 0, max: 0, count: 0, correct: 0 }
        };

        let jumlahBenar = 0;
        const normalizedAnswers = {};

        qRes.rows.forEach(q => {
            const asp = normalizeAspek(q.aspek);
            const bobot = Math.max(0.5, Number(q.bobot) || 1);
            const userAns = String(answers[q.id] || answers[String(q.id)] || '').trim().toUpperCase();
            normalizedAnswers[q.id] = userAns;

            aspectTotals[asp].max += bobot;
            aspectTotals[asp].count += 1;

            if (userAns && userAns === String(q.jawaban_benar || '').trim().toUpperCase()) {
                jumlahBenar += 1;
                aspectTotals[asp].correct += 1;
                aspectTotals[asp].earned += bobot;
            }
        });

        const calcAspectScore = (aspKey) => {
            const st = aspectTotals[aspKey];
            if (!st || st.max <= 0) return 85;
            return Number(((st.earned / st.max) * 100).toFixed(2));
        };

        const skorSikap = calcAspectScore('SIKAP');
        const skorProd = calcAspectScore('PRODUKTIVITAS');
        const skorKual = calcAspectScore('KUALITAS');
        const skorTotal = Number(((skorSikap + skorProd + skorKual) / 3).toFixed(2));

        await pool.query(
            `INSERT INTO kpi_quiz_sesi_karyawan (
                karyawan_id, periode_bulan, sesi_ke, soal_ids, jawaban_json,
                jumlah_benar, total_soal, skor_sikap, skor_produktivitas, skor_kualitas, skor_total
             )
             VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6, $7, $8, $9, $10, $11)
             ON CONFLICT (karyawan_id, periode_bulan, sesi_ke)
             DO UPDATE SET
                soal_ids = EXCLUDED.soal_ids,
                jawaban_json = EXCLUDED.jawaban_json,
                jumlah_benar = EXCLUDED.jumlah_benar,
                total_soal = EXCLUDED.total_soal,
                skor_sikap = EXCLUDED.skor_sikap,
                skor_produktivitas = EXCLUDED.skor_produktivitas,
                skor_kualitas = EXCLUDED.skor_kualitas,
                skor_total = EXCLUDED.skor_total,
                submitted_at = NOW()`,
            [
                karyawanId, periodeBulan, sesiKe,
                JSON.stringify(questionIds), JSON.stringify(normalizedAnswers),
                jumlahBenar, qRes.rows.length,
                skorSikap, skorProd, skorKual, skorTotal
            ]
        );

        await pool.query(
            `INSERT INTO kpi_quiz_mingguan (
                karyawan_id, periode_bulan, sesi_ke, skor_sikap, skor_produktivitas, skor_kualitas, rata_quiz, catatan
             )
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
             ON CONFLICT (karyawan_id, periode_bulan, sesi_ke)
             DO UPDATE SET
                skor_sikap = EXCLUDED.skor_sikap,
                skor_produktivitas = EXCLUDED.skor_produktivitas,
                skor_kualitas = EXCLUDED.skor_kualitas,
                rata_quiz = EXCLUDED.rata_quiz,
                catatan = EXCLUDED.catatan,
                updated_at = NOW()`,
            [
                karyawanId, periodeBulan, sesiKe,
                skorSikap, skorProd, skorKual, skorTotal,
                `Otomatis dari Quiz (${jumlahBenar}/${qRes.rows.length} benar)`
            ]
        );

        await syncPenilaianKpiBulananOtomatis(karyawanId, periodeBulan);

        return res.json({
            success: true,
            message: `Quiz Sesi ${sesiKe} selesai (${jumlahBenar}/${qRes.rows.length} benar). Nilai KPI otomatis diperbarui.`,
            result: {
                jumlah_benar: jumlahBenar,
                total_soal: qRes.rows.length,
                skor_sikap: skorSikap,
                skor_produktivitas: skorProd,
                skor_kualitas: skorKual,
                skor_total: skorTotal
            }
        });
    } catch (err) {
        console.error('Error POST /api/kpi/quiz/submit:', err.message);
        return res.status(500).json({ success: false, message: 'Gagal memproses jawaban quiz.' });
    }
});

app.get('/api/kpi/auto-hitung', requireRoles('superadmin', 'hrd', 'admin', 'direktur', 'manager'), async (req, res) => {
    const karyawanId = parseInt(req.query.karyawan_id, 10);
    const periode = (req.query.periode || '').trim();

    if (!karyawanId || !periode) {
        return res.json({ success: false, message: 'karyawan_id dan periode wajib diisi.' });
    }

    try {
        await ensureKpiSchema();
        const hadirInfo = await hitungKehadiranOtomatisBulanan(karyawanId, periode);

        const quizRes = await pool.query(
            `SELECT
                sesi_ke,
                COALESCE(skor_sikap, 0)::numeric(5,2) AS skor_sikap,
                COALESCE(skor_produktivitas, 0)::numeric(5,2) AS skor_produktivitas,
                COALESCE(skor_kualitas, 0)::numeric(5,2) AS skor_kualitas,
                COALESCE(catatan, '') AS catatan
             FROM kpi_quiz_mingguan
             WHERE karyawan_id = $1 AND periode_bulan = $2
             ORDER BY sesi_ke ASC`,
            [karyawanId, periode]
        );

        const quizzes = quizRes.rows;
        let avgSikap = 85;
        let avgProd = 85;
        let avgKual = 85;

        if (quizzes.length > 0) {
            avgSikap = Number((quizzes.reduce((s, q) => s + Number(q.skor_sikap || 0), 0) / quizzes.length).toFixed(2));
            avgProd = Number((quizzes.reduce((s, q) => s + Number(q.skor_produktivitas || 0), 0) / quizzes.length).toFixed(2));
            avgKual = Number((quizzes.reduce((s, q) => s + Number(q.skor_kualitas || 0), 0) / quizzes.length).toFixed(2));
        }

        return res.json({
            success: true,
            kehadiran: hadirInfo,
            quiz_count: quizzes.length,
            quizzes,
            rata_quiz: {
                skor_disiplin: avgSikap,
                skor_produktivitas: avgProd,
                skor_kualitas: avgKual
            }
        });
    } catch (err) {
        console.error('Error GET /api/kpi/auto-hitung:', err.message);
        return res.status(500).json({ success: false, message: 'Gagal menghitung KPI otomatis.' });
    }
});

app.get('/api/kpi/dashboard', requireRoles('superadmin', 'hrd', 'admin', 'direktur', 'manager'), async (req, res) => {
    const periode = (req.query.periode || '').trim();
    const departemen = (req.query.departemen || '').trim();
    const search = (req.query.search || '').trim();

    try {
        await ensureKpiSchema();

        let sql = `
            SELECT
                p.id,
                p.karyawan_id,
                p.periode,
                COALESCE(p.skor_kehadiran, 0)::numeric(5,2) AS skor_kehadiran,
                COALESCE(p.skor_produktivitas, 0)::numeric(5,2) AS skor_produktivitas,
                COALESCE(p.skor_kualitas, 0)::numeric(5,2) AS skor_kualitas,
                COALESCE(p.skor_disiplin, 0)::numeric(5,2) AS skor_disiplin,
                COALESCE(p.total_skor, 0)::numeric(5,2) AS total_skor,
                COALESCE(NULLIF(TRIM(p.predikat), ''), '-') AS predikat,
                COALESCE(p.catatan, '') AS catatan,
                COALESCE(k.nik, '-') AS nik,
                COALESCE(k.nama_lengkap, '-') AS nama_lengkap,
                COALESCE(k.jabatan, '-') AS jabatan,
                COALESCE(NULLIF(TRIM(k.departemen), ''), 'Umum') AS departemen
            FROM penilaian_kpi p
            LEFT JOIN karyawan k ON p.karyawan_id = k.id
            WHERE 1=1
        `;
        const params = [];

        if (periode) {
            params.push(periode);
            sql += ` AND p.periode = $${params.length}`;
        }
        if (departemen && departemen.toUpperCase() !== 'ALL') {
            params.push(departemen);
            sql += ` AND UPPER(TRIM(COALESCE(k.departemen, ''))) = UPPER($${params.length})`;
        }
        if (search) {
            params.push(`%${search}%`);
            sql += ` AND (
                COALESCE(k.nama_lengkap, '') ILIKE $${params.length}
                OR COALESCE(k.nik, '') ILIKE $${params.length}
                OR COALESCE(k.jabatan, '') ILIKE $${params.length}
                OR COALESCE(k.departemen, '') ILIKE $${params.length}
            )`;
        }

        sql += ` ORDER BY p.total_skor DESC, k.nama_lengkap ASC, p.id DESC`;

        const rowsRes = await pool.query(sql, params);
        const rows = rowsRes.rows;

        const jumlahDinilai = rows.length;
        const rataTotal = jumlahDinilai > 0
            ? Number((rows.reduce((s, r) => s + Number(r.total_skor || 0), 0) / jumlahDinilai).toFixed(2))
            : 0;
        const rataKehadiran = jumlahDinilai > 0
            ? Number((rows.reduce((s, r) => s + Number(r.skor_kehadiran || 0), 0) / jumlahDinilai).toFixed(2))
            : 0;
        const sangatBaikCount = rows.filter(r => Number(r.total_skor || 0) >= 90).length;
        const perluPembinaanCount = rows.filter(r => Number(r.total_skor || 0) < 60).length;

        const deptMap = new Map();
        rows.forEach(r => {
            const dName = r.departemen || 'Umum';
            if (!deptMap.has(dName)) {
                deptMap.set(dName, { departemen: dName, jumlah: 0, sumSkor: 0 });
            }
            const item = deptMap.get(dName);
            item.jumlah += 1;
            item.sumSkor += Number(r.total_skor || 0);
        });

        const byDepartemen = Array.from(deptMap.values())
            .map(d => ({
                departemen: d.departemen,
                jumlah: d.jumlah,
                rata_skor: Number((d.sumSkor / d.jumlah).toFixed(2))
            }))
            .sort((a, b) => b.rata_skor - a.rata_skor);

        const periodsRes = await pool.query(`
            SELECT DISTINCT periode
            FROM penilaian_kpi
            WHERE periode IS NOT NULL AND TRIM(periode) <> ''
            ORDER BY periode DESC
        `);

        const activeUser = getActiveSessionUser(req);

        return res.json({
            success: true,
            can_input: canInputOrManageKpi(req),
            role: (activeUser && activeUser.role) || 'Viewer',
            summary: {
                jumlah_dinilai: jumlahDinilai,
                rata_total: rataTotal,
                rata_kehadiran: rataKehadiran,
                sangat_baik: sangatBaikCount,
                perlu_pembinaan: perluPembinaanCount
            },
            periods: periodsRes.rows.map(p => p.periode),
            by_departemen: byDepartemen,
            data: rows
        });
    } catch (err) {
        console.error('Error GET /api/kpi/dashboard:', err.message);
        return res.status(500).json({ success: false, message: 'Gagal memuat dashboard laporan KPI.' });
    }
});

app.post('/api/kpi/quiz-mingguan', requireRoles('superadmin', 'hrd', 'admin'), async (req, res) => {
    const b = req.body || {};
    const karyawanId = parseInt(b.karyawan_id, 10);
    const periodeBulan = (b.periode_bulan || '').trim();
    const sesiKe = parseInt(b.sesi_ke, 10) === 2 ? 2 : 1;

    if (!karyawanId || !periodeBulan) {
        return res.json({ success: false, message: 'Karyawan dan periode bulan wajib dipilih.' });
    }

    const sikap = Math.min(100, Math.max(0, Number(b.skor_sikap) || 0));
    const prod = Math.min(100, Math.max(0, Number(b.skor_produktivitas) || 0));
    const kual = Math.min(100, Math.max(0, Number(b.skor_kualitas) || 0));
    const rataQuiz = Number(((sikap + prod + kual) / 3).toFixed(2));
    const catatan = (b.catatan || '').trim() || null;

    try {
        await ensureKpiSchema();
        await pool.query(
            `INSERT INTO kpi_quiz_mingguan (
                karyawan_id, periode_bulan, sesi_ke, skor_sikap, skor_produktivitas, skor_kualitas, rata_quiz, catatan
             )
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
             ON CONFLICT (karyawan_id, periode_bulan, sesi_ke)
             DO UPDATE SET
                skor_sikap = EXCLUDED.skor_sikap,
                skor_produktivitas = EXCLUDED.skor_produktivitas,
                skor_kualitas = EXCLUDED.skor_kualitas,
                rata_quiz = EXCLUDED.rata_quiz,
                catatan = EXCLUDED.catatan,
                updated_at = NOW()`,
            [karyawanId, periodeBulan, sesiKe, sikap, prod, kual, rataQuiz, catatan]
        );

        await syncPenilaianKpiBulananOtomatis(karyawanId, periodeBulan);

        return res.json({
            success: true,
            message: `Quiz 2 Mingguan (Sesi ${sesiKe}) periode ${periodeBulan} tersimpan (Rata-rata: ${rataQuiz}).`
        });
    } catch (err) {
        console.error('Error POST /api/kpi/quiz-mingguan:', err.message);
        return res.status(500).json({ success: false, message: 'Gagal menyimpan quiz 2 mingguan.' });
    }
});

app.get('/api/kpi', requireRoles('superadmin', 'hrd', 'admin', 'direktur', 'manager'), async (req, res) => {
    const periode = (req.query.periode || '').trim();
    const search = (req.query.search || '').trim();

    try {
        await ensureKpiSchema();
        let sql = `
            SELECT
                p.id,
                p.karyawan_id,
                p.periode,
                COALESCE(p.skor_kehadiran, 0)::numeric(5,2) AS skor_kehadiran,
                COALESCE(p.skor_produktivitas, 0)::numeric(5,2) AS skor_produktivitas,
                COALESCE(p.skor_kualitas, 0)::numeric(5,2) AS skor_kualitas,
                COALESCE(p.skor_disiplin, 0)::numeric(5,2) AS skor_disiplin,
                COALESCE(p.total_skor, 0)::numeric(5,2) AS total_skor,
                COALESCE(NULLIF(TRIM(p.predikat), ''), '-') AS predikat,
                COALESCE(p.catatan, '') AS catatan,
                COALESCE(k.nik, '-') AS nik,
                COALESCE(k.nama_lengkap, '-') AS nama_lengkap,
                COALESCE(k.jabatan, '-') AS jabatan,
                COALESCE(k.departemen, '-') AS departemen
            FROM penilaian_kpi p
            LEFT JOIN karyawan k ON p.karyawan_id = k.id
            WHERE 1=1
        `;
        const params = [];

        if (periode) {
            params.push(`%${periode}%`);
            sql += ` AND p.periode ILIKE $${params.length}`;
        }
        if (search) {
            params.push(`%${search}%`);
            sql += ` AND (
                COALESCE(k.nama_lengkap, '') ILIKE $${params.length}
                OR COALESCE(k.nik, '') ILIKE $${params.length}
                OR COALESCE(k.jabatan, '') ILIKE $${params.length}
                OR COALESCE(k.departemen, '') ILIKE $${params.length}
            )`;
        }

        sql += ` ORDER BY p.periode DESC, p.total_skor DESC, p.id DESC`;

        const result = await pool.query(sql, params);
        return res.json({
            success: true,
            can_input: canInputOrManageKpi(req),
            data: result.rows
        });
    } catch (err) {
        console.error('Error GET /api/kpi:', err.message);
        return res.status(500).json({ success: false, message: 'Gagal memuat data KPI.' });
    }
});

app.post('/api/kpi', requireRoles('superadmin', 'hrd', 'admin'), async (req, res) => {
    const b = req.body || {};
    const karyawanId = parseInt(b.karyawan_id, 10);
    const periode = (b.periode || '').trim();

    if (!karyawanId || !periode) {
        return res.json({ success: false, message: 'Karyawan dan periode KPI wajib dipilih/diisi.' });
    }

    try {
        await ensureKpiSchema();

        let sKehadiran = Number(b.skor_kehadiran);
        if (b.auto_kehadiran !== false || Number.isNaN(sKehadiran)) {
            const autoHadir = await hitungKehadiranOtomatisBulanan(karyawanId, periode);
            sKehadiran = autoHadir.skor;
        }
        sKehadiran = Math.min(100, Math.max(0, sKehadiran));

        const sProduktivitas = Math.min(100, Math.max(0, Number(b.skor_produktivitas) || 0));
        const sKualitas = Math.min(100, Math.max(0, Number(b.skor_kualitas) || 0));
        const sDisiplin = Math.min(100, Math.max(0, Number(b.skor_disiplin) || 0));

        const totalSkor = Number(((sKehadiran + sProduktivitas + sKualitas + sDisiplin) / 4).toFixed(2));
        const predikat = hitungPredikatKpi(totalSkor);
        const catatan = (b.catatan || '').trim() || null;

        const existing = await pool.query(
            `SELECT id FROM penilaian_kpi WHERE karyawan_id = $1 AND periode = $2 LIMIT 1`,
            [karyawanId, periode]
        );

        if (existing.rows.length > 0) {
            await pool.query(
                `UPDATE penilaian_kpi
                 SET skor_kehadiran = $1,
                     skor_produktivitas = $2,
                     skor_kualitas = $3,
                     skor_disiplin = $4,
                     total_skor = $5,
                     predikat = $6,
                     catatan = $7,
                     updated_at = NOW()
                 WHERE id = $8`,
                [sKehadiran, sProduktivitas, sKualitas, sDisiplin, totalSkor, predikat, catatan, existing.rows[0].id]
            );
        } else {
            await pool.query(
                `INSERT INTO penilaian_kpi (
                    karyawan_id, periode, skor_kehadiran, skor_produktivitas,
                    skor_kualitas, skor_disiplin, total_skor, predikat, catatan
                 )
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
                [karyawanId, periode, sKehadiran, sProduktivitas, sKualitas, sDisiplin, totalSkor, predikat, catatan]
            );
        }

        return res.json({
            success: true,
            message: `KPI periode ${periode} tersimpan (Hadir Otomatis: ${sKehadiran} | Total: ${totalSkor} - ${predikat}).`
        });
    } catch (err) {
        console.error('Error POST /api/kpi:', err.message);
        return res.status(500).json({ success: false, message: 'Gagal menyimpan penilaian KPI.' });
    }
});

app.delete('/api/kpi/:id', requireRoles('superadmin', 'hrd', 'admin'), async (req, res) => {
    const id = parseInt(req.params.id, 10);
    if (!id) return res.json({ success: false, message: 'ID KPI tidak valid.' });

    try {
        await ensureKpiSchema();
        await pool.query(`DELETE FROM penilaian_kpi WHERE id = $1`, [id]);
        return res.json({ success: true, message: 'Data penilaian KPI berhasil dihapus.' });
    } catch (err) {
        console.error('Error DELETE /api/kpi/:id:', err.message);
        return res.status(500).json({ success: false, message: 'Gagal menghapus data KPI.' });
    }
});

// === AUTO-MIGRASI & ENDPOINT MANAJEMEN AKUN (USERS - TANPA DUPLIKASI) ===
let usersSchemaReadyPromise = null;

async function ensureUsersSchema() {
    if (usersSchemaReadyPromise) {
        return usersSchemaReadyPromise;
    }

    usersSchemaReadyPromise = (async () => {
        try {
            await pool.query(`
                CREATE TABLE IF NOT EXISTS users (
                    id SERIAL PRIMARY KEY,
                    username VARCHAR(80) UNIQUE NOT NULL,
                    password VARCHAR(255) NOT NULL,
                    nama_lengkap VARCHAR(120) NOT NULL,
                    role VARCHAR(40) NOT NULL DEFAULT 'Admin',
                    departemen VARCHAR(100) DEFAULT '-',
                    created_at TIMESTAMP DEFAULT NOW()
                );
            `);
        } catch (err) {
            usersSchemaReadyPromise = null;
            throw err;
        }
    })();

    return usersSchemaReadyPromise;
}

async function queryAllUsers(search = '') {
    await ensureUsersSchema();

    let sql = `
        SELECT
            id,
            COALESCE(to_jsonb(users)->>'username', '') AS username,
            COALESCE(to_jsonb(users)->>'nama_lengkap', to_jsonb(users)->>'nama', to_jsonb(users)->>'username', '-') AS nama_lengkap,
            COALESCE(to_jsonb(users)->>'role', to_jsonb(users)->>'hak_akses', 'Admin') AS role,
            COALESCE(NULLIF(TRIM(to_jsonb(users)->>'departemen'), ''), '-') AS departemen,
            COALESCE(NULLIF(TRIM(to_jsonb(users)->>'departemen'), ''), '-') AS keterangan
        FROM users
        WHERE 1=1
    `;
    const params = [];

    const trimmedSearch = String(search || '').trim();
    if (trimmedSearch) {
        params.push(`%${trimmedSearch}%`);
        sql += ` AND (
            COALESCE(to_jsonb(users)->>'username', '') ILIKE $${params.length}
            OR COALESCE(to_jsonb(users)->>'nama_lengkap', to_jsonb(users)->>'nama', '') ILIKE $${params.length}
            OR COALESCE(to_jsonb(users)->>'role', to_jsonb(users)->>'hak_akses', '') ILIKE $${params.length}
            OR COALESCE(to_jsonb(users)->>'departemen', '') ILIKE $${params.length}
        )`;
    }

    sql += ` ORDER BY id ASC`;

    const result = await pool.query(sql, params);
    return result.rows.map(r => ({
        ...r,
        nama: r.nama_lengkap,
        hak_akses: r.role
    }));
}

app.get('/manajemen-user', requireRoles('superadmin'), async (req, res) => {
    try {
        const users = await queryAllUsers(req.query.search || '');
        return res.render('manajemen_user.html', {
            page_title: 'Manajemen Akun',
            user: req.session?.user || null,
            currentUser: getActiveSessionUser(req),
            users
        });
    } catch (err) {
        console.error('Error GET /manajemen-user:', err.message);
        return res.render('manajemen_user.html', {
            page_title: 'Manajemen Akun',
            user: req.session?.user || null,
            currentUser: getActiveSessionUser(req),
            users: []
        });
    }
});

async function handleGetUsers(req, res) {
    try {
        const formatted = await queryAllUsers(req.query.search || '');
        return res.json({
            success: true,
            data: formatted,
            users: formatted,
            rows: formatted
        });
    } catch (err) {
        console.error('Error GET /api/users:', err.message);
        return res.status(500).json({ success: false, message: 'Gagal memuat daftar akun pengguna.' });
    }
}

async function handleCreateUser(req, res) {
    const b = req.body || {};
    const username = String(b.username || '').trim();
    const password = String(b.password || '').trim();
    const namaLengkap = String(b.nama_lengkap || b.nama || '').trim();
    const role = String(b.role || b.hak_akses || 'Admin').trim();
    const departemen = String(b.departemen || b.keterangan || '-').trim() || '-';

    if (!username || !password || !namaLengkap) {
        return res.json({ success: false, message: 'Username, Nama Lengkap, dan Password wajib diisi.' });
    }

    try {
        await ensureUsersSchema();

        await pool.query(
            `INSERT INTO users (username, password, nama_lengkap, role, departemen)
             VALUES ($1, $2, $3, $4, $5)
             ON CONFLICT (username)
             DO UPDATE SET
                nama_lengkap = EXCLUDED.nama_lengkap,
                role = EXCLUDED.role,
                password = EXCLUDED.password,
                departemen = EXCLUDED.departemen`,
            [username, password, namaLengkap, role, departemen]
        );

        return res.json({
            success: true,
            message: `Akun "${username}" (${role}) berhasil disimpan.`
        });
    } catch (err) {
        console.error('Error POST /api/users:', err.message);
        return res.status(500).json({ success: false, message: 'Gagal menyimpan akun pengguna.' });
    }
}

async function handleDeleteUser(req, res) {
    const userId = parseInt(req.params.id, 10);
    if (!userId) return res.json({ success: false, message: 'ID akun tidak valid.' });

    try {
        await ensureUsersSchema();

        const check = await pool.query(`SELECT username FROM users WHERE id = $1 LIMIT 1`, [userId]);
        if (check.rows.length > 0 && String(check.rows[0].username || '').toLowerCase() === 'superadmin') {
            return res.json({ success: false, message: 'Akun utama "superadmin" tidak dapat dihapus.' });
        }

        await pool.query(`DELETE FROM users WHERE id = $1`, [userId]);
        return res.json({ success: true, message: 'Akun pengguna berhasil dihapus.' });
    } catch (err) {
        console.error('Error DELETE /api/users/:id:', err.message);
        return res.status(500).json({ success: false, message: 'Gagal menghapus akun pengguna.' });
    }
}

app.get('/api/users', requireRoles('superadmin'), handleGetUsers);
app.post('/api/users', requireRoles('superadmin'), handleCreateUser);
app.post('/api/user/tambah', requireRoles('superadmin'), handleCreateUser);

app.put('/api/users/:id/reset-password', requireRoles('superadmin'), async (req, res) => {
    const userId = parseInt(req.params.id, 10);
    const newPassword = String((req.body || {}).password || '').trim();

    if (!userId || !newPassword) {
        return res.json({ success: false, message: 'ID akun dan password baru wajib diisi.' });
    }

    try {
        await ensureUsersSchema();
        await pool.query(
            `UPDATE users SET password = $1 WHERE id = $2`,
            [newPassword, userId]
        );
        return res.json({ success: true, message: 'Password akun berhasil diperbarui.' });
    } catch (err) {
        console.error('Error PUT /api/users/:id/reset-password:', err.message);
        return res.status(500).json({ success: false, message: 'Gagal mereset password akun.' });
    }
});

app.delete('/api/users/:id', requireRoles('superadmin'), handleDeleteUser);
app.delete('/api/user/hapus/:id', requireRoles('superadmin'), handleDeleteUser);

// === AUTO-MIGRASI & ENDPOINT PAYROLL GAJI ===
let payrollSchemaReadyPromise = null;

async function ensurePayrollSchema() {
    if (payrollSchemaReadyPromise) {
        return payrollSchemaReadyPromise;
    }

    payrollSchemaReadyPromise = (async () => {
        try {
            await pool.query(`
                ALTER TABLE karyawan
                    ADD COLUMN IF NOT EXISTS gaji_pokok NUMERIC(14,2) DEFAULT 0,
                    ADD COLUMN IF NOT EXISTS tunjangan_tetap NUMERIC(14,2) DEFAULT 0,
                    ADD COLUMN IF NOT EXISTS tarif_lembur_jam NUMERIC(12,2) DEFAULT 0;

                CREATE TABLE IF NOT EXISTS payroll_gaji (
                    id SERIAL PRIMARY KEY,
                    karyawan_id INT REFERENCES karyawan(id) ON DELETE CASCADE,
                    periode_bulan VARCHAR(7) NOT NULL,
                    hari_hadir INT DEFAULT 0,
                    hari_alpha INT DEFAULT 0,
                    menit_terlambat INT DEFAULT 0,
                    jam_lembur NUMERIC(8,2) DEFAULT 0,
                    gaji_pokok NUMERIC(14,2) DEFAULT 0,
                    tunjangan NUMERIC(14,2) DEFAULT 0,
                    uang_lembur NUMERIC(14,2) DEFAULT 0,
                    insentif_kpi NUMERIC(14,2) DEFAULT 0,
                    potongan_absensi NUMERIC(14,2) DEFAULT 0,
                    potongan_lain NUMERIC(14,2) DEFAULT 0,
                    gaji_bersih NUMERIC(14,2) DEFAULT 0,
                    status_bayar VARCHAR(20) DEFAULT 'Draft',
                    catatan TEXT,
                    created_at TIMESTAMP DEFAULT NOW(),
                    updated_at TIMESTAMP DEFAULT NOW(),
                    UNIQUE(karyawan_id, periode_bulan)
                );
            `);
        } catch (err) {
            payrollSchemaReadyPromise = null;
            throw err;
        }
    })();

    return payrollSchemaReadyPromise;
}

app.get(['/payroll-gaji', '/Payroll Gaji', '/payroll%20gaji'], requireRoles('superadmin', 'hrd', 'admin'), (req, res) => {
    res.render('payroll_gaji.html');
});

app.get('/api/payroll/hitung-otomatis', requireRoles('superadmin', 'hrd', 'admin'), async (req, res) => {
    const karyawanId = parseInt(req.query.karyawan_id, 10);
    const periode = (req.query.periode || '').trim();

    if (!karyawanId || !periode) {
        return res.json({ success: false, message: 'Karyawan dan periode bulan wajib dipilih.' });
    }

    try {
        await ensurePayrollSchema();

        const empRes = await pool.query(
            `SELECT
                id,
                COALESCE(gaji_pokok, 0)::numeric(14,2) AS gaji_pokok,
                COALESCE(tunjangan_tetap, 0)::numeric(14,2) AS tunjangan_tetap,
                COALESCE(tarif_lembur_jam, 0)::numeric(12,2) AS tarif_lembur_jam
             FROM karyawan
             WHERE id = $1
             LIMIT 1`,
            [karyawanId]
        );
        const emp = empRes.rows[0] || { gaji_pokok: 0, tunjangan_tetap: 0, tarif_lembur_jam: 0 };

        const match = /^(\d{4})-(\d{2})$/.exec(periode);
        let abs = { hadir: 0, alpha: 0, menit_terlambat: 0, jam_lembur: 0 };

        if (match) {
            const year = parseInt(match[1], 10);
            const monthIndex = parseInt(match[2], 10) - 1;
            const startDate = `${match[1]}-${match[2]}-01`;
            const lastDay = new Date(year, monthIndex + 1, 0).getDate();
            const endDate = `${match[1]}-${match[2]}-${String(lastDay).padStart(2, '0')}`;

            const absRes = await pool.query(
                `SELECT
                    COUNT(*) FILTER (WHERE UPPER(COALESCE(status_kehadiran, '')) IN ('HADIR', 'TERLAMBAT'))::int AS hadir,
                    COUNT(*) FILTER (WHERE UPPER(COALESCE(status_kehadiran, '')) = 'ALPHA')::int AS alpha,
                    COALESCE(SUM(COALESCE(menit_terlambat, 0)), 0)::int AS menit_terlambat,
                    COALESCE(SUM(
                        CASE
                            WHEN total_jam_lembur::text ~ '^[0-9]+(\\.[0-9]+)?$' THEN total_jam_lembur::numeric
                            ELSE 0
                        END
                    ), 0)::numeric(8,2) AS jam_lembur
                 FROM absensi
                 WHERE karyawan_id = $1
                   AND tanggal >= $2::date
                   AND tanggal <= $3::date`,
                [karyawanId, startDate, endDate]
            );
            if (absRes.rows[0]) abs = absRes.rows[0];
        }

        let insentifKpi = 0;
        try {
            const kpiRes = await pool.query(
                `SELECT COALESCE(total_skor, 0)::numeric(5,2) AS total_skor
                 FROM penilaian_kpi
                 WHERE karyawan_id = $1 AND periode = $2
                 ORDER BY id DESC LIMIT 1`,
                [karyawanId, periode]
            );
            if (kpiRes.rows.length > 0 && Number(kpiRes.rows[0].total_skor) >= 90) {
                insentifKpi = 250000;
            }
        } catch (_) {}

        const gajiPokok = Number(emp.gaji_pokok) || 0;
        const tunjangan = Number(emp.tunjangan_tetap) || 0;
        const tarifLembur = Number(emp.tarif_lembur_jam) > 0 ? Number(emp.tarif_lembur_jam) : 20000;
        const jamLembur = Number(abs.jam_lembur) || 0;
        const uangLembur = Number((jamLembur * tarifLembur).toFixed(2));

        const potonganPerAlpha = gajiPokok > 0 ? (gajiPokok / 22) : 0;
        const potonganAbsensi = Number(((Number(abs.alpha) * potonganPerAlpha) + (Number(abs.menit_terlambat) * 1000)).toFixed(2));

        return res.json({
            success: true,
            data: {
                hari_hadir: Number(abs.hadir) || 0,
                hari_alpha: Number(abs.alpha) || 0,
                menit_terlambat: Number(abs.menit_terlambat) || 0,
                jam_lembur: jamLembur,
                gaji_pokok: gajiPokok,
                tunjangan,
                uang_lembur: uangLembur,
                insentif_kpi: insentifKpi,
                potongan_absensi: potonganAbsensi
            }
        });
    } catch (err) {
        console.error('Error GET /api/payroll/hitung-otomatis:', err.message);
        return res.status(500).json({ success: false, message: 'Gagal menghitung komponen gaji otomatis.' });
    }
});

app.get('/api/payroll', requireRoles('superadmin', 'hrd', 'admin'), async (req, res) => {
    const periode = (req.query.periode || '').trim();
    const search = (req.query.search || '').trim();

    try {
        await ensurePayrollSchema();

        let sql = `
            SELECT
                p.id,
                p.karyawan_id,
                p.periode_bulan,
                COALESCE(p.hari_hadir, 0)::int AS hari_hadir,
                COALESCE(p.hari_alpha, 0)::int AS hari_alpha,
                COALESCE(p.menit_terlambat, 0)::int AS menit_terlambat,
                COALESCE(p.jam_lembur, 0)::numeric(8,2) AS jam_lembur,
                COALESCE(p.gaji_pokok, 0)::numeric(14,2) AS gaji_pokok,
                COALESCE(p.tunjangan, 0)::numeric(14,2) AS tunjangan,
                COALESCE(p.uang_lembur, 0)::numeric(14,2) AS uang_lembur,
                COALESCE(p.insentif_kpi, 0)::numeric(14,2) AS insentif_kpi,
                COALESCE(p.potongan_absensi, 0)::numeric(14,2) AS potongan_absensi,
                COALESCE(p.potongan_lain, 0)::numeric(14,2) AS potongan_lain,
                COALESCE(p.gaji_bersih, 0)::numeric(14,2) AS gaji_bersih,
                COALESCE(p.status_bayar, 'Draft') AS status_bayar,
                COALESCE(p.catatan, '') AS catatan,
                COALESCE(k.nik, '-') AS nik,
                COALESCE(k.nama_lengkap, '-') AS nama_lengkap,
                COALESCE(k.jabatan, '-') AS jabatan,
                COALESCE(k.departemen, '-') AS departemen
            FROM payroll_gaji p
            LEFT JOIN karyawan k ON p.karyawan_id = k.id
            WHERE 1=1
        `;
        const params = [];

        if (periode) {
            params.push(periode);
            sql += ` AND p.periode_bulan = $${params.length}`;
        }
        if (search) {
            params.push(`%${search}%`);
            sql += ` AND (
                COALESCE(k.nama_lengkap, '') ILIKE $${params.length}
                OR COALESCE(k.nik, '') ILIKE $${params.length}
                OR COALESCE(k.jabatan, '') ILIKE $${params.length}
                OR COALESCE(k.departemen, '') ILIKE $${params.length}
            )`;
        }

        sql += ` ORDER BY p.periode_bulan DESC, k.nama_lengkap ASC, p.id DESC`;

        const result = await pool.query(sql, params);
        return res.json({ success: true, data: result.rows });
    } catch (err) {
        console.error('Error GET /api/payroll:', err.message);
        return res.status(500).json({ success: false, message: 'Gagal memuat data payroll gaji.' });
    }
});

app.post('/api/payroll', requireRoles('superadmin', 'hrd', 'admin'), async (req, res) => {
    const b = req.body || {};
    const karyawanId = parseInt(b.karyawan_id, 10);
    const periodeBulan = (b.periode_bulan || '').trim();

    if (!karyawanId || !periodeBulan) {
        return res.json({ success: false, message: 'Karyawan dan periode bulan wajib dipilih.' });
    }

    const hariHadir = Math.max(0, parseInt(b.hari_hadir, 10) || 0);
    const hariAlpha = Math.max(0, parseInt(b.hari_alpha, 10) || 0);
    const menitTerlambat = Math.max(0, parseInt(b.menit_terlambat, 10) || 0);
    const jamLembur = Math.max(0, Number(b.jam_lembur) || 0);

    const gajiPokok = Math.max(0, Number(b.gaji_pokok) || 0);
    const tunjangan = Math.max(0, Number(b.tunjangan) || 0);
    const uangLembur = Math.max(0, Number(b.uang_lembur) || 0);
    const insentifKpi = Math.max(0, Number(b.insentif_kpi) || 0);
    const potonganAbsensi = Math.max(0, Number(b.potongan_absensi) || 0);
    const potonganLain = Math.max(0, Number(b.potongan_lain) || 0);

    const gajiBersih = Number(
        Math.max(0, (gajiPokok + tunjangan + uangLembur + insentifKpi) - (potonganAbsensi + potonganLain)).toFixed(2)
    );

    const statusBayar = ['Draft', 'Dibayar'].includes(b.status_bayar) ? b.status_bayar : 'Draft';
    const catatan = (b.catatan || '').trim() || null;

    try {
        await ensurePayrollSchema();

        await pool.query(
            `UPDATE karyawan
             SET gaji_pokok = $1,
                 tunjangan_tetap = $2
             WHERE id = $3`,
            [gajiPokok, tunjangan, karyawanId]
        );

        await pool.query(
            `INSERT INTO payroll_gaji (
                karyawan_id, periode_bulan, hari_hadir, hari_alpha, menit_terlambat, jam_lembur,
                gaji_pokok, tunjangan, uang_lembur, insentif_kpi, potongan_absensi, potongan_lain,
                gaji_bersih, status_bayar, catatan
             )
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
             ON CONFLICT (karyawan_id, periode_bulan)
             DO UPDATE SET
                hari_hadir = EXCLUDED.hari_hadir,
                hari_alpha = EXCLUDED.hari_alpha,
                menit_terlambat = EXCLUDED.menit_terlambat,
                jam_lembur = EXCLUDED.jam_lembur,
                gaji_pokok = EXCLUDED.gaji_pokok,
                tunjangan = EXCLUDED.tunjangan,
                uang_lembur = EXCLUDED.uang_lembur,
                insentif_kpi = EXCLUDED.insentif_kpi,
                potongan_absensi = EXCLUDED.potongan_absensi,
                potongan_lain = EXCLUDED.potongan_lain,
                gaji_bersih = EXCLUDED.gaji_bersih,
                status_bayar = EXCLUDED.status_bayar,
                catatan = EXCLUDED.catatan,
                updated_at = NOW()`,
            [
                karyawanId, periodeBulan, hariHadir, hariAlpha, menitTerlambat, jamLembur,
                gajiPokok, tunjangan, uangLembur, insentifKpi, potonganAbsensi, potonganLain,
                gajiBersih, statusBayar, catatan
            ]
        );

        return res.json({
            success: true,
            message: `Slip payroll periode ${periodeBulan} tersimpan (Gaji Bersih: Rp ${gajiBersih.toLocaleString('id-ID')}).`
        });
    } catch (err) {
        console.error('Error POST /api/payroll:', err.message);
        return res.status(500).json({ success: false, message: 'Gagal menyimpan data payroll gaji.' });
    }
});

app.put('/api/payroll/:id/status', requireRoles('superadmin', 'hrd', 'admin'), async (req, res) => {
    const id = parseInt(req.params.id, 10);
    const statusBayar = (req.body || {}).status_bayar === 'Dibayar' ? 'Dibayar' : 'Draft';
    if (!id) return res.json({ success: false, message: 'ID payroll tidak valid.' });

    try {
        await ensurePayrollSchema();
        await pool.query(
            `UPDATE payroll_gaji SET status_bayar = $1, updated_at = NOW() WHERE id = $2`,
            [statusBayar, id]
        );
        return res.json({ success: true, message: `Status pembayaran diubah menjadi ${statusBayar}.` });
    } catch (err) {
        console.error('Error PUT /api/payroll/:id/status:', err.message);
        return res.status(500).json({ success: false, message: 'Gagal mengubah status pembayaran.' });
    }
});

app.delete('/api/payroll/:id', requireRoles('superadmin', 'hrd', 'admin'), async (req, res) => {
    const id = parseInt(req.params.id, 10);
    if (!id) return res.json({ success: false, message: 'ID payroll tidak valid.' });

    try {
        await ensurePayrollSchema();
        await pool.query(`DELETE FROM payroll_gaji WHERE id = $1`, [id]);
        return res.json({ success: true, message: 'Data payroll berhasil dihapus.' });
    } catch (err) {
        console.error('Error DELETE /api/payroll/:id:', err.message);
        return res.status(500).json({ success: false, message: 'Gagal menghapus data payroll.' });
    }
});

app.get('/api/payroll/export', requireRoles('superadmin', 'hrd', 'admin'), async (req, res) => {
    const periode = (req.query.periode || '').trim();

    try {
        await ensurePayrollSchema();
        let sql = `
            SELECT
                p.periode_bulan,
                COALESCE(k.nik, '-') AS nik,
                COALESCE(k.nama_lengkap, '-') AS nama_lengkap,
                COALESCE(k.jabatan, '-') AS jabatan,
                COALESCE(k.departemen, '-') AS departemen,
                COALESCE(p.hari_hadir, 0)::int AS hari_hadir,
                COALESCE(p.hari_alpha, 0)::int AS hari_alpha,
                COALESCE(p.jam_lembur, 0)::numeric(8,2) AS jam_lembur,
                COALESCE(p.gaji_pokok, 0)::numeric(14,2) AS gaji_pokok,
                COALESCE(p.tunjangan, 0)::numeric(14,2) AS tunjangan,
                COALESCE(p.uang_lembur, 0)::numeric(14,2) AS uang_lembur,
                COALESCE(p.insentif_kpi, 0)::numeric(14,2) AS insentif_kpi,
                COALESCE(p.potongan_absensi, 0)::numeric(14,2) AS potongan_absensi,
                COALESCE(p.potongan_lain, 0)::numeric(14,2) AS potongan_lain,
                COALESCE(p.gaji_bersih, 0)::numeric(14,2) AS gaji_bersih,
                COALESCE(p.status_bayar, 'Draft') AS status_bayar
            FROM payroll_gaji p
            LEFT JOIN karyawan k ON p.karyawan_id = k.id
            WHERE 1=1
        `;
        const params = [];
        if (periode) {
            params.push(periode);
            sql += ` AND p.periode_bulan = $${params.length}`;
        }
        sql += ` ORDER BY p.periode_bulan DESC, k.nama_lengkap ASC`;

        const result = await pool.query(sql, params);
        const headers = [
            'Periode', 'NIK', 'Nama Lengkap', 'Jabatan', 'Departemen',
            'Hari Hadir', 'Hari Alpha', 'Jam Lembur', 'Gaji Pokok', 'Tunjangan',
            'Uang Lembur', 'Insentif KPI', 'Potongan Absensi', 'Potongan Lain',
            'Gaji Bersih', 'Status Bayar'
        ];
        const escapeCsv = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
        const lines = [
            headers.map(escapeCsv).join(','),
            ...result.rows.map(r => [
                r.periode_bulan, r.nik, r.nama_lengkap, r.jabatan, r.departemen,
                r.hari_hadir, r.hari_alpha, r.jam_lembur, r.gaji_pokok, r.tunjangan,
                r.uang_lembur, r.insentif_kpi, r.potongan_absensi, r.potongan_lain,
                r.gaji_bersih, r.status_bayar
            ].map(escapeCsv).join(','))
        ];

        const filename = `rekap-payroll-${periode || 'all'}.csv`;
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        return res.status(200).send('\uFEFF' + lines.join('\r\n'));
    } catch (err) {
        console.error('Error GET /api/payroll/export:', err.message);
        return res.status(500).json({ success: false, message: 'Gagal mengekspor data payroll.' });
    }
});

async function syncAbsensiFromApprovedPengajuan(client, pengajuanRow) {
    if (!pengajuanRow || !pengajuanRow.karyawan_id || !pengajuanRow.tgl_mulai) return;

    const jenisLower = String(pengajuanRow.jenis || '').toLowerCase();
    let statusAbsensi = 'IZIN';
    if (jenisLower.includes('sakit')) statusAbsensi = 'SAKIT';
    else if (jenisLower.includes('cuti')) statusAbsensi = 'CUTI';

    const tglMulai = pengajuanRow.tgl_mulai;
    const tglSelesai = pengajuanRow.tgl_selesai || tglMulai;
    const ket = `Pengajuan ${pengajuanRow.jenis || statusAbsensi}: ${pengajuanRow.keterangan || '-'}`;

    await client.query(
        `WITH dates AS (
            SELECT d::date AS tgl
            FROM generate_series($2::date, $3::date, '1 day'::interval) d
        )
        UPDATE absensi a
        SET status_kehadiran = $4,
            keterangan = COALESCE(NULLIF(TRIM(a.keterangan), ''), $5)
        FROM dates
        WHERE a.karyawan_id = $1
          AND a.tanggal = dates.tgl`,
        [pengajuanRow.karyawan_id, tglMulai, tglSelesai, statusAbsensi, ket]
    );

    await client.query(
        `WITH dates AS (
            SELECT d::date AS tgl
            FROM generate_series($2::date, $3::date, '1 day'::interval) d
        )
        INSERT INTO absensi (karyawan_id, tanggal, status_kehadiran, menit_terlambat, keterangan)
        SELECT $1, dates.tgl, $4, 0, $5
        FROM dates
        WHERE NOT EXISTS (
            SELECT 1 FROM absensi a WHERE a.karyawan_id = $1 AND a.tanggal = dates.tgl
        )`,
        [pengajuanRow.karyawan_id, tglMulai, tglSelesai, statusAbsensi, ket]
    );
}

// --- ENDPOINT LEMBUR (OVERTIME) + SPKL ---
function formatHariIndonesia(dateStr) {
    const hariList = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
    const bulanList = [
        'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
        'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
    ];
    const d = new Date(`${dateStr}T00:00:00`);
    if (Number.isNaN(d.getTime())) return dateStr;
    return `${hariList[d.getDay()]}, ${d.getDate()} ${bulanList[d.getMonth()]} ${d.getFullYear()}`;
}

function hitungSelisihJamLabel(mulaiStr, selesaiStr) {
    if (!mulaiStr || !selesaiStr) return '-';
    const [mH, mM] = mulaiStr.split(':').map(Number);
    const [sH, sM] = selesaiStr.split(':').map(Number);
    if ([mH, mM, sH, sM].some(Number.isNaN)) return '-';

    let startMins = mH * 60 + mM;
    let endMins = sH * 60 + sM;
    if (endMins < startMins) endMins += 24 * 60;

    const diffMins = endMins - startMins;
    const jam = Math.floor(diffMins / 60);
    const menit = diffMins % 60;
    if (menit === 0) return `${jam} Jam`;
    return `${jam} Jam ${menit} Mnt`;
}

app.post('/api/mulai-lembur', requireLogin, async (req, res) => {
    const b = req.body || {};
    const karyawanId = parseInt(b.karyawan_id || req.session?.user?.id, 10);
    if (!karyawanId) {
        return res.status(400).json({ success: false, message: 'ID karyawan tidak ditemukan.' });
    }

    const now = new Date();
    const tglStr = b.tanggal || now.toISOString().split('T')[0];
    const jamSekarang = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const rencanaMulai = (b.rencana_mulai || jamSekarang).trim();
    const rencanaSelesai = (b.rencana_selesai || '').trim();
    const alasanLembur = String(b.alasan_lembur || b.keterangan || 'Pekerjaan lembur operasional').trim();
    const keterangan = String(b.keterangan || '-').trim();

    try {
        await ensureSpklSchema();

        const empRes = await pool.query(
            `SELECT id, nama_lengkap, nik, departemen, jabatan FROM karyawan WHERE id = $1 LIMIT 1`,
            [karyawanId]
        );
        const emp = empRes.rows[0] || {};
        const bagianLabel = b.bagian || emp.departemen || emp.jabatan || 'Umum';
        const hariLabel = formatHariIndonesia(tglStr);
        const rencanaJumlah = rencanaSelesai ? hitungSelisihJamLabel(rencanaMulai, rencanaSelesai) : '-';

        const activeSpkl = await pool.query(
            `SELECT id FROM lembur_spkl
             WHERE karyawan_id = $1 AND tanggal = $2 AND status_lembur = 'Berjalan'
             ORDER BY id DESC LIMIT 1`,
            [karyawanId, tglStr]
        );

        let spklId;
        if (activeSpkl.rows.length > 0) {
            spklId = activeSpkl.rows[0].id;
            await pool.query(
                `UPDATE lembur_spkl
                 SET bagian = $1,
                     hari_label = $2,
                     rencana_mulai = $3,
                     rencana_selesai = COALESCE(NULLIF($4, ''), rencana_selesai),
                     rencana_jumlah = CASE WHEN $4 <> '' THEN $5 ELSE rencana_jumlah END,
                     alasan_lembur = $6,
                     aktual_mulai = COALESCE(aktual_mulai, $7),
                     keterangan = $8,
                     updated_at = NOW()
                 WHERE id = $9`,
                [bagianLabel, hariLabel, rencanaMulai, rencanaSelesai, rencanaJumlah, alasanLembur, jamSekarang, keterangan, spklId]
            );
        } else {
            const insRes = await pool.query(
                `INSERT INTO lembur_spkl (
                    karyawan_id, tanggal, hari_label, bagian, shift_label,
                    rencana_mulai, rencana_selesai, rencana_jumlah,
                    alasan_lembur, aktual_mulai, keterangan, status_lembur
                 )
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'Berjalan')
                 RETURNING id`,
                [
                    karyawanId, tglStr, hariLabel, bagianLabel, b.shift_label || '',
                    rencanaMulai, rencanaSelesai || null, rencanaJumlah,
                    alasanLembur, jamSekarang, keterangan
                ]
            );
            spklId = insRes.rows[0].id;
        }

        await pool.query(`
            ALTER TABLE absensi
                ADD COLUMN IF NOT EXISTS lembur_mulai TIMESTAMP,
                ADD COLUMN IF NOT EXISTS lembur_selesai TIMESTAMP,
                ADD COLUMN IF NOT EXISTS total_jam_lembur VARCHAR(20)
        `);
        await pool.query(
            `UPDATE absensi
             SET lembur_mulai = COALESCE(lembur_mulai, NOW()), lembur_selesai = NULL
             WHERE karyawan_id = $1 AND tanggal = $2::date`,
            [karyawanId, tglStr]
        );

        return res.json({
            success: true,
            message: `Mulai lembur (${jamSekarang}) tercatat ke Form SPKL #${spklId}.`,
            spkl_id: spklId
        });
    } catch (err) {
        console.error('Error POST /api/mulai-lembur:', err.message);
        return res.status(500).json({ success: false, message: 'Gagal mencatat mulai lembur.' });
    }
});

app.post('/api/selesai-lembur', requireLogin, async (req, res) => {
    const b = req.body || {};
    const karyawanId = parseInt(b.karyawan_id || req.session?.user?.id, 10);
    if (!karyawanId) {
        return res.status(400).json({ success: false, message: 'ID karyawan tidak ditemukan.' });
    }

    const now = new Date();
    const tglStr = b.tanggal || now.toISOString().split('T')[0];
    const jamSelesai = (b.aktual_selesai || `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`).trim();

    try {
        await ensureSpklSchema();

        const spklRes = await pool.query(
            `SELECT * FROM lembur_spkl
             WHERE karyawan_id = $1 AND tanggal = $2
             ORDER BY id DESC LIMIT 1`,
            [karyawanId, tglStr]
        );

        if (spklRes.rows.length === 0) {
            return res.json({ success: false, message: 'Data Mulai Lembur hari ini belum tercatat.' });
        }

        const spkl = spklRes.rows[0];
        const mulaiAktual = spkl.aktual_mulai || spkl.rencana_mulai || jamSelesai;
        const durasiLabel = hitungSelisihJamLabel(mulaiAktual, jamSelesai);
        const alasanFinal = b.alasan_lembur ? String(b.alasan_lembur).trim() : spkl.alasan_lembur;

        await pool.query(
            `UPDATE lembur_spkl
             SET aktual_mulai = $1,
                 aktual_selesai = $2,
                 aktual_jumlah = $3,
                 alasan_lembur = $4,
                 status_lembur = 'Selesai',
                 updated_at = NOW()
             WHERE id = $5`,
            [mulaiAktual, jamSelesai, durasiLabel, alasanFinal, spkl.id]
        );

        await pool.query(
            `UPDATE absensi
             SET lembur_selesai = NOW(),
                 total_jam_lembur = COALESCE(total_jam_lembur, $3)
             WHERE karyawan_id = $1 AND tanggal = $2::date`,
            [karyawanId, tglStr, durasiLabel]
        );

        return res.json({
            success: true,
            message: `Selesai lembur (${jamSelesai}) tercatat. Aktual lembur: ${durasiLabel}.`,
            spkl_id: spkl.id,
            aktual_jumlah: durasiLabel
        });
    } catch (err) {
        console.error('Error POST /api/selesai-lembur:', err.message);
        return res.status(500).json({ success: false, message: 'Gagal mencatat selesai lembur.' });
    }
});

app.get('/api/lembur/spkl', requireLogin, async (req, res) => {
    const { karyawan_id, tanggal, start_date, end_date } = req.query || {};
    const conds = ['1=1'];
    const params = [];

    if (karyawan_id) {
        params.push(parseInt(karyawan_id, 10));
        conds.push(`s.karyawan_id = $${params.length}`);
    }
    if (tanggal) {
        params.push(tanggal);
        conds.push(`s.tanggal = $${params.length}::date`);
    }
    if (start_date && end_date) {
        params.push(start_date, end_date);
        conds.push(`s.tanggal BETWEEN $${params.length - 1}::date AND $${params.length}::date`);
    }

    try {
        await ensureSpklSchema();

        const result = await pool.query(
            `SELECT s.*, k.nama_lengkap, k.nik, k.departemen, k.jabatan
             FROM lembur_spkl s
             JOIN karyawan k ON k.id = s.karyawan_id
             WHERE ${conds.join(' AND ')}
             ORDER BY s.tanggal ASC, s.id ASC`,
            params
        );
        return res.json({ success: true, data: result.rows });
    } catch (err) {
        console.error('Error GET /api/lembur/spkl:', err.message);
        return res.status(500).json({ success: false, message: 'Gagal memuat data SPKL.' });
    }
});

// === ENDPOINT EDIT AKUN PENGGUNA ===
async function handleUpdateUser(req, res) {
    const userId = parseInt(req.params.id, 10);
    if (!userId) {
        return res.json({ success: false, message: 'ID akun tidak valid.' });
    }

    const b = req.body || {};
    const username = String(b.username || '').trim();
    const namaLengkap = String(b.nama_lengkap || b.nama || '').trim();
    const role = String(b.role || b.hak_akses || 'Admin').trim();
    const departemen = String(b.departemen || b.keterangan || '-').trim() || '-';
    const newPassword = String(b.password || '').trim();

    if (!namaLengkap) {
        return res.json({ success: false, message: 'Nama Lengkap wajib diisi.' });
    }

    try {
        await ensureUsersSchema();

        const check = await pool.query(`SELECT id, username, role FROM users WHERE id = $1 LIMIT 1`, [userId]);
        if (check.rows.length === 0) {
            return res.json({ success: false, message: 'Akun pengguna tidak ditemukan.' });
        }

        const existingUser = check.rows[0];
        const isMainSuperadmin = String(existingUser.username || '').toLowerCase() === 'superadmin';

        // Proteksi agar akun utama superadmin tidak kehilangan role Superadmin atau berubah username-nya
        const finalUsername = isMainSuperadmin ? existingUser.username : (username || existingUser.username);
        const finalRole = isMainSuperadmin ? 'Superadmin' : role;

        if (newPassword) {
            await pool.query(
                `UPDATE users
                 SET username = $1,
                     nama_lengkap = $2,
                     role = $3,
                     departemen = $4,
                     password = $5
                 WHERE id = $6`,
                [finalUsername, namaLengkap, finalRole, departemen, newPassword, userId]
            );
        } else {
            await pool.query(
                `UPDATE users
                 SET username = $1,
                     nama_lengkap = $2,
                     role = $3,
                     departemen = $4
                 WHERE id = $5`,
                [finalUsername, namaLengkap, finalRole, departemen, userId]
            );
        }

        return res.json({
            success: true,
            message: `Data akun "${finalUsername}" berhasil diperbarui.`
        });
    } catch (err) {
        console.error('Error PUT /api/users/:id:', err.message);
        if (err.code === '23505') {
            return res.json({ success: false, message: 'Username sudah digunakan akun lain.' });
        }
        return res.status(500).json({ success: false, message: 'Gagal memperbarui akun pengguna.' });
    }
}

app.put('/api/users/:id', requireRoles('superadmin'), handleUpdateUser);
app.put('/api/user/edit/:id', requireRoles('superadmin'), handleUpdateUser);

app.get('/spkl-lembur', requireLogin, (req, res) => {
    res.sendFile(path.join(__dirname, 'templates', 'spkl_lembur.html'));
});

// Jalankan Server
app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server Node.js aktif di http://localhost:${PORT}`);
});