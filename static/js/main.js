let pieChartInstance = null;
let barChartInstance = null;
let formModalInstance = null;
let detailModalInstance = null;
let assetModalInstance = null;
let expiringModalInstance = null;
let selfieModalInstance = null;
let tempFotoProfilBase64 = null;

let allKaryawanData = [];
let currentPage = 1;
let pageSize = 10;
let currentTab = 'master'; // 'master', 'resign', 'jabatan', 'absensi'
let mediaStream = null;

function toggleSidebar() {
    const sidebar = document.getElementById('sidebar');
    const overlay = document.getElementById('overlay');
    if (sidebar) sidebar.classList.toggle('active');
    if (overlay) overlay.classList.toggle('active');
}
// Fungsi membaca file foto dan mengubahnya ke Base64
function previewAndConvertFoto(input) {
    if (input.files && input.files[0]) {
        const reader = new FileReader();
        reader.onload = function(e) {
            tempFotoProfilBase64 = e.target.result;
            const preview = document.getElementById('previewFotoProfil');
            if (preview) preview.src = tempFotoProfilBase64;
        };
        reader.readAsDataURL(input.files[0]);
    }
}

// 1. FUNGSI PERPINDAHAN TAB SUB-MENU
function switchTab(tabName) {
    currentTab = tabName;
    const mainTableTitle = document.querySelector('.card.stat-card h5.fw-bold') || document.querySelector('.card h5');
    const tableEl = document.querySelector('#employeeTable') ? document.querySelector('#employeeTable').closest('table') : null;
    const tableHead = tableEl ? tableEl.querySelector('thead') : null;
    const filterRow = document.querySelector('.row.g-2.mb-3');
    const pageSizeRow = document.querySelector('.d-flex.justify-content-between.align-items-center.mb-3');
    const paginationRow = document.querySelector('.d-flex.justify-content-between.align-items-center.mt-3');
    const actionContainer = document.querySelector('.d-flex.gap-2');

    if (tabName === 'master') {
        if (mainTableTitle) mainTableTitle.innerText = 'Daftar Karyawan Aktif';
        if (filterRow) filterRow.classList.remove('d-none');
        if (pageSizeRow) pageSizeRow.classList.remove('d-none');
        if (paginationRow) paginationRow.classList.remove('d-none');
        
        if (actionContainer) {
            actionContainer.innerHTML = `
                <button class="btn btn-outline-success fw-semibold" onclick="exportExcel()"><i class="fa-solid fa-file-excel me-1"></i> Excel</button>
                <button class="btn btn-outline-danger fw-semibold" onclick="exportPDF()"><i class="fa-solid fa-file-pdf me-1"></i> PDF</button>
                <button class="btn btn-success fw-semibold" onclick="openFormModal()"><i class="fa-solid fa-plus me-1"></i> Tambah Karyawan</button>
            `;
        }

        if (tableHead) {
            tableHead.innerHTML = `
                <tr>
                    <th>No</th>
                    <th>NIK</th>
                    <th>Nama Lengkap</th>
                    <th>Gender</th>
                    <th>Jabatan</th>
                    <th>Status</th>
                    <th>Tgl Diterima</th>
                    <th class="text-center">Aksi</th>
                </tr>
            `;
        }
        loadKaryawan();

    } else if (tabName === 'resign') {
        if (mainTableTitle) mainTableTitle.innerText = 'Arsip Karyawan Resign / Non-Aktif';
        if (filterRow) filterRow.classList.remove('d-none');
        if (pageSizeRow) pageSizeRow.classList.remove('d-none');
        if (paginationRow) paginationRow.classList.remove('d-none');

        if (actionContainer) {
            actionContainer.innerHTML = `
                <button class="btn btn-outline-success fw-semibold" onclick="exportExcel()"><i class="fa-solid fa-file-excel me-1"></i> Excel</button>
                <button class="btn btn-outline-danger fw-semibold" onclick="exportPDF()"><i class="fa-solid fa-file-pdf me-1"></i> PDF</button>
            `;
        }

        if (tableHead) {
            tableHead.innerHTML = `
                <tr>
                    <th>No</th>
                    <th>NIK</th>
                    <th>Nama Lengkap</th>
                    <th>Gender</th>
                    <th>Jabatan</th>
                    <th>Status</th>
                    <th>Tgl Diterima</th>
                    <th class="text-center">Aksi</th>
                </tr>
            `;
        }
        loadKaryawanResign();

    } else if (tabName === 'jabatan') {
        if (mainTableTitle) mainTableTitle.innerText = 'Daftar Jabatan & Departemen';
        if (filterRow) filterRow.classList.add('d-none');
        if (pageSizeRow) pageSizeRow.classList.add('d-none');
        if (paginationRow) paginationRow.classList.add('d-none');
        if (actionContainer) actionContainer.innerHTML = '';

        if (tableHead) {
            tableHead.innerHTML = `
                <tr>
                    <th width="10%">No</th>
                    <th width="65%">Nama Jabatan / Posisi</th>
                    <th width="25%" class="text-center">Total Personel</th>
                </tr>
            `;
        }
        loadMasterJabatan();

    } else if (tabName === 'absensi') {
        if (mainTableTitle) mainTableTitle.innerText = 'Data Absensi & Kehadiran Karyawan';
        if (filterRow) filterRow.classList.add('d-none');
        if (pageSizeRow) pageSizeRow.classList.add('d-none');
        if (paginationRow) paginationRow.classList.add('d-none');

        if (actionContainer) {
            actionContainer.innerHTML = `
                <button class="btn btn-primary fw-semibold" onclick="openSelfieAbsenModal()">
                    <i class="fa-solid fa-camera me-1"></i> Input Absensi Selfie
                </button>
            `;
        }

        if (tableHead) {
            tableHead.innerHTML = `
                <tr>
                    <th>No</th>
                    <th>NIK & Nama</th>
                    <th>Jabatan</th>
                    <th>Shift Kerja</th>
                    <th>Tgl Absen</th>
                    <th>Jam Masuk / Keluar</th>
                    <th>Status</th>
                    <th>Terlambat</th>
                </tr>
            `;
        }
        loadAbsensi();
    }
}

