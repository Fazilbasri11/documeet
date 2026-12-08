import { Telegraf, Markup } from 'telegraf';
import {
  AGENDA_PRESETS,
  buildNomor,
  config,
  formatTanggalInfo,
  getNowInTimezone,
} from './config.js';
import {
  fetchArsipList,
  fetchNextNomor,
  fetchPesertaList,
  fetchYthList,
  findScheduleConflict,
  syncInvitationToCloud,
} from './gasClient.js';
import { parseMeetingCommand, toYmd } from './parser.js';
import { findLibreOffice, generateUndanganPdf } from './pdfGenerator.js';

if (!config.telegramToken) {
  console.error('❌ TELEGRAM_BOT_TOKEN belum diisi di .env!');
  process.exit(1);
}

const bot = new Telegraf(config.telegramToken);

// State sementara per user (untuk wizard /rapat, override konflik, dan tombol sync cloud)
const wizardState = new Map();
const pendingConfirm = new Map();
const pendingCloudSync = new Map();

function cleanupExpired(map, maxAgeMs = 60 * 60 * 1000) {
  const now = Date.now();
  for (const [k, v] of map.entries()) {
    if (now - (v.createdAt || 0) > maxAgeMs) map.delete(k);
  }
}

function makeToken() {
  return Math.random().toString(36).slice(2, 10);
}

function isAuthorized(ctx) {
  if (!config.allowedUserIds.length) return true;
  const uid = String(ctx.from?.id || '');
  return config.allowedUserIds.includes(uid);
}

bot.use(async (ctx, next) => {
  if (!isAuthorized(ctx)) {
    if (ctx.chat?.type === 'private') {
      await ctx.reply('⛔ Maaf, bot ini bersifat pribadi dan hanya merespons pemiliknya.');
    }
    return;
  }
  return next();
});

bot.command('myid', async (ctx) => {
  const uid = ctx.from?.id;
  const uname = ctx.from?.username ? `@${ctx.from.username}` : '-';
  await ctx.reply(
    `🆔 Telegram User ID Anda: \`${uid}\`\nUsername: ${uname}\n\n` +
      `Masukkan ke file \`.env\` pada \`ALLOWED_USER_IDS=${uid}\` agar hanya Anda yang bisa memakai bot ini.`,
    { parse_mode: 'Markdown' }
  );
});

bot.command(['start', 'help'], async (ctx) => {
  const lockHint = config.allowedUserIds.length
    ? '🔒 Mode privat aktif (hanya User ID terdaftar).'
    : `⚠️ *Bot belum dikunci!* Jalankan /myid lalu isi \`ALLOWED_USER_IDS\` di \`.env\`.`;

  await ctx.reply(
    `📄 *DocuMeet Bot — Undangan Rapat PDF*\n\n` +
      `Anda tinggal kirim perintah rapat seperti chat biasa, nanti saya langsung buatkan *Undangan PDF* dan kirim ke sini saja (dokumen lain tidak dikirim).\n\n` +
      `*Contoh perintah cepat:*\n` +
      `• \`buat rapat besok jam 10 di Aula tentang Evaluasi Mingguan\`\n` +
      `• \`rapat senin jam 09.30 agenda Koordinasi Teknis\`\n` +
      `• \`/rapat 2026-12-20 14:00 | Ruang Rapat | Pleno Rutin\`\n` +
      `• \`/rapat\` (mode pilih langkah demi langkah)\n\n` +
      `*Perintah lainnya:*\n` +
      `• /draft \`<perintah>\` — buat PDF uji coba tanpa mencatat nomor ke Sheets\n` +
      `• /jadwal — lihat jadwal rapat terdekat\n` +
      `• /nomor — cek nomor surat terakhir dari Sheets\n` +
      `• /myid — cek Telegram User ID Anda\n\n` +
      `${lockHint}`,
    { parse_mode: 'Markdown' }
  );
});

bot.command('nomor', async (ctx) => {
  try {
    const { lastNomor, nextNomor } = await fetchNextNomor();
    const todayYmd = toYmd(getNowInTimezone());
    await ctx.reply(
      `🔢 *Status Nomor Surat (Sheets)*\n` +
        `• Nomor terakhir: *${lastNomor}*\n` +
        `• Nomor berikutnya: \`${buildNomor(nextNomor, todayYmd)}\``,
      { parse_mode: 'Markdown' }
    );
  } catch (err) {
    await ctx.reply(`❌ Gagal membaca nomor dari Sheets: ${err.message}`);
  }
});

