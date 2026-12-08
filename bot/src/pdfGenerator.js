import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import PizZip from 'pizzip';
import Docxtemplater from 'docxtemplater';
import { config } from './config.js';

const execFileAsync = promisify(execFile);

const LIBREOFFICE_CANDIDATES = process.platform === 'win32'
  ? [
      'soffice',
      'C:\\Program Files\\LibreOffice\\program\\soffice.exe',
      'C:\\Program Files (x86)\\LibreOffice\\program\\soffice.exe',
    ]
  : ['soffice', 'libreoffice', '/Applications/LibreOffice.app/Contents/MacOS/soffice'];

export async function findLibreOffice() {
  if (process.env.LIBREOFFICE_BIN) {
    return process.env.LIBREOFFICE_BIN;
  }
  for (const bin of LIBREOFFICE_CANDIDATES) {
    try {
      await execFileAsync(bin, ['--version'], { timeout: 5000 });
      return bin;
    } catch {
      // try next candidate
    }
  }
  return null;
}

/**
 * Render templates/UND_template.docx using the exact same placeholders and
 * delimiters ('[[', ']]') as script.js in the DocuMeet web app.
 */
export async function renderUndanganDocxBuffer(templateData, templatePath = config.templateUndPath) {
  const tplBuffer = await fs.readFile(templatePath);
  const zip = new PizZip(tplBuffer);
  const doc = new Docxtemplater(zip, {
    paragraphLoop: true,
    linebreaks: true,
    delimiters: { start: '[[', end: ']]' },
    nullGetter: () => '',
  });

  doc.render(templateData);

  return doc.getZip().generate({
    type: 'nodebuffer',
    compression: 'DEFLATE',
  });
}

/**
 * Convert a .docx Buffer into a .pdf Buffer using LibreOffice headless.
 */
export async function convertDocxBufferToPdf(docxBuffer, baseName = 'Undangan') {
  const sofficeBin = await findLibreOffice();
  if (!sofficeBin) {
    throw new Error(
      'LibreOffice (soffice) tidak ditemukan di sistem. Install LibreOffice atau jalankan via Docker.'
    );
  }

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'documeet-pdf-'));
  const profileDir = path.join(tmpDir, 'lo-profile');
  const safeBase = baseName.replace(/[^a-zA-Z0-9_-]/g, '_');
  const docxPath = path.join(tmpDir, `${safeBase}.docx`);
  const pdfPath = path.join(tmpDir, `${safeBase}.pdf`);

  try {
    await fs.writeFile(docxPath, docxBuffer);
    await execFileAsync(
      sofficeBin,
      [
        '--headless',
        '--norestore',
        '--nolockcheck',
        `-env:UserInstallation=file://${profileDir}`,
        '--convert-to',
        'pdf',
        '--outdir',
        tmpDir,
        docxPath,
      ],
      { timeout: 60000 }
    );

    return await fs.readFile(pdfPath);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

/**
 * Build template payload matching script.js generateDokumen() and produce PDF + DOCX buffers.
 */
export async function generateUndanganPdf({
  nomorSurat,
  tglInfo,
  jam,
  tempat,
  agenda,
  yth,
  pesertaCount = 0,
  notulensi = '',
  prefix = 'Rapat',
}) {
  const templateData = {
    notulensi,
    nomorSurat,
    hari: tglInfo.hari,
    tanggal: tglInfo.tanggal,
    tanggalHari: tglInfo.tanggalHari,
    jam: `${jam} WIB s/d Selesai`,
    jamPolos: jam,
    tempat,
    agenda,
    ketua: config.ketua,
    sekretaris: config.sekretaris,
    kota: config.kota,
    kotaTanggal: `${config.kota}, ${tglInfo.tanggal}`,
    tahun: tglInfo.tahun,
    bulan: tglInfo.bulan,
    instansi: config.instansi,
    jumlahPeserta: String(pesertaCount),
    tgl_generet: tglInfo.tglGeneret,
    yth,
    tglAngka: tglInfo.tglAngka,
    peserta: [],
  };

  const docxBuffer = await renderUndanganDocxBuffer(templateData);
  const fileBase = `${prefix}_Undangan`;
  const pdfBuffer = await convertDocxBufferToPdf(docxBuffer, fileBase);

  return {
    pdfBuffer,
    docxBuffer,
    pdfFileName: `${fileBase}.pdf`,
    docxFileName: `${fileBase}.docx`,
  };
}