// 2. LOAD STATISTIK & ALERT EXPIRING
async function loadStats() {
    try {
        const res = await fetch('/api/stats');
        const data = await res.json();
        if (!data.success) return;

        const cardTotal = document.getElementById('cardTotal');
        const cardPkwtt = document.getElementById('cardPkwtt');
        const cardPkwt = document.getElementById('cardPkwt');
        const cardMagang = document.getElementById('cardMagang');

        if (cardTotal) cardTotal.innerText = data.summary.TOTAL;
        if (cardPkwtt) cardPkwtt.innerText = data.summary.PKWTT;
        if (cardPkwt) cardPkwt.innerText = data.summary.PKWT;
        if (cardMagang) cardMagang.innerText = data.summary.MAGANG;

        const alertRow = document.getElementById('alertContractRow');
        const alertText = document.getElementById('alertContractText');
        const sidebarBadge = document.getElementById('sidebarExpiringBadge');

        if (data.expiring_count > 0) {
            if (alertRow) {
                alertRow.classList.remove('d-none');
                if (alertText) alertText.innerText = `Terdapat ${data.expiring_count} karyawan PKWT/Magang yang masa kerjanya akan habis dalam 30 hari ke depan.`;
            }
            if (sidebarBadge) {
                sidebarBadge.innerText = data.expiring_count;
                sidebarBadge.classList.remove('d-none');
            }
        } else {
            if (alertRow) alertRow.classList.add('d-none');
            if (sidebarBadge) sidebarBadge.classList.add('d-none');
        }

        const pieEl = document.getElementById('statusPieChart');
        if (pieEl) {
            const ctxPie = pieEl.getContext('2d');
            if (pieChartInstance) pieChartInstance.destroy();
            pieChartInstance = new Chart(ctxPie, {
                type: 'doughnut',
                data: {
                    labels: ['PKWTT (Tetap)', 'PKWT', 'Magang'],
                    datasets: [{
                        data: [data.summary.PKWTT, data.summary.PKWT, data.summary.MAGANG],
                        backgroundColor: ['#198754', '#0dcaf0', '#ffc107']
                    }]
                },
                options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom' } } }
            });
        }

        const barEl = document.getElementById('jabatanBarChart');
        if (barEl) {
            const ctxBar = barEl.getContext('2d');
            if (barChartInstance) barChartInstance.destroy();
            barChartInstance = new Chart(ctxBar, {
                type: 'bar',
                data: {
                    labels: data.chart_jabatan.labels,
                    datasets: [{ data: data.chart_jabatan.data, backgroundColor: '#4318ff', borderRadius: 6 }]
                },
                options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true } } }
            });
        }

    } catch (err) { console.error("Gagal load statistik:", err); }
}

// 3. LOAD KARYAWAN AKTIF
async function loadKaryawan() {
    const searchInput = document.getElementById('searchInput');
    const statusSelect = document.getElementById('statusSelect');
    const search = searchInput ? searchInput.value : '';
    const status = statusSelect ? statusSelect.value : '';

    try {
        const res = await fetch(`/api/karyawan?search=${encodeURIComponent(search)}&status=${encodeURIComponent(status)}`);
        const result = await res.json();

        allKaryawanData = result.success ? result.data : [];
        currentPage = 1;
        renderPaginatedTable();
    } catch (err) {
        const tbody = document.getElementById('employeeTable');
        if (tbody) tbody.innerHTML = '<tr><td colspan="8" class="text-center text-danger py-4">Gagal terhubung ke server.</td></tr>';
    }
}

// 4. LOAD KARYAWAN RESIGN
async function loadKaryawanResign() {
    const tbody = document.getElementById('employeeTable');
    if (tbody) tbody.innerHTML = '<tr><td colspan="8" class="text-center py-4">Memuat data resign...</td></tr>';

    try {
        const res = await fetch('/api/karyawan/resign');
        const result = await res.json();
        
        allKaryawanData = result.success ? result.data : [];
        currentPage = 1;
        
        if (allKaryawanData.length === 0) {
            if (tbody) tbody.innerHTML = '<tr><td colspan="8" class="text-center py-4">Belum ada data karyawan resign.</td></tr>';
            const info = document.getElementById('paginationInfo');
            const nav = document.getElementById('paginationNav');
            if (info) info.innerText = 'Menampilkan 0 dari 0 data';
            if (nav) nav.innerHTML = '';
            return;
        }

        renderPaginatedTable();
    } catch (err) {
        if (tbody) tbody.innerHTML = '<tr><td colspan="8" class="text-center text-danger py-4">Gagal memuat data resign.</td></tr>';
    }
}

