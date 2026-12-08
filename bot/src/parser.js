import { config, getNowInTimezone } from './config.js';

const MONTH_MAP = {
  januari: 1, jan: 1,
  februari: 2, feb: 2, pebruari: 2,
  maret: 3, mar: 3,
  april: 4, apr: 4,
  mei: 5,
  juni: 6, jun: 6,
  juli: 7, jul: 7,
  agustus: 8, agu: 8, ags: 8, aug: 8,
  september: 9, sep: 9, sept: 9,
  oktober: 10, okt: 10, oct: 10,
  november: 11, nov: 11, nopember: 11, nop: 11,
  desember: 12, des: 12, dec: 12,
};

const DAY_MAP = {
  minggu: 0, ahad: 0,
  senin: 1,
  selasa: 2,
  rabu: 3,
  kamis: 4,
  jumat: 5, "jum'at": 5,
  sabtu: 6,
};

export function toYmd(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function addDays(baseDate, days) {
  const d = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate() + days);
  return d;
}

function validYmd(y, m, d) {
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(y, m - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return null;
  return toYmd(dt);
}

/**
 * Parse natural or structured Indonesian meeting command into:
 * { tanggal, jam, tempat, agenda, nomorManual, flags }
 */
export function parseMeetingCommand(rawText, nowDate = getNowInTimezone()) {
  const cleaned = String(rawText || '')
    .replace(/^\/(rapat|undangan|draft)(@\w+)?\s*/i, '')
    .trim();

  // Mode terstruktur dengan pemisah "|" atau ";" atau newline
  // Contoh: "2026-12-20 10:00 | Aula KIP | Rapat Evaluasi"
  // atau:   "besok 14:00 | Rapat Koordinasi"
  if (cleaned.includes('|')) {
    return parsePipeFormat(cleaned, nowDate);
  }

  let work = cleaned;
  let tanggal = null;
  let jam = null;
  let nomorManual = '';
  let tempat = '';
  let agenda = '';

  // 1. Cek nomor surat manual opsional: "nomor 45/PK.01-Und/1118/1/2026" atau "no surat 45"
  const nomorMatch = work.match(/\b(?:nomor(?:\s+surat)?|no\.?\s*surat)\s*[:=]?\s*([^\s,;]+)/i);
  if (nomorMatch) {
    nomorManual = nomorMatch[1].trim();
    work = work.replace(nomorMatch[0], ' ');
  }

  // 2. Ekstrak tanggal
  const dateResult = extractDate(work, nowDate);
  if (dateResult) {
    tanggal = dateResult.tanggal;
    work = dateResult.rest;
  }

  // 3. Ekstrak jam
  const timeResult = extractTime(work);
  if (timeResult) {
    jam = timeResult.jam;
    work = timeResult.rest;
  }

  // 4. Ekstrak tempat dan agenda dari sisa teks
  const extracted = extractTempatAndAgenda(work);
  tempat = extracted.tempat;
  agenda = extracted.agenda;

  return {
    tanggal: tanggal || toYmd(nowDate),
    jam: jam || config.defaultJam,
    tempat: tempat || config.defaultTempat,
    agenda: agenda || config.defaultAgenda,
    nomorManual,
    hasExplicitDate: Boolean(tanggal),
    hasExplicitTime: Boolean(jam),
    hasExplicitTempat: Boolean(tempat),
    hasExplicitAgenda: Boolean(agenda),
  };
}

function parsePipeFormat(text, nowDate) {
  const parts = text.split('|').map((p) => p.trim()).filter(Boolean);
  let tanggal = null;
  let jam = null;
  let tempat = '';
  let agenda = '';

  if (parts.length === 1) {
    const d = extractDate(parts[0], nowDate);
    let rest = d ? d.rest : parts[0];
    tanggal = d?.tanggal || null;
    const t = extractTime(rest);
    jam = t?.jam || null;
    rest = t ? t.rest : rest;
    const ea = extractTempatAndAgenda(rest);
    tempat = ea.tempat;
    agenda = ea.agenda;
  } else if (parts.length === 2) {
    // bagian 1: tanggal/jam, bagian 2: agenda
    const d = extractDate(parts[0], nowDate);
    let rest = d ? d.rest : parts[0];
    tanggal = d?.tanggal || null;
    const t = extractTime(rest);
    jam = t?.jam || null;
    rest = t ? t.rest.trim() : rest.trim();
    if (!tanggal && !jam && rest) {
      // ternyata bagian 1 adalah tempat atau agenda?
      agenda = parts[1];
      tempat = rest;
    } else {
      agenda = parts[1];
    }
  } else {
    // bagian 1: tanggal/jam, bagian 2: tempat, bagian 3+: agenda
    const d = extractDate(parts[0], nowDate);
    let rest = d ? d.rest : parts[0];
    tanggal = d?.tanggal || null;
    const t = extractTime(rest);
    jam = t?.jam || null;
    tempat = parts[1];
    agenda = parts.slice(2).join(' | ');
  }

  return {
    tanggal: tanggal || toYmd(nowDate),
    jam: jam || config.defaultJam,
    tempat: tempat || config.defaultTempat,
    agenda: agenda || config.defaultAgenda,
    nomorManual: '',
    hasExplicitDate: Boolean(tanggal),
    hasExplicitTime: Boolean(jam),
    hasExplicitTempat: Boolean(tempat),
    hasExplicitAgenda: Boolean(agenda),
  };
}

function extractDate(text, nowDate) {
  // Format YYYY-MM-DD
  let m = text.match(/\b(\d{4})[-/](\d{1,2})[-/](\d{1,2})\b/);
  if (m) {
    const ymd = validYmd(Number(m[1]), Number(m[2]), Number(m[3]));
    if (ymd) return { tanggal: ymd, rest: text.replace(m[0], ' ') };
  }

  // Format DD/MM/YYYY atau DD-MM-YYYY
  m = text.match(/\b(\d{1,2})[-/](\d{1,2})[-/](\d{4})\b/);
  if (m) {
    const ymd = validYmd(Number(m[3]), Number(m[2]), Number(m[1]));
    if (ymd) return { tanggal: ymd, rest: text.replace(m[0], ' ') };
  }

  // Format "15 Desember 2026" atau "15 Des"
  const monthNames = Object.keys(MONTH_MAP).join('|');
  const monthRegex = new RegExp(`\\b(?:tanggal\\s+|tgl\\.?\\s+)?(\\d{1,2})\\s+(${monthNames})(?:\\s+(\\d{4}))?\\b`, 'i');
  m = text.match(monthRegex);
  if (m) {
    const day = Number(m[1]);
    const month = MONTH_MAP[m[2].toLowerCase()];
    let year = m[3] ? Number(m[3]) : nowDate.getFullYear();
    if (!m[3]) {
      const candidate = new Date(year, month - 1, day);
      const todayMidnight = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate());
      if (candidate < todayMidnight) year += 1;
    }
    const ymd = validYmd(year, month, day);
    if (ymd) return { tanggal: ymd, rest: text.replace(m[0], ' ') };
  }

  // Kata relatif: hari ini, besok, lusa
  m = text.match(/\b(hari\s+ini|besok|lusa)\b/i);
  if (m) {
    const kw = m[1].toLowerCase().replace(/\s+/g, ' ');
    const offset = kw === 'hari ini' ? 0 : kw === 'besok' ? 1 : 2;
    return {
      tanggal: toYmd(addDays(nowDate, offset)),
      rest: text.replace(m[0], ' '),
    };
  }

  // Nama hari Indonesia: senin, selasa, rabu, kamis, jumat, sabtu, minggu
  const dayNames = Object.keys(DAY_MAP).join('|');
  const dayRegex = new RegExp(`\\b(?:hari\\s+)?(${dayNames})(?:\\s+(?:depan|minggu\\s+depan))?\\b`, 'i');
  m = text.match(dayRegex);
  if (m) {
    const targetDay = DAY_MAP[m[1].toLowerCase()];
    const currentDay = nowDate.getDay();
    let diff = (targetDay - currentDay + 7) % 7;
    if (diff === 0 && /depan/i.test(m[0])) diff = 7;
    return {
      tanggal: toYmd(addDays(nowDate, diff)),
      rest: text.replace(m[0], ' '),
    };
  }

  return null;
}

