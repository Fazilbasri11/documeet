import { config, DEFAULT_YTH, DEFAULT_PESERTA } from './config.js';

export async function gasCall(action, payload = null) {
  if (!config.gasUrl) {
    throw new Error('GAS_URL belum diisi.');
  }

  let res;
  if (payload) {
    res = await fetch(config.gasUrl, {
      method: 'POST',
      redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action, ...payload }),
    });
  } else {
    const url = `${config.gasUrl}?action=${encodeURIComponent(action)}`;
    res = await fetch(url, { redirect: 'follow' });
  }

  if (!res.ok) {
    throw new Error(`GAS HTTP ${res.status}`);
  }

  const data = await res.json();
  if (data.error) {
    throw new Error(data.error);
  }
  return data;
}

function sanitasiTanggal(val) {
  const s = String(val || '');
  if (!s) return s;
  if (s.includes('T')) {
    const d = new Date(s);
    if (!Number.isNaN(d.getTime())) {
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }
  }
  return s;
}

function sanitasiJam(val) {
  let v = String(val || '');
  if (!v) return v;
  if (v.includes('T')) {
    const d = new Date(v);
    if (!Number.isNaN(d.getTime())) {
      return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    }
  }
  if (v.length > 5 && v.includes(':')) v = v.substring(0, 5);
  if (v.includes(' ')) v = v.split(' ')[0];
  if (/^\d:\d{2}$/.test(v)) v = '0' + v;
  return v;
}

export function getMenitDariJam(jamStr) {
  if (!jamStr || !jamStr.includes(':')) return 0;
  const [h, m] = jamStr.split(':').map((n) => parseInt(n, 10));
  return (h || 0) * 60 + (m || 0);
}

export async function fetchNextNomor() {
  const data = await gasCall('getLastNomor');
  return {
    lastNomor: Number(data.lastNomor || 0),
    nextNomor: Number(data.nextNomor ?? Number(data.lastNomor || 0) + 1),
  };
}

export async function fetchYthList() {
  try {
    const data = await gasCall('getYth');
    if (Array.isArray(data.yth) && data.yth.length > 0) {
      return data.yth.map((y, idx) => ({
        no: String(idx + 1),
        namaYth: y.namaYth || String(y),
      }));
    }
  } catch {
    // fallback ke DEFAULT_YTH
  }
  return DEFAULT_YTH.map((y, idx) => ({ no: String(idx + 1), namaYth: y }));
}

export async function fetchPesertaList() {
  try {
    const data = await gasCall('getPeserta');
    if (Array.isArray(data.peserta) && data.peserta.length > 0) {
      return data.peserta;
    }
  } catch {
    // fallback ke DEFAULT_PESERTA
  }
  return DEFAULT_PESERTA;
}

export async function fetchArsipList() {
  const data = await gasCall('getArsip');
  return (data.arsip || []).map((r) => ({
    ...r,
    tanggal: sanitasiTanggal(r.tanggal),
    jam: sanitasiJam(r.jam),
    isManual: r.isManual === true,
  }));
}

export async function findScheduleConflict(tanggal, jam, tempat) {
  const list = await fetchArsipList();
  const menitBaru = getMenitDariJam(jam);
  return list.find((r) => {
    if (r.tanggal !== tanggal) return false;
    if (tempat && r.tempat && r.tempat.toLowerCase() !== tempat.toLowerCase()) return false;
    return Math.abs(menitBaru - getMenitDariJam(r.jam)) < 60;
  }) || null;
}

export async function syncInvitationToCloud({
  arsipId,
  nextNomor,
  nomorSurat,
  tanggal,
  hari,
  jam,
  tempat,
  agenda,
  tglGeneret,
  folderName,
  pesertaNames,
  pdfBuffer,
  pdfFileName,
}) {
  // 1. Catat nomor surat di Spreadsheet Apps Script terlebih dahulu
  await gasCall('simpanNomor', {
    nomorUrut: nextNomor,
    nomorSurat,
    tanggal,
    agenda,
    tujuan: '',
    tglGeneret,
    pesertaCount: pesertaNames.length,
    folderName,
  });

  // 2. Upload PDF undangan ke Drive & simpan arsip
  let fileUrl = '';
  let uploadedFiles = [];
  const uploadRes = await gasCall('uploadFile', {
    fileName: pdfFileName,
    fileBase64: pdfBuffer.toString('base64'),
    mimeType: 'application/pdf',
    folderName,
  });
  if (!uploadRes.success) {
    throw new Error(uploadRes.error || 'Gagal upload PDF ke Drive');
  }
  fileUrl = uploadRes.fileUrl;
  uploadedFiles = [
    {
      name: pdfFileName,
      size: pdfBuffer.length,
      status: 'done',
      url: fileUrl,
    },
  ];

  await gasCall('simpanArsip', {
    id: arsipId,
    tanggal,
    hari,
    jam,
    tempat,
    agenda,
    nomorSurat,
    tglGeneret,
    peserta: pesertaNames,
    uploadedFiles,
    _synced: true,
  });

  if (nextNomor > 0) {
    gasCall('updateLinkFolder', { nomorUrut: nextNomor, folderName }).catch(() => {});
  }

  return { fileUrl };
}