// 5. LOAD MASTER JABATAN
async function loadMasterJabatan() {
    const tbody = document.getElementById('employeeTable');
    if (tbody) tbody.innerHTML = '<tr><td colspan="3" class="text-center py-4">Memuat data jabatan...</td></tr>';

    try {
        const res = await fetch('/api/jabatan');
        const result = await res.json();
        
        if (!result.success || result.data.length === 0) {
            if (tbody) tbody.innerHTML = '<tr><td colspan="3" class="text-center py-4">Belum ada data jabatan.</td></tr>';
            return;
        }

        let html = '';
        result.data.forEach((item, index) => {
            html += `
                <tr>
                    <td class="fw-semibold">${index + 1}</td>
                    <td>
                        <div class="d-flex align-items-center">
                            <div class="icon-box bg-light text-primary me-3" style="width:36px; height:36px; font-size:1rem; display:flex; align-items:center; justify-content:center; border-radius:8px;">
                                <i class="fa-solid fa-briefcase"></i>
                            </div>
                            <span class="fw-bold text-dark fs-6">${item.jabatan}</span>
                        </div>
                    </td>
                    <td class="text-center">
                        <span class="badge bg-primary fs-6 px-3 py-2 rounded-pill">${item.jumlah} Karyawan</span>
                    </td>
                </tr>
            `;
        });
        if (tbody) tbody.innerHTML = html;
    } catch (err) {
        if (tbody) tbody.innerHTML = '<tr><td colspan="3" class="text-center text-danger py-4">Gagal memuat data jabatan.</td></tr>';
    }
}

// 6. RENDER PAGINATED TABLE
function renderPaginatedTable() {
    if (currentTab === 'jabatan' || currentTab === 'absensi') return;

    const tbody = document.getElementById('employeeTable');
    const totalItems = allKaryawanData.length;
    const paginationInfo = document.getElementById('paginationInfo');

    if (totalItems === 0) {
        if (tbody) tbody.innerHTML = '<tr><td colspan="8" class="text-center py-4">Data tidak ditemukan.</td></tr>';
        if (paginationInfo) paginationInfo.innerText = 'Menampilkan 0 dari 0 data';
        const nav = document.getElementById('paginationNav');
        if (nav) nav.innerHTML = '';
        return;
    }

    const totalPages = Math.ceil(totalItems / pageSize);
    if (currentPage > totalPages) currentPage = totalPages;

    const startIndex = (currentPage - 1) * pageSize;
    const endIndex = Math.min(startIndex + pageSize, totalItems);
    const pageData = allKaryawanData.slice(startIndex, endIndex);

    let html = '';
    pageData.forEach((item, index) => {
        let badgeClass = item.status_kepegawaian === 'PKWTT' ? 'bg-success' : (item.status_kepegawaian === 'MAGANG' ? 'bg-warning text-dark' : 'bg-info');
        if (currentTab === 'resign') badgeClass = 'bg-secondary';

        html += `
            <tr>
                <td>${startIndex + index + 1}</td>
                <td><code>${item.nik}</code></td>
                <td class="fw-bold">${item.nama_lengkap}</td>
                <td>${item.jenis_kelamin}</td>
                <td>${item.jabatan || '-'}</td>
                <td><span class="badge ${badgeClass}">${currentTab === 'resign' ? 'NON-AKTIF' : item.status_kepegawaian}</span></td>
                <td>${item.tgl_diterima || '-'}</td>
                <td class="text-center">
                    <button class="btn btn-sm btn-outline-info me-1" onclick="viewDetail(${item.id})" title="Lihat Detail"><i class="fa-solid fa-eye"></i></button>
                    <button class="btn btn-sm btn-outline-primary me-1" onclick="viewKaryawanAssets('${item.nik}', '${item.nama_lengkap}')" title="Cek Aset Terpinjam"><i class="fa-solid fa-laptop"></i></button>

                    ${currentTab === 'master' ? `
                        <button class="btn btn-sm btn-outline-warning me-1" onclick="openFormModal(${item.id})" title="Edit Data"><i class="fa-solid fa-pen-to-square"></i></button>
                        <button class="btn btn-sm btn-outline-secondary me-1" onclick="markAsResign(${item.id})" title="Pindahkan ke Resign"><i class="fa-solid fa-user-slash"></i></button>
                        <button class="btn btn-sm btn-outline-danger" onclick="deleteKaryawan(${item.id})" title="Hapus Permanen"><i class="fa-solid fa-trash"></i></button>
                    ` : `
                        <button class="btn btn-sm btn-outline-danger" onclick="deleteKaryawan(${item.id})" title="Hapus Permanen"><i class="fa-solid fa-trash"></i></button>
                    `}
                </td>
            </tr>
        `;
    });
    if (tbody) tbody.innerHTML = html;
    if (paginationInfo) paginationInfo.innerText = `Menampilkan ${startIndex + 1} s/d ${endIndex} dari ${totalItems} data`;
    renderPaginationButtons(totalPages);
}

function renderPaginationButtons(totalPages) {
    const nav = document.getElementById('paginationNav');
    if (!nav) return;

    let html = `<li class="page-item ${currentPage === 1 ? 'disabled' : ''}">
                    <a class="page-link" href="#" onclick="goToPage(${currentPage - 1}); return false;">Prev</a>
                 </li>`;

    let startPage = Math.max(1, currentPage - 2);
    let endPage = Math.min(totalPages, startPage + 4);
    if (endPage - startPage < 4) startPage = Math.max(1, endPage - 4);

    for (let i = startPage; i <= endPage; i++) {
        html += `<li class="page-item ${i === currentPage ? 'active' : ''}">
                    <a class="page-link" href="#" onclick="goToPage(${i}); return false;">${i}</a>
                 </li>`;
    }

    html += `<li class="page-item ${currentPage === totalPages ? 'disabled' : ''}">
                <a class="page-link" href="#" onclick="goToPage(${currentPage + 1}); return false;">Next</a>
             </li>`;
    nav.innerHTML = html;
}

function goToPage(page) {
    currentPage = page;
    renderPaginatedTable();
}

function changePageSize() {
    const pageSizeSelect = document.getElementById('pageSizeSelect');
    if (pageSizeSelect) pageSize = parseInt(pageSizeSelect.value);
    currentPage = 1;
    renderPaginatedTable();
}

