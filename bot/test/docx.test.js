import test from 'node:test';
import assert from 'node:assert/strict';
import PizZip from 'pizzip';
import { renderUndanganDocxBuffer } from '../src/pdfGenerator.js';
import { DEFAULT_YTH, formatTanggalInfo } from '../src/config.js';

test('renderUndanganDocxBuffer fills all UND_template.docx placeholders cleanly', async () => {
  const tglInfo = formatTanggalInfo('2026-12-10');
  const buf = await renderUndanganDocxBuffer({
    nomorSurat: '99/PK.01-Und/1118/1/2026',
    tgl_generet: tglInfo.tglGeneret,
    yth: DEFAULT_YTH.map((y, i) => ({ no: String(i + 1), namaYth: y })),
    hari: tglInfo.hari,
    tanggal: tglInfo.tanggal,
    jam: '10:00 WIB s/d Selesai',
    tempat: 'Aula KIP Kabupaten Pidie Jaya',
    agenda: 'Rapat Uji Coba Bot Telegram',
  });

  assert.ok(Buffer.isBuffer(buf));
  assert.ok(buf.length > 5000);

  const zip = new PizZip(buf);
  const xml = zip.file('word/document.xml').asText();
  const plainText = xml.replace(/<[^>]+>/g, '');

  assert.ok(plainText.includes('99/PK.01-Und/1118/1/2026'));
  assert.ok(plainText.includes('Kamis'));
  assert.ok(plainText.includes('10 Desember 2026'));
  assert.ok(plainText.includes('10:00 WIB s/d Selesai'));
  assert.ok(plainText.includes('Rapat Uji Coba Bot Telegram'));
  assert.ok(plainText.includes('Seluruh Anggota'));
  assert.equal(/\[\[.*?\]\]/.test(plainText), false, 'All [[...]] placeholders should be replaced');
});