function extractTime(text) {
  // "jam 10:30", "pukul 14.00", "pkl 09:00 WIB", "10:00"
  let m = text.match(/\b(?:jam|pukul|pkl\.?)\s*(\d{1,2})(?:[:.](\d{2}))?(?:\s*wib)?\b/i);
  if (m) {
    const hh = Number(m[1]);
    const mm = m[2] !== undefined ? Number(m[2]) : 0;
    if (hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59) {
      return {
        jam: `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`,
        rest: text.replace(m[0], ' '),
      };
    }
  }

  // Format jam standalone dengan ":" atau "." + WIB, misal "10:30" atau "10.30 WIB"
  m = text.match(/\b([01]?\d|2[0-3])[:.]([0-5]\d)(?:\s*wib)?\b/i);
  if (m) {
    const hh = Number(m[1]);
    const mm = Number(m[2]);
    return {
      jam: `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`,
      rest: text.replace(m[0], ' '),
    };
  }

  return null;
}

function extractTempatAndAgenda(text) {
  let work = text
    // Hapus kata pengantar perintah di awal kalimat
    .replace(/^(?:tolong\s+|coba\s+|minta\s+|bisa\s+)?(?:buatin|buatkan|buat|bikin|bikinin|generate|kirim|kirimkan)(?:\s+(?:undangan|rapat))*\b/i, '')
    .replace(/^(?:undangan\s+rapat|rapat|undangan)\b/i, '')
    .replace(/\s+/g, ' ')
    .trim();

  let tempat = '';
  let agenda = '';

  // Jika ada penanda eksplisit "agenda:" / "tentang" / "perihal" / "acara"
  const agendaMarker = work.match(/\b(?:agenda|tentang|perihal|pembahasan|acara)\s*[:=]?\s*(.+)$/i);
  if (agendaMarker) {
    agenda = agendaMarker[1].trim();
    work = work.slice(0, agendaMarker.index).trim();
  }

  // Cek penanda tempat: "di Ruang ..." atau "tempat: ..."
  const tempatExplicit = work.match(/\b(?:tempat|ruang(?:an)?|lokasi)\s*[:=]\s*([^,;]+?)(?=\s+(?:agenda|tentang|perihal)\b|$)/i);
  if (tempatExplicit) {
    tempat = tempatExplicit[1].trim();
    work = work.replace(tempatExplicit[0], ' ').trim();
  } else {
    const diMatch = work.match(/\bdi\s+(.+)$/i);
    if (diMatch) {
      tempat = diMatch[1].trim();
      work = work.slice(0, diMatch.index).trim();
    }
  }

  // Jika agenda belum terisi tapi masih ada sisa teks bermakna
  work = work.replace(/^[,.\-:\s]+|[,.\-:\s]+$/g, '').trim();
  if (!agenda && work) {
    agenda = work;
  }

  // Bersihkan kata sambung sisa di tempat jika tidak memakai penanda agenda
  if (tempat && !agenda) {
    const splitTempat = tempat.match(/^(.+?)\s+(?:untuk|membahas)\s+(.+)$/i);
    if (splitTempat) {
      tempat = splitTempat[1].trim();
      agenda = splitTempat[2].trim();
    }
  }

  return {
    tempat: tempat.replace(/^[,.\-:\s]+|[,.\-:\s]+$/g, '').trim(),
    agenda: agenda.replace(/^[,.\-:\s]+|[,.\-:\s]+$/g, '').trim(),
  };
}