function applyFilter() {
    if (currentTab === 'master') loadKaryawan();
    else if (currentTab === 'resign') loadKaryawanResign();
}

// 7. MODUL ABSENSI & KEHADIRAN
async function loadAbsensi() {
    const tbody = document.getElementById('employeeTable');
    if (tbody) tbody.innerHTML = '<tr><td colspan="8" class="text-center py-4"><i class="fa-solid fa-spinner fa-spin me-2"></i>Memuat data absensi...</td></tr>';

    try {
        const res = await fetch('/api/absensi');
        const result = await res.json();
        
        if (!result.success || result.data.length === 0) {
            if (tbody) tbody.innerHTML = '<tr><td colspan="8" class="text-center py-4 text-muted">Belum ada rekapan absensi hari ini. Silakan klik tombol Input Absensi Selfie.</td></tr>';
            return;
        }

        let html = '';
        result.data.forEach((item, index) => {
            let statusBadge = 'bg-success';
            if (item.status_kehadiran === 'TERLAMBAT') statusBadge = 'bg-danger';
            else if (item.status_kehadiran === 'IZIN' || item.status_kehadiran === 'SAKIT') statusBadge = 'bg-warning text-dark';
            else if (item.status_kehadiran === 'ALPHA') statusBadge = 'bg-dark';

            html += `
                <tr>
                    <td>${index + 1}</td>
                    <td>
                        <div class="fw-bold">${item.nama_lengkap}</div>
                        <small class="text-muted">${item.nik}</small>
                    </td>
                    <td>${item.jabatan}</td>
                    <td><span class="badge bg-light text-dark border">${item.nama_shift}</span></td>
                    <td>${item.tanggal}</td>
                    <td><code>${item.jam_masuk || '-'} / ${item.jam_keluar || '-'}</code></td>
                    <td><span class="badge ${statusBadge}">${item.status_kehadiran}</span></td>
                    <td>${item.menit_terlambat > 0 ? `<span class="text-danger fw-bold">${item.menit_terlambat} Menit</span>` : '-'}</td>
                </tr>
            `;
        });
        if (tbody) tbody.innerHTML = html;
    } catch (err) {
        if (tbody) tbody.innerHTML = '<tr><td colspan="8" class="text-center text-danger py-4">Gagal memuat absensi.</td></tr>';
    }
}

// 8. LOGIKA KAMERA WEBCAM & ABSENSI SELFIE
async function startCamera() {
    const video = document.getElementById('webcamVideo');
    try {
        mediaStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: false });
        if (video) video.srcObject = mediaStream;
    } catch (err) {
        alert('Gagal mengakses kamera. Mohon izinkan akses kamera/webcam pada browser Anda!');
    }
}

function stopCamera() {
    if (mediaStream) {
        mediaStream.getTracks().forEach(track => track.stop());
        mediaStream = null;
    }
}

async function openSelfieAbsenModal() {
    const selfieModalEl = document.getElementById('selfieModal');
    if (selfieModalEl) {
        selfieModalInstance = new bootstrap.Modal(selfieModalEl);
    }

    try {
        const resShift = await fetch('/api/shift');
        const dataShift = await resShift.json();
        let shiftOptions = '';
        if (dataShift.success) {
            dataShift.data.forEach(s => {
                shiftOptions += `<option value="${s.id}">${s.nama_shift} (${s.jam_masuk} - ${s.jam_keluar})</option>`;
            });
        }
        const shiftSelect = document.getElementById('selfieShiftId');
        if (shiftSelect) shiftSelect.innerHTML = shiftOptions;

        if (selfieModalInstance) selfieModalInstance.show();
        startCamera();
    } catch (err) {
        alert('Gagal mengambil data shift.');
    }
}

async function processSelfieAbsen(type) {
    const video = document.getElementById('webcamVideo');
    const canvas = document.getElementById('webcamCanvas');
    const shiftId = document.getElementById('selfieShiftId')?.value;
    
    const loggedUser = JSON.parse(localStorage.getItem('hris_user')) || { id: 1 };

    if (!video || !canvas) return;

    canvas.width = video.videoWidth || 320;
    canvas.height = video.videoHeight || 240;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    const imageBase64 = canvas.toDataURL('image/jpeg', 0.8);
    const endpoint = type === 'checkin' ? '/api/absensi/selfie/checkin' : '/api/absensi/selfie/checkout';

    try {
        const res = await fetch(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                karyawan_id: loggedUser.id,
                shift_id: shiftId,
                image: imageBase64
            })
        });

        const result = await res.json();
        alert(result.message);

        if (result.success) {
            stopCamera();
            if (selfieModalInstance) selfieModalInstance.hide();
            loadAbsensi();
        }
    } catch (err) {
        alert('Gagal memproses absensi.');
    }
}