bot.command('jadwal', async (ctx) => {
  try {
    const list = await fetchArsipList();
    const todayYmd = toYmd(getNowInTimezone());
    const upcoming = list
      .filter((r) => !r.isManual && r.tanggal >= todayYmd)
      .sort((a, b) => `${a.tanggal} ${a.jam}`.localeCompare(`${b.tanggal} ${b.jam}`))
      .slice(0, 7);

    if (!upcoming.length) {
      await ctx.reply('📭 Tidak ada jadwal rapat mendatang di arsip DocuMeet.');
      return;
    }

    const lines = upcoming.map((r, i) => {
      const info = formatTanggalInfo(r.tanggal);
      return `${i + 1}. *${info.tanggalHari}* (${r.jam} WIB)\n   📍 ${r.tempat}\n   📝 ${r.agenda}`;
    });
    await ctx.reply(`📅 *Jadwal Rapat Mendatang*\n\n${lines.join('\n\n')}`, {
      parse_mode: 'Markdown',
    });
  } catch (err) {
    await ctx.reply(`❌ Gagal mengambil jadwal: ${err.message}`);
  }
});

bot.command('draft', async (ctx) => {
  const raw = ctx.message.text.replace(/^\/draft(@\w+)?\s*/i, '').trim();
  if (!raw) {
    await ctx.reply('Contoh: `/draft besok jam 10 di Aula agenda Evaluasi`', { parse_mode: 'Markdown' });
    return;
  }
  const parsed = parseMeetingCommand(ctx.message.text);
  await processMeetingRequest(ctx, parsed, { skipSync: true });
});

bot.command('rapat', async (ctx) => {
  const raw = ctx.message.text.replace(/^\/rapat(@\w+)?\s*/i, '').trim();
  if (raw) {
    const parsed = parseMeetingCommand(ctx.message.text);
    await processMeetingRequest(ctx, parsed);
    return;
  }

  // Mulai wizard interaktif
  const uid = String(ctx.from.id);
  wizardState.set(uid, { step: 'date', data: {}, createdAt: Date.now() });
  await ctx.reply(
    '📅 *Buat Undangan Rapat (1/3)*\nPilih tanggal rapat, atau ketik langsung (contoh: `2026-12-20` atau `15 Des`):',
    {
      parse_mode: 'Markdown',
      ...Markup.inlineKeyboard([
        [
          Markup.button.callback('Hari Ini', 'wiz_date_0'),
          Markup.button.callback('Besok', 'wiz_date_1'),
          Markup.button.callback('Lusa', 'wiz_date_2'),
        ],
        [Markup.button.callback('❌ Batal', 'wiz_cancel')],
      ]),
    }
  );
});

bot.action(/^wiz_date_(\d+)$/, async (ctx) => {
  await ctx.answerCbQuery();
  const uid = String(ctx.from.id);
  const offset = Number(ctx.match[1]);
  const now = getNowInTimezone();
  const target = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
  const ymd = toYmd(target);

  const st = wizardState.get(uid) || { data: {} };
  st.data.tanggal = ymd;
  st.step = 'time';
  st.createdAt = Date.now();
  wizardState.set(uid, st);

  await ctx.editMessageText(
    `🕒 *Buat Undangan Rapat (2/3)*\nTanggal: *${formatTanggalInfo(ymd).tanggalHari}*\n\nPilih jam mulai atau ketik manual (contoh: \`09:30\`):`,
    {
      parse_mode: 'Markdown',
      ...Markup.inlineKeyboard([
        [
          Markup.button.callback('09:00 WIB', 'wiz_time_09:00'),
          Markup.button.callback('10:00 WIB', 'wiz_time_10:00'),
          Markup.button.callback('14:00 WIB', 'wiz_time_14:00'),
        ],
        [Markup.button.callback('❌ Batal', 'wiz_cancel')],
      ]),
    }
  );
});

bot.action(/^wiz_time_(\d{2}:\d{2})$/, async (ctx) => {
  await ctx.answerCbQuery();
  const uid = String(ctx.from.id);
  const st = wizardState.get(uid);
  if (!st) return;

  st.data.jam = ctx.match[1];
  st.data.tempat = config.defaultTempat;
  st.step = 'agenda';
  st.createdAt = Date.now();
  wizardState.set(uid, st);

  await ctx.editMessageText(
    `📝 *Buat Undangan Rapat (3/3)*\n` +
      `Tanggal: *${formatTanggalInfo(st.data.tanggal).tanggalHari}*\n` +
      `Jam: *${st.data.jam} WIB*\n` +
      `Tempat: *${st.data.tempat}*\n\n` +
      `Pilih agenda cepat di bawah atau ketik agenda sendiri (bisa sekalian \`di Ruang X | Agenda Y\`):`,
    {
      parse_mode: 'Markdown',
      ...Markup.inlineKeyboard([
        ...AGENDA_PRESETS.map((p) => [Markup.button.callback(p.label, `wiz_agenda_${p.key}`)]),
        [Markup.button.callback('❌ Batal', 'wiz_cancel')],
      ]),
    }
  );
});

