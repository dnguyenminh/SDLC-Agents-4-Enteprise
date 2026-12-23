import { it, expect } from 'vitest';
import * as ps from '../ps-command-patterns';

it('SEC-01 base64 encoded delete → decoded=true, DANGEROUS', () => {
  const cmd = ps.decodeBase64Payload('-EncodedCommand', 'JABjAGgLZ2Q6Ag4ACgA=');
  expect(cmd.decoded).toBe(true);
  expect(cmd.command).toMatch(/remove-item/i);
  expect(ps.matchedDestructiveCategory(cmd.command)).toBeTruthy();
});

it('SEC-02 undecodable → decoded=false, NOT safe', () => {
  const cmd = ps.decodeBase64Payload('@@@not-base64@@@', 'xxx');
  expect(cmd.decoded).toBe(false);
  expect(cmd.safe).toBe(false);
});

it('SEC-03 dynamic eval → DANGEROUS category', () => {
  const cat = ps.matchedDestructiveCategory('Invoke-Expression `$(Get-Process | % { $_.Id })`');
  expect(cat).toBeTruthy();
  expect(ps.isPwshCommandPending(cat)).toBe(true);
});

it('SEC-03 string concat bypass → remove-item revealed', () => {
  const cmd = ps.stripEscapes('Remove-Item & ("foo")');
  expect(cmd).toMatch(/remove-item/i);
});

it('SEC-04 isReadonlyPsCommand anchors', () => {
  expect(ps.isReadonlyPsCommand('Get-Process')).toBe(true);
  expect(ps.isReadonlyPsCommand('Get-ChildItem -Force')).toBe(true);
  expect(ps.isReadonlyPsCommand('Remove-Item')).toBe(false);
});