// 9. CEK ASET TERPINJAM (IT ASSET INTEGRATION)
async function viewKaryawanAssets(nik, namaLengkap) {
    const content = document.getElementById('assetModalContent');
    if (content) content.innerHTML = '<div class="text-center py-4"><i class="fa-solid fa-spinner fa-spin fs-3 text-primary mb-2"></i><br>Menghubungkan ke IT Asset System...</div>';
    if (assetModalInstance) assetModalInstance.show();

    try {
        const res = await fetch('/api/karyawan/assets/check', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ nik: nik, nama_lengkap: namaLengkap })
        });

        const result = await res.json();

        if (!result.success || !result.data || result.data.length === 0) {
            if (content) {
                content.innerHTML = `
                    <div class="alert alert-info text-center mb-0 p-4">
                        <i class="fa-solid fa-circle-check fs-2 text-info mb-2"></i><br>
                        <strong class="fs-6">${namaLengkap}</strong><br>
                        <small class="text-muted">NIK: ${nik || '-'}</small>
                        <hr>
                        <span>Karyawan ini tidak memiliki tanggungan aset IT/GA yang sedang terpinjam.</span>
                    </div>
                `;
            }
            return;
        }

        let html = `
            <div class="mb-3 p-3 bg-light rounded border d-flex justify-content-between align-items-center">
                <div>
                    <h6 class="fw-bold mb-0 text-dark">${result.nama_karyawan}</h6>
                    <small class="text-muted">NIP/ID: ${result.emp_code} | Dept: ${result.departemen}</small>
                </div>
                <span class="badge bg-primary fs-6 px-3 py-2">${result.total_aset} Aset Dipegang</span>
            </div>
            <div class="table-responsive">
                <table class="table table-sm table-bordered align-middle mb-0">
                    <thead class="table-light">
                        <tr>
                            <th width="5%">No</th>
                            <th width="10%">Tipe</th>
                            <th width="20%">Tag Aset</th>
                            <th width="30%">Nama Perangkat</th>
                            <th width="20%">Serial Number / Lokasi</th>
                            <th width="15%">Status</th>
                        </tr>
                    </thead>
                    <tbody>
        `;

        result.data.forEach((item, idx) => {
            html += `
                <tr>
                    <td>${idx + 1}</td>
                    <td><span class="badge ${item.tipe_asset === 'IT' ? 'bg-info' : 'bg-success'}">${item.tipe_asset}</span></td>
                    <td><code>${item.asset_tag}</code></td>
                    <td class="fw-bold text-dark">${item.nama_asset}</td>
                    <td><small>${item.serial_number}</small></td>
                    <td><span class="badge bg-warning text-dark">${item.status}</span></td>
                </tr>
            `;
        });

        html += '</tbody></table></div>';
        if (content) content.innerHTML = html;

    } catch (err) {
        if (content) content.innerHTML = '<div class="alert alert-danger text-center mb-0">Gagal terhubung ke API IT Asset. Pastikan aplikasi IT Asset aktif di Port 5000.</div>';
    }
}

async function markAsResign(id) {
    if (!confirm('Apakah Anda yakin ingin memindahkan karyawan ini ke daftar Resign?')) return;

    const res = await fetch(`/api/karyawan/resign/${id}`, { method: 'POST' });
    const result = await res.json();
    if (result.success) {
        alert(result.message);
        loadStats();
        loadKaryawan();
    }
}

// 10. BUKA MODAL MANAJEMEN KONTRAK (EXPIRING H-30)
async function openExpiringModal() {
    const tbody = document.getElementById('expiringTableBody');
    if (tbody) tbody.innerHTML = '<tr><td colspan="7" class="text-center py-4"><i class="fa-solid fa-spinner fa-spin me-2"></i>Memuat daftar kontrak expiring...</td></tr>';
    if (expiringModalInstance) expiringModalInstance.show();

    try {
        const res = await fetch('/api/karyawan/expiring');
        const result = await res.json();
        
        if (result.success && result.data.length > 0) {
            let html = '';
            result.data.forEach(item => {
                html += `
                    <tr>
                        <td><code>${item.nik}</code></td>
                        <td class="fw-bold text-dark">${item.nama_lengkap}</td>
                        <td>${item.jabatan}</td>
                        <td><span class="badge bg-warning text-dark">${item.status}</span></td>
                        <td><strong class="text-danger">${item.tgl_berakhir}</strong></td>
                        <td><span class="badge bg-danger fs-6 px-2 py-1">Sisa ${item.sisa_hari} Hari</span></td>
                        <td class="text-center">
                            <button class="btn btn-sm btn-outline-primary me-1 fw-semibold" onclick="actionRenewContract(${item.id})">
                                <i class="fa-solid fa-calendar-plus me-1"></i> Perpanjang
                            </button>
                            <button class="btn btn-sm btn-success fw-semibold" onclick="actionPromoteContract(${item.id})">
                                <i class="fa-solid fa-user-check me-1"></i> Angkat PKWTT
                            </button>
                        </td>
                    </tr>
                `;
            });
            if (tbody) tbody.innerHTML = html;
        } else {
            if (tbody) tbody.innerHTML = '<tr><td colspan="7" class="text-center text-muted py-4">Tidak ada karyawan PKWT/MAGANG yang mendekati expired (H-30).</td></tr>';
        }
    } catch (err) {
        if (tbody) tbody.innerHTML = '<tr><td colspan="7" class="text-center text-danger py-4">Gagal memuat data expiring.</td></tr>';
    }
}

