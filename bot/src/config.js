import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const BOT_ROOT = path.resolve(__dirname, '..');
export const REPO_ROOT = path.resolve(BOT_ROOT, '..');

export const BULAN_ID = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
];

export const HARI_ID = [
  'Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'
];

export const DEFAULT_YTH = [
  'Seluruh Anggota',
  'Sekretaris',
  'Pejabat Struktural dan Pejabat Fungsional',
  'Bendahara Pengeluaran',
];

export const DEFAULT_PESERTA = [
  { nama: 'ISKANDAR, S.Sos.', jabatan: 'Ketua' },
  { nama: 'DARKASYI ABDUL HAMID, S.Pd.', jabatan: 'Anggota' },
  { nama: 'ABDULLAH, S.Sos.', jabatan: 'Anggota' },
  { nama: 'MASRUR, MA.', jabatan: 'Anggota' },
  { nama: 'HASMUNIR, SH.', jabatan: 'Anggota' },
  { nama: 'ISWANDI, S.Sos.', jabatan: 'Sekretaris' },
  { nama: 'DAHLAN, A.Md.', jabatan: 'Kasubbag Keuangan, Umum, dan Logistik' },
  { nama: 'MASYKUR, S.Pd.I.', jabatan: 'Kasubbag Perencanaan, Data dan Informasi' },
  { nama: 'MAHMUNIR, S.Kom.', jabatan: 'Kasubbag Teknis Penyelenggaraan Pemilu, dan Hukum' },
  { nama: 'MAIMUN MAHMILUL, S.IP.', jabatan: 'Kasubbag Parmas dan SDM' },
  { nama: 'ISNAINI, SE.', jabatan: 'Analis Pengelola Keuangan APBN Ahli Muda' },
  { nama: 'NURHAYATI, A.Md.', jabatan: 'Bendahara Pengeluaran' },
  { nama: 'FAZIL BASRI, S.Kom.', jabatan: 'Notulensi' },
];

export const AGENDA_PRESETS = [
  {
    key: 'pleno',
    label: 'Pleno Rutin',
    text: 'Rapat Pleno Rutin, Evaluasi Pelaksanaan Kegiatan Mingguan dan hal-hal lain yang dianggap perlu.',
  },
  {
    key: 'bulanan',
    label: 'Evaluasi Bulanan',
    text: 'Evaluasi Pelaksanaan Kegiatan Bulanan dan Hal-hal lain yang dianggap perlu.',
  },
  {
    key: 'koordinasi',
    label: 'Koordinasi',
    text: 'Rapat Koordinasi Internal KIP Kabupaten Pidie Jaya.',
  },
];

export const config = {
  telegramToken: (process.env.TELEGRAM_BOT_TOKEN || '').trim(),
  allowedUserIds: (process.env.ALLOWED_USER_IDS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  gasUrl: (
    process.env.GAS_URL ||
    'https://script.google.com/macros/s/AKfycbw7iqjTOD2patrnW0ow-4q2f1xzE2CnupVYf0iuzsozZ-dN8GCULUHNKxe7L6NbbTL9rg/exec'
  ).trim(),
  nomorFmt: (process.env.NOMOR_FMT || '[NO]/PK.01-Und/1118/1/[TAHUN]').trim(),
  defaultJam: (process.env.DEFAULT_JAM || '10:00').trim(),
  defaultTempat: (process.env.DEFAULT_TEMPAT || 'Aula KIP Kabupaten Pidie Jaya').trim(),
  defaultAgenda: (
    process.env.DEFAULT_AGENDA ||
    'Rapat Pleno Rutin, Evaluasi Pelaksanaan Kegiatan Mingguan dan hal-hal lain yang dianggap perlu.'
  ).trim(),
  checkBookingConflict: (process.env.CHECK_BOOKING_CONFLICT || 'true').toLowerCase() !== 'false',
  autoSyncCloud: (process.env.AUTO_SYNC_CLOUD || 'true').toLowerCase() !== 'false',
  timezone: (process.env.TIMEZONE || 'Asia/Jakarta').trim(),
  templateUndPath: process.env.TEMPLATE_UND_PATH
    ? path.resolve(process.env.TEMPLATE_UND_PATH)
    : path.join(REPO_ROOT, 'templates', 'UND_template.docx'),
  instansi: process.env.INSTANSI || 'KIP Kabupaten Pidie Jaya',
  kota: process.env.KOTA || 'Meureudu',
  ketua: process.env.KETUA || 'Iskandar',
  sekretaris: process.env.SEKRETARIS || 'Iswandi',
};

export function getNowInTimezone(tz = config.timezone) {
  const now = new Date();
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(now);

  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return new Date(`${map.year}-${map.month}-${map.day}T${map.hour}:${map.minute}:${map.second}`);
}

export function buildNomor(no, tanggalStr) {
  const [yr, mo] = tanggalStr.split('-').map(Number);
  return config.nomorFmt
    .replace('[NO]', String(no))
    .replace('[BULAN]', String(mo || 1))
    .replace('[TAHUN]', String(yr || new Date().getFullYear()));
}

export function formatTanggalInfo(tanggalStr, tz = config.timezone) {
  const [yr, mo, dy] = tanggalStr.split('-').map(Number);
  const d = new Date(yr, mo - 1, dy);
  const hari = HARI_ID[d.getDay()];
  const tanggal = `${dy} ${BULAN_ID[mo - 1]} ${yr}`;
  const folderName = `${String(dy).padStart(2, '0')} ${BULAN_ID[mo - 1]} ${yr}`;

  const now = getNowInTimezone(tz);
  const tglGeneret = `${now.getDate()} ${BULAN_ID[now.getMonth()]} ${now.getFullYear()}`;

  return {
    hari,
    tanggal,
    tanggalHari: `${hari}, ${tanggal}`,
    folderName,
    tglGeneret,
    tahun: String(yr),
    bulan: BULAN_ID[mo - 1],
    tglAngka: String(dy),
  };
}
