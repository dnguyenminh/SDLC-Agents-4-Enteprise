import { test, expect } from 'vitest';
import {
  normalizePsCommand,
  isReadonlyPsCommand,
  matchedDestructiveCategory,
} from './src/chat/engine/ps-command-patterns.ts';

test('normalizePsCommand: lower-case + collapse', () => {
  const r = normalizePsCommand('  Get-ChildItem    .  ');
  expect(r.text).toBe('get-childitem .');
  expect(r.decoded).toBe(true);
});

test('normalizePsCommand: strips backtick/caret escapes', () => {
  expect(normalizePsCommand('Remo`ve-Item .').text).toContain('remove-item');
  expect(normalizePsCommand('Remo^ve-Item .').text).toContain('remove-item');
});

test('normalizePsCommand: resolves trivial concat', () => {
  expect(normalizePsCommand("& ('Remov'+'e-Item') .").text).toContain('remove-item');
});

test('normalizePsCommand: decodes -EncodedCommand', () => {
  const b64 = Buffer.from('Remove-Item -Recurse .', 'utf16le').toString('base64');
  const r = normalizePsCommand(`powershell -EncodedCommand ${b64}`);
  expect(r.decoded).toBe(true);
  expect(r.text).toContain('remove-item');
});

test('normalizePsCommand: undecodable -> decoded=false', () => {
  expect(normalizePsCommand('powershell -EncodedCommand @@@not-base64@@@').decoded).toBe(false);
});

test('isReadonlyPsCommand: accepts anchored read', () => {
  expect(isReadonlyPsCommand('Get-ChildItem -Name *')).toBe(true);
});

test('isReadonlyPsCommand: rejects destructive tail', () => {
  expect(isReadonlyPsCommand('Get-ChildItem | Remove-Item')).toBe(false);
});

test('matchedDestructiveCategory: safe -> null', () => {
  expect(matchedDestructiveCategory('Get-Process')).toBe(null);
});