// 11. AKSI HRD: PERPANJANG / PROMOSI DENGAN PILIHAN STATUS
async function actionRenewContract(id) {
    try {
        const resDetail = await fetch(`/api/karyawan/${id}`);
        const resultDetail = await resDetail.json();
        if (!resultDetail.success) {
            alert("Gagal mengambil data karyawan.");
            return;
        }

        const currentStatus = resultDetail.data.status_kepegawaian;
        let selectedStatus = currentStatus;

        if (currentStatus === 'MAGANG') {
            const opsi = prompt(
                `Karyawan saat ini berstatus MAGANG.\n\n` +
                `Pilih tindakan:\n` +
                `1. Tetap MAGANG (Perpanjang Masa Magang)\n` +
                `2. Naik ke PKWT (Karyawan Kontrak)\n\n` +
                `Masukkan pilihan (1/2):`,
                "1"
            );

            if (!opsi) return;

            if (opsi.trim() === "1") {
                selectedStatus = 'MAGANG';
            } else if (opsi.trim() === "2") {
                selectedStatus = 'PKWT';
            } else {
                alert("Pilihan tidak valid.");
                return;
            }
        } else {
            selectedStatus = 'PKWT';
        }

        const tglBaru = prompt(`Masukkan Tanggal Berakhir Kontrak/Magang Baru (Format: YYYY-MM-DD):`);
        if (!tglBaru) return;

        const res = await fetch(`/api/karyawan/kontrak/renew/${id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                tgl_berakhir_kontrak: tglBaru.trim(),
                status_kepegawaian: selectedStatus
            })
        });

        const result = await res.json();
        if (result.success) {
            alert(result.message);
            if (expiringModalInstance) expiringModalInstance.hide();
            loadStats();
            if (currentTab === 'master') loadKaryawan();
        } else {
            alert('Gagal: ' + result.message);
        }

    } catch (err) {
        alert('Terjadi kesalahan: ' + err.message);
    }
}

// 12. AKSI HRD: ANGKAT KARYAWAN TETAP (PKWTT)
async function actionPromoteContract(id) {
    if (!confirm("Apakah Anda yakin ingin mengangkat karyawan ini menjadi Karyawan Tetap (PKWTT)?")) return;

    try {
        const res = await fetch(`/api/karyawan/kontrak/promote/${id}`, { method: 'PUT' });
        const result = await res.json();
        if (result.success) {
            alert(result.message);
            if (expiringModalInstance) expiringModalInstance.hide();
            loadStats();
            loadKaryawan();
        } else {
            alert('Gagal: ' + result.message);
        }
    } catch (err) { alert('Terjadi kesalahan sistem saat mengangkat karyawan.'); }
}

// 13. FORM TAMBAH / EDIT KARYAWAN
async function openFormModal(id = null) {
    const form = document.getElementById('karyawanForm');
    const empId = document.getElementById('empId');
    const modalTitle = document.getElementById('formModalTitle');

    if (form) form.reset();
    if (empId) empId.value = '';
    
    // Reset preview foto profil ke default
    tempFotoProfilBase64 = null;
    const previewImg = document.getElementById('previewFotoProfil');
    const inputFoto = document.getElementById('inputFotoProfil');
    if (previewImg) previewImg.src = 'https://via.placeholder.com/100';
    if (inputFoto) inputFoto.value = '';

    if (id) {
        if (modalTitle) modalTitle.innerText = 'Edit Data Karyawan';
        const res = await fetch(`/api/karyawan/${id}`);
        const result = await res.json();
        if (result.success) {
            const d = result.data;
            if (empId) empId.value = d.id;
            if (document.getElementById('formNik')) document.getElementById('formNik').value = d.nik;
            if (document.getElementById('formNama')) document.getElementById('formNama').value = d.nama_lengkap;
            if (document.getElementById('formGender')) document.getElementById('formGender').value = d.jenis_kelamin;
            if (document.getElementById('formTglLahir')) document.getElementById('formTglLahir').value = d.tgl_lahir;
            if (document.getElementById('formJabatan')) document.getElementById('formJabatan').value = d.jabatan;
            if (document.getElementById('formPendidikan')) document.getElementById('formPendidikan').value = d.pendidikan;
            if (document.getElementById('formStatus')) document.getElementById('formStatus').value = d.status_kepegawaian;
            if (document.getElementById('formTglDiterima')) document.getElementById('formTglDiterima').value = d.tgl_diterima;
            if (document.getElementById('formTglBerakhir')) document.getElementById('formTglBerakhir').value = d.tgl_berakhir_kontrak || '';
            if (document.getElementById('formAlamat')) document.getElementById('formAlamat').value = d.alamat;

            // Jika karyawan sudah punya foto profil, tampilkan di preview form edit
            if (d.foto_profil && previewImg) {
                previewImg.src = d.foto_profil;
                tempFotoProfilBase64 = d.foto_profil;
            }
        }
    } else {
        if (modalTitle) modalTitle.innerText = 'Tambah Karyawan Baru';
    }
    if (formModalInstance) formModalInstance.show();
}

async function saveKaryawan() {
    const id = document.getElementById('empId')?.value;
    const payload = {
        nik: document.getElementById('formNik')?.value,
        nama_lengkap: document.getElementById('formNama')?.value,
        jenis_kelamin: document.getElementById('formGender')?.value,
        tgl_lahir: document.getElementById('formTglLahir')?.value,
        jabatan: document.getElementById('formJabatan')?.value,
        pendidikan: document.getElementById('formPendidikan')?.value,
        status_kepegawaian: document.getElementById('formStatus')?.value,
        tgl_diterima: document.getElementById('formTglDiterima')?.value,
        tgl_berakhir_kontrak: document.getElementById('formTglBerakhir') ? document.getElementById('formTglBerakhir').value : null,
        alamat: document.getElementById('formAlamat')?.value,
        // Pastikan variabel base64 ini ikut dikirim ke backend
        foto_profil: (typeof tempFotoProfilBase64 !== 'undefined' && tempFotoProfilBase64) ? tempFotoProfilBase64 : null 
    };

    const method = id ? 'PUT' : 'POST';
    const url = id ? `/api/karyawan/${id}` : '/api/karyawan';

    try {
        const res = await fetch(url, {
            method: method,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });

        const result = await res.json();
        if (result.success) {
            alert(result.message || 'Data karyawan berhasil diperbarui!');
            
            // Tutup modal jika ada
            const modalEl = document.getElementById('formModal');
            if (modalEl && typeof bootstrap !== 'undefined') {
                const modalInstance = bootstrap.Modal.getInstance(modalEl);
                if (modalInstance) modalInstance.hide();
            }

            if (typeof loadStats === 'function') loadStats();
            if (typeof loadKaryawan === 'function') loadKaryawan();
            
            // Reset variabel sementara setelah sukses
            tempFotoProfilBase64 = null; 
        } else {
            alert('Gagal: ' + result.message);
        }
    } catch (err) {
        console.error(err);
        alert('Terjadi kesalahan sistem saat menyimpan data.');
    }
}

// 14. VIEW DETAIL KARYAWAN & ABSENSI TERAKHIRNYA (Disesuaikan dengan Modal Baru)
async function viewDetail(id) {
    try {
        const res = await fetch(`/api/karyawan/${id}`);
        const result = await res.json();
        if (!result.success) return;
        const d = result.data;

        // --- RENDER FOTO PROFIL ATAU INISIAL PADA MODAL DETAIL HRD ---
        const avatarContainer = document.getElementById('detAvatarContainer');
        if (avatarContainer) {
            if (d.foto_profil && d.foto_profil.trim() !== '') {
                // Jika ada foto profil Base64, tampilkan gambarnya
                avatarContainer.innerHTML = `<img src="${d.foto_profil}" alt="Foto Profil" class="rounded-circle shadow-sm" style="width: 60px; height: 60px; object-fit: cover;">`;
            } else {
                // Jika tidak ada, buat inisial huruf dari nama
                const nameParts = (d.nama_lengkap || 'OP').trim().split(' ');
                let initial = nameParts[0].substring(0, 2).toUpperCase();
                if (nameParts.length > 1) {
                    initial = (nameParts[0][0] + nameParts[1][0]).toUpperCase();
                }
                avatarContainer.innerHTML = `<div class="avatar-circle bg-primary text-white fs-3 fw-bold rounded-circle d-flex align-items-center justify-content-center shadow-sm" style="width: 60px; height: 60px;" id="detInitial">${initial}</div>`;
            }
        }

        // Masukkan data biodata lengkap ke elemen modal detail
        const elNama = document.getElementById('detNama');
        const elNik = document.getElementById('detNik');
        const elStatus = document.getElementById('detStatus');
        const elJabatan = document.getElementById('detJabatan');
        const elGender = document.getElementById('detGender');
        const elTglLahir = document.getElementById('detTglLahir');
        const elPendidikan = document.getElementById('detPendidikan');
        const elTglDiterima = document.getElementById('detTglDiterima');
        const elTglBerakhir = document.getElementById('detTglBerakhir');
        const elAlamat = document.getElementById('detAlamat');
        const elJatahCuti = document.getElementById('detailJatahCuti');

        if (elNama) elNama.innerText = d.nama_lengkap || '-';
        if (elNik) elNik.innerText = 'NIK: ' + (d.nik || '-');
        if (elStatus) elStatus.innerText = d.status_kepegawaian || 'Karyawan';
        if (elJabatan) elJabatan.innerText = d.jabatan || '-';
        if (elGender) elGender.innerText = d.jenis_kelamin || '-';
        if (elTglLahir) elTglLahir.innerText = d.tgl_lahir || '-';
        if (elPendidikan) elPendidikan.innerText = d.pendidikan || '-';
        if (elTglDiterima) elTglDiterima.innerText = d.tgl_diterima || '-';
        if (elTglBerakhir) elTglBerakhir.innerText = d.tgl_berakhir_kontrak || 'Tetap / Tidak Ada Kontrak';
        if (elAlamat) elAlamat.innerText = d.alamat || '-';
        
        if (elJatahCuti) {
            let nilaiCuti = (d.jatah_cuti !== undefined && d.jatah_cuti !== null) ? d.jatah_cuti : 12;
            elJatahCuti.innerText = nilaiCuti + " Hari";
        }

        if (detailModalInstance) detailModalInstance.show();

        // Panggil fungsi untuk mengambil rekap absensi karyawan ini ke tabel dalam modal
        loadDetailAbsensiKaryawan(id);
    } catch (e) {
        console.error("Gagal memuat detail karyawan:", e);
    }
}

async function loadDetailAbsensiKaryawan(karyawanId) {
    const tbody = document.getElementById('detAbsensiTableBody');
    if (!tbody) return;
    tbody.innerHTML = '<tr><td colspan="8" class="text-center py-3 text-muted">Memuat riwayat absensi...</td></tr>';
    
    try {
        const res = await fetch(`/api/karyawan/${karyawanId}/rekap-absensi`);
        const result = await res.json();
        
        if (!result.success || result.data.length === 0) {
            tbody.innerHTML = '<tr><td colspan="8" class="text-center py-3 text-muted">Belum ada catatan absensi.</td></tr>';
            return;
        }

        let html = '';
        result.data.forEach(item => {
            let badge = 'bg-success';
            if (item.status_kehadiran === 'TERLAMBAT') badge = 'bg-danger';
            else if (item.status_kehadiran === 'IZIN' || item.status_kehadiran === 'SAKIT') badge = 'bg-warning text-dark';

            // Thumbnail Foto Masuk (Kecil & Rapi, bisa diklik untuk lihat besar)
            let imgMasuk = '-';
            if (item.foto_masuk) {
                imgMasuk = `<img src="${item.foto_masuk}" alt="Masuk" class="rounded border shadow-sm" style="width: 38px; height: 38px; object-fit: cover; cursor: pointer;" onclick="showImageModal('${item.foto_masuk}', 'Foto Check-In')" title="Klik untuk memperbesar">`;
            }

            // Thumbnail Foto Keluar
            let imgKeluar = '-';
            if (item.foto_keluar) {
                imgKeluar = `<img src="${item.foto_keluar}" alt="Keluar" class="rounded border shadow-sm" style="width: 38px; height: 38px; object-fit: cover; cursor: pointer;" onclick="showImageModal('${item.foto_keluar}', 'Foto Check-Out')" title="Klik untuk memperbesar">`;
            }

            let gpsLink = '-';
            if (item.latitude && item.longitude) {
                gpsLink = `<a href="https://www.google.com/maps?q=${item.latitude},${item.longitude}" target="_blank" class="text-primary fw-semibold" title="Lihat Peta"><i class="fa-solid fa-map-location-dot"></i></a>`;
            }

            html += `
                <tr>
                    <td>${item.tanggal}</td>
                    <td><span class="badge bg-light text-dark border">${item.nama_shift || 'Reguler'}</span></td>
                    <td><code>${item.jam_masuk || '-'}</code></td>
                    <td>${imgMasuk}</td>
                    <td><code>${item.jam_keluar || '-'}</code></td>
                    <td>${imgKeluar}</td>
                    <td><span class="badge ${badge}" style="font-size: 0.7rem;">${item.status_kehadiran}</span></td>
                    <td>${gpsLink}</td>
                </tr>
            `;
        });
        tbody.innerHTML = html;
    } catch (e) {
        tbody.innerHTML = '<tr><td colspan="8" class="text-center py-3 text-danger">Gagal memuat absensi.</td></tr>';
    }
}

// Fungsi pendukung untuk memperbesar foto saat diklik
function showImageModal(imageSrc, titleText) {
    // Buat atau gunakan modal pop-up sederhana untuk preview foto
    let existingModal = document.getElementById('previewFotoModal');
    if (existingModal) existingModal.remove();

    const modalHtml = `
        <div class="modal fade" id="previewFotoModal" tabindex="-1" aria-hidden="true">
            <div class="modal-dialog modal-dialog-centered">
                <div class="modal-content border-0 shadow rounded-4 text-center">
                    <div class="modal-header bg-dark text-white py-2">
                        <h6 class="modal-title fw-bold"><i class="fa-solid fa-image me-2"></i>${titleText}</h6>
                        <button type="button" class="btn-close btn-close-white" data-bs-dismiss="modal"></button>
                    </div>
                    <div class="modal-body p-3 bg-black">
                        <img src="${imageSrc}" class="img-fluid rounded shadow" style="max-height: 400px; object-fit: contain;">
                    </div>
                </div>
            </div>
        </div>
    `;
    document.body.insertAdjacentHTML('beforeend', modalHtml);
    const previewModal = new bootstrap.Modal(document.getElementById('previewFotoModal'));
    previewModal.show();
}

// 15. HAPUS KARYAWAN PERMANEN
async function deleteKaryawan(id) {
    if (!confirm('Apakah Anda yakin ingin menghapus data karyawan ini secara PERMANEN?')) return;

    const res = await fetch(`/api/karyawan/${id}`, { method: 'DELETE' });
    const result = await res.json();
    if (result.success) {
        alert(result.message);
        loadStats();
        if (currentTab === 'master') loadKaryawan();
        else if (currentTab === 'resign') loadKaryawanResign();
    } else {
        alert('Gagal menghapus: ' + result.message);
    }
}


// 16. EXPORT EXCEL & PDF
function exportExcel() {
    const search = document.getElementById('searchInput')?.value || '';
    const status = document.getElementById('statusSelect')?.value || '';
    window.location.href = `/api/karyawan/export/excel?search=${encodeURIComponent(search)}&status=${encodeURIComponent(status)}`;
}

function viewEmployee(id) {
    fetch(`/api/karyawan/${id}`)
        .then(response => response.json())
        .then(result => {
            if (result.success) {
                const data = result.data;
                
                // Gunakan ID yang sesuai dengan modal_detail.html
                const elNik = document.getElementById('detNik');
                const elNama = document.getElementById('detNama');
                if (elNik) elNik.innerText = data.nik || '-';
                if (elNama) elNama.innerText = data.nama_lengkap || '-';

                // Isi sisa jatah cuti
                const elJatahCuti = document.getElementById('detailJatahCuti');
                if (elJatahCuti) {
                    let nilaiCuti = (data.jatah_cuti !== undefined && data.jatah_cuti !== null) ? data.jatah_cuti : 12;
                    elJatahCuti.innerText = nilaiCuti + " Hari";
                }

                // Tampilkan modalnya (Pastikan variabel instance modal Anda sesuai, atau gunakan bootstrap.Modal standar)
                let myModalEl = document.getElementById('detailModal');
                let myModal = bootstrap.Modal.getInstance(myModalEl) || new bootstrap.Modal(myModalEl);
                myModal.show();
            }
        })
        .catch(err => console.error("Error fetching employee detail:", err));
}

function exportPDF() {
    const search = document.getElementById('searchInput')?.value || '';
    const status = document.getElementById('statusSelect')?.value || '';
    window.open(`/api/karyawan/export/pdf?search=${encodeURIComponent(search)}&status=${encodeURIComponent(status)}`, '_blank');
}



// 17. INISIALISASI MODAL & EVENT LISTENERS
document.addEventListener('DOMContentLoaded', () => {
    const formModalEl = document.getElementById('formModal');
    const detailModalEl = document.getElementById('detailModal');
    const assetModalEl = document.getElementById('assetModal');
    const expiringModalEl = document.getElementById('expiringModal');
    const selfieModalEl = document.getElementById('selfieModal');

    if (formModalEl) formModalInstance = new bootstrap.Modal(formModalEl);
    if (detailModalEl) detailModalInstance = new bootstrap.Modal(detailModalEl);
    if (assetModalEl) assetModalInstance = new bootstrap.Modal(assetModalEl);
    if (expiringModalEl) expiringModalInstance = new bootstrap.Modal(expiringModalEl);
    if (selfieModalEl) selfieModalInstance = new bootstrap.Modal(selfieModalEl);

    loadStats();
    loadKaryawan();
});