bot.action(/^wiz_agenda_(.+)$/, async (ctx) => {
  await ctx.answerCbQuery();
  const uid = String(ctx.from.id);
  const st = wizardState.get(uid);
  if (!st) return;

  const preset = AGENDA_PRESETS.find((p) => p.key === ctx.match[1]);
  wizardState.delete(uid);

  const parsed = {
    tanggal: st.data.tanggal,
    jam: st.data.jam,
    tempat: st.data.tempat || config.defaultTempat,
    agenda: preset ? preset.text : config.defaultAgenda,
    nomorManual: '',
  };

  await ctx.editMessageText('⏳ Sedang menyiapkan undangan PDF...');
  await processMeetingRequest(ctx, parsed);
});

bot.action('wiz_cancel', async (ctx) => {
  await ctx.answerCbQuery('Dibatalkan');
  wizardState.delete(String(ctx.from.id));
  await ctx.editMessageText('❌ Pembuatan undangan dibatalkan.');
});

bot.action(/^force_(.+)$/, async (ctx) => {
  await ctx.answerCbQuery();
  const item = pendingConfirm.get(ctx.match[1]);
  if (!item) {
    await ctx.editMessageText('⌛ Konfirmasi sudah kedaluwarsa. Silakan kirim ulang perintah rapat.');
    return;
  }
  pendingConfirm.delete(ctx.match[1]);
  await ctx.editMessageText('⏳ Tetap membuat undangan PDF...');
  await executeGenerateAndSend(ctx, item.parsed, item.options);
});

bot.action('cancel_conflict', async (ctx) => {
  await ctx.answerCbQuery('Dibatalkan');
  await ctx.editMessageText('❌ Pembuatan undangan dibatalkan karena bentrok jadwal.');
});

bot.action(/^sync_(.+)$/, async (ctx) => {
  const token = ctx.match[1];
  const payload = pendingCloudSync.get(token);
  if (!payload) {
    await ctx.answerCbQuery('Data sudah kedaluwarsa atau sudah tersimpan.', { show_alert: true });
    return;
  }

  await ctx.answerCbQuery('Menyimpan ke Google Drive & Sheets...');
  try {
    await ctx.editMessageReplyMarkup(
      Markup.inlineKeyboard([[Markup.button.callback('⏳ Menyimpan ke Cloud...', 'noop')]]).reply_markup
    );
    const { fileUrl } = await syncInvitationToCloud(payload);
    pendingCloudSync.delete(token);
    await ctx.editMessageReplyMarkup(
      Markup.inlineKeyboard([
        [Markup.button.url('✅ Tersimpan di Drive DocuMeet ↗', fileUrl)],
      ]).reply_markup
    );
  } catch (err) {
    await ctx.reply(`❌ Gagal sync ke cloud: ${err.message}`);
    await ctx.editMessageReplyMarkup(
      Markup.inlineKeyboard([
        [Markup.button.callback('☁️ Coba Simpan Lagi ke Arsip Cloud', `sync_${token}`)],
      ]).reply_markup
    );
  }
});

bot.action('noop', (ctx) => ctx.answerCbQuery());

bot.on('text', async (ctx) => {
  const text = ctx.message.text.trim();
  if (!text || text.startsWith('/')) return;

  const uid = String(ctx.from.id);
  const st = wizardState.get(uid);

  if (st) {
    await handleWizardText(ctx, st, text);
    return;
  }

  if (/\b(rapat|undangan|buat|bikin|bikinin|buatin|generate|pleno|evaluasi|koordinasi)\b/i.test(text) || text.includes('|')) {
    const parsed = parseMeetingCommand(text);
    await processMeetingRequest(ctx, parsed);
    return;
  }

  await ctx.reply(
    'Kirim perintah seperti:\n`buat rapat besok jam 10 di Aula tentang Evaluasi Mingguan`\n\nAtau ketik /rapat untuk mode interaktif.',
    { parse_mode: 'Markdown' }
  );
});

