import test from 'node:test';
import assert from 'node:assert/strict';
import { parseMeetingCommand } from '../src/parser.js';

// Fixed reference: Sunday, 2026-12-06
const NOW = new Date(2026, 11, 6, 8, 30, 0);

test('parse natural Indonesian command with besok, jam, di, tentang', () => {
  const res = parseMeetingCommand(
    'buat rapat besok jam 10 di Aula Utama tentang Evaluasi Mingguan',
    NOW
  );
  assert.equal(res.tanggal, '2026-12-07');
  assert.equal(res.jam, '10:00');
  assert.equal(res.tempat, 'Aula Utama');
  assert.equal(res.agenda, 'Evaluasi Mingguan');
});

test('parse pipe format with /rapat prefix', () => {
  const res = parseMeetingCommand(
    '/rapat 2026-12-20 14:30 | Ruang Rapat Lt. 2 | Rapat Koordinasi Pemilu',
    NOW
  );
  assert.equal(res.tanggal, '2026-12-20');
  assert.equal(res.jam, '14:30');
  assert.equal(res.tempat, 'Ruang Rapat Lt. 2');
  assert.equal(res.agenda, 'Rapat Koordinasi Pemilu');
});

test('parse day name and dot-separated time', () => {
  const res = parseMeetingCommand(
    'tolong buatin undangan rapat rabu pukul 09.15 agenda Pleno Rutin',
    NOW
  );
  assert.equal(res.tanggal, '2026-12-09');
  assert.equal(res.jam, '09:15');
  assert.equal(res.agenda, 'Pleno Rutin');
});

test('parse Indonesian month format without year picks upcoming date', () => {
  const res = parseMeetingCommand('rapat tanggal 15 Desember jam 13:00', NOW);
  assert.equal(res.tanggal, '2026-12-15');
  assert.equal(res.jam, '13:00');
});

test('uses defaults when only "buat rapat" is given', () => {
  const res = parseMeetingCommand('buat rapat', NOW);
  assert.equal(res.tanggal, '2026-12-06');
  assert.equal(res.jam, '10:00');
  assert.equal(res.tempat, 'Aula KIP Kabupaten Pidie Jaya');
  assert.ok(res.agenda.includes('Rapat Pleno Rutin'));
});

test('parse /draft prefix cleanly', () => {
  const res = parseMeetingCommand('/draft besok jam 11 di Ruang A agenda Uji Coba', NOW);
  assert.equal(res.tanggal, '2026-12-07');
  assert.equal(res.jam, '11:00');
  assert.equal(res.tempat, 'Ruang A');
  assert.equal(res.agenda, 'Uji Coba');
});