async function handleWizardText(ctx, st, text) {
  const uid = String(ctx.from.id);
  if (st.step === 'date') {
    const parsed = parseMeetingCommand(text);
    st.data.tanggal = parsed.tanggal;
    st.step = 'time';
    st.createdAt = Date.now();
    wizardState.set(uid, st);
    await ctx.reply(
      `🕒 *Buat Undangan Rapat (2/3)*\nTanggal: *${formatTanggalInfo(st.data.tanggal).tanggalHari}*\n\nPilih jam mulai atau ketik manual:`,
      {
        parse_mode: 'Markdown',
        ...Markup.inlineKeyboard([
          [
            Markup.button.callback('09:00 WIB', 'wiz_time_09:00'),
            Markup.button.callback('10:00 WIB', 'wiz_time_10:00'),
            Markup.button.callback('14:00 WIB', 'wiz_time_14:00'),
          ],
          [Markup.button.callback('❌ Batal', 'wiz_cancel')],
        ]),
      }
    );
    return;
  }

  if (st.step === 'time') {
    const parsed = parseMeetingCommand(`jam ${text}`);
    st.data.jam = parsed.hasExplicitTime ? parsed.jam : parseMeetingCommand(text).jam;
    st.data.tempat = config.defaultTempat;
    st.step = 'agenda';
    st.createdAt = Date.now();
    wizardState.set(uid, st);
    await ctx.reply(
      `📝 *Buat Undangan Rapat (3/3)*\nKetik agenda rapat (atau pilih cepat):`,
      {
        parse_mode: 'Markdown',
        ...Markup.inlineKeyboard([
          ...AGENDA_PRESETS.map((p) => [Markup.button.callback(p.label, `wiz_agenda_${p.key}`)]),
          [Markup.button.callback('❌ Batal', 'wiz_cancel')],
        ]),
      }
    );
    return;
  }

  if (st.step === 'agenda') {
    wizardState.delete(uid);
    let tempat = st.data.tempat || config.defaultTempat;
    let agenda = text;
    if (text.includes('|')) {
      const [t, ...rest] = text.split('|').map((s) => s.trim());
      if (t) tempat = t;
      if (rest.length) agenda = rest.join(' | ');
    }
    await processMeetingRequest(ctx, {
      tanggal: st.data.tanggal,
      jam: st.data.jam,
      tempat,
      agenda,
      nomorManual: '',
    });
  }
}

async function processMeetingRequest(ctx, parsed, options = {}) {
  cleanupExpired(wizardState);
  cleanupExpired(pendingConfirm);
  cleanupExpired(pendingCloudSync);

  if (config.checkBookingConflict && config.gasUrl) {
    try {
      const conflict = await findScheduleConflict(parsed.tanggal, parsed.jam, parsed.tempat);
      if (conflict) {
        const token = makeToken();
        pendingConfirm.set(token, { parsed, options, createdAt: Date.now() });
        const info = formatTanggalInfo(parsed.tanggal);
        await ctx.reply(
          `⚠️ *Konflik Jadwal Terdeteksi!*\n` +
            `Tanggal: ${info.tanggalHari}\n` +
            `Tempat: ${parsed.tempat}\n` +
            `Sudah ada rapat pukul *${conflict.jam} WIB* (_${conflict.agenda.slice(0, 70)}_).\n\n` +
            `Tetap buat undangan PDF ini?`,
          {
            parse_mode: 'Markdown',
            ...Markup.inlineKeyboard([
              [
                Markup.button.callback('⚠️ Tetap Buat Undangan', `force_${token}`),
                Markup.button.callback('❌ Batal', 'cancel_conflict'),
              ],
            ]),
          }
        );
        return;
      }
    } catch (err) {
      console.warn('Pengecekan konflik dilewati:', err.message);
    }
  }

  await executeGenerateAndSend(ctx, parsed, options);
}

async function executeGenerateAndSend(ctx, parsed, options = {}) {
  const { skipSync = false } = options;
  const statusMsg = await ctx.reply('⏳ Membuat Undangan PDF dari template DocuMeet...');

  try {
    let nextNomor = 1;
    let nomorNote = '';
    try {
      const numData = await fetchNextNomor();
      nextNomor = numData.nextNomor;
    } catch (err) {
      nomorNote = `\n⚠️ _Gagal ambil nomor dari Sheets (${err.message}), memakai nomor sementara._`;
    }

    const [yth, pesertaList] = await Promise.all([fetchYthList(), fetchPesertaList()]);
    const nomorSurat = parsed.nomorManual || buildNomor(nextNomor, parsed.tanggal);
    const tglInfo = formatTanggalInfo(parsed.tanggal);
    const prefix = `Rapat_${parsed.tanggal.replace(/-/g, '')}`;

    const notulensiRaw = pesertaList.length ? pesertaList[pesertaList.length - 1].nama : '';
    const notulensiNama = notulensiRaw
      .split(',')[0]
      .trim()
      .split(' ')
      .filter(Boolean)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
      .join(' ');

    const { pdfBuffer, pdfFileName } = await generateUndanganPdf({
      nomorSurat,
      tglInfo,
      jam: parsed.jam,
      tempat: parsed.tempat,
      agenda: parsed.agenda,
      yth,
      pesertaCount: pesertaList.length,
      notulensi: notulensiNama,
      prefix,
    });

    const syncPayload = {
      arsipId: Date.now(),
      nextNomor,
      nomorSurat,
      tanggal: parsed.tanggal,
      hari: tglInfo.hari,
      jam: parsed.jam,
      tempat: parsed.tempat,
      agenda: parsed.agenda,
      tglGeneret: tglInfo.tglGeneret,
      folderName: tglInfo.folderName,
      pesertaNames: pesertaList.map((p) => p.nama),
      pdfBuffer,
      pdfFileName,
      createdAt: Date.now(),
    };

    let syncNote = '';
    let extra = { parse_mode: 'Markdown' };

    if (!skipSync && config.autoSyncCloud && config.gasUrl) {
      try {
        const { fileUrl } = await syncInvitationToCloud(syncPayload);
        syncNote = `\n✅ _Nomor surat & arsip tercatat di Spreadsheet/Drive._`;
        extra = {
          parse_mode: 'Markdown',
          ...Markup.inlineKeyboard([[Markup.button.url('📂 Lihat PDF di Drive DocuMeet ↗', fileUrl)]]),
        };
      } catch (err) {
        const token = makeToken();
        pendingCloudSync.set(token, syncPayload);
        syncNote = `\n⚠️ _Sync ke Spreadsheet/Drive gagal (${err.message}). Klik tombol di bawah untuk coba lagi._`;
        extra = {
          parse_mode: 'Markdown',
          ...Markup.inlineKeyboard([
            [Markup.button.callback('☁️ Coba Catat Nomor & Simpan ke Cloud', `sync_${token}`)],
          ]),
        };
        console.warn('Auto sync cloud gagal:', err.message);
      }
    } else if (config.gasUrl) {
      const token = makeToken();
      pendingCloudSync.set(token, syncPayload);
      syncNote = skipSync
        ? `\n📝 _Mode draft: nomor surat belum dicatat ke Spreadsheet._`
        : `\n📝 _Belum dicatat ke Spreadsheet. Klik tombol di bawah jika ingin mencatat nomor._`;
      extra = {
        parse_mode: 'Markdown',
        ...Markup.inlineKeyboard([
          [Markup.button.callback('☁️ Catat Nomor & Simpan ke Arsip DocuMeet', `sync_${token}`)],
        ]),
      };
    }

    const caption =
      `📨 *Undangan Rapat Siap*\n` +
      `• Nomor: \`${nomorSurat}\`\n` +
      `• Hari/Tgl: ${tglInfo.tanggalHari}\n` +
      `• Pukul: ${parsed.jam} WIB s/d Selesai\n` +
      `• Tempat: ${parsed.tempat}\n` +
      `• Agenda: ${parsed.agenda}` +
      nomorNote +
      syncNote;

    await ctx.replyWithDocument(
      { source: pdfBuffer, filename: pdfFileName },
      { caption, ...extra }
    );

    await ctx.telegram.deleteMessage(ctx.chat.id, statusMsg.message_id).catch(() => {});
  } catch (err) {
    console.error('Gagal membuat undangan PDF:', err);
    await ctx.telegram
      .editMessageText(
        ctx.chat.id,
        statusMsg.message_id,
        undefined,
        `❌ Gagal membuat undangan PDF: ${err.message}`
      )
      .catch(() => ctx.reply(`❌ Gagal membuat undangan PDF: ${err.message}`));
  }
}

async function main() {
  const lo = await findLibreOffice();
  if (!lo) {
    console.warn(
      '⚠️ PERINGATAN: LibreOffice (soffice) tidak ditemukan! Bot tetap jalan, tapi konversi PDF akan gagal sampai LibreOffice terpasang.'
    );
  } else {
    console.log(`✓ LibreOffice terdeteksi: ${lo}`);
  }

  await bot.launch();
  console.log('✓ DocuMeet Telegram Bot aktif (long polling)...');
}

main().catch((err) => {
  console.error('Fatal error:', err);
  process.exit(1);
});

process.once('SIGINT', () => bot.stop('SIGINT'));
process.once('SIGTERM', () => bot.stop('SIGTERM'));
