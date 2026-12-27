import * as ps from './.tmp-ps-logic.mjs';

let pass = 0, fail = 0;
const check = (name, cond) => { if (cond) { pass++; console.log('PASS', name); } else { fail++; console.log('FAIL', name); } };
const eq = (name, a, b) => check(name + ` (${a}==${b})`, a === b);

// SEC-01 base64 encoded delete → decoded=true, DANGEROUS
const c1 = ps.decodeBase64Payload('-EncodedCommand', 'JABjAGgLZ2Q6Ag4ACgA=');
check('SEC-01 decoded=true', c1.decoded === true);
check('SEC-01 command reveals remove-item', /remove-item/i.test(c1.command));
check('SEC-01 dangerous category', !!ps.matchedDestructiveCategory(c1.command));

// SEC-02 undecodable → decoded=false, NOT safe
const c2 = ps.decodeBase64Payload('@@@not-base64@@@', 'xxx');
eq('SEC-02 decoded=false', c2.decoded, false);
eq('SEC-02 safe=false', c2.safe, false);

// SEC-03 dynamic eval
const cat3 = ps.matchedDestructiveCategory('Invoke-Expression `$(Get-Process | % { $_.Id })`');
check('SEC-03 dynamic eval dangerous', !!cat3);

// SEC-03 string concat bypass
const concat = ps.stripEscapes('Remove-Item & ("foo")');
check('SEC-03 concat reveals remove-item', /remove-item/i.test(concat));

// SEC-04 isReadonlyPsCommand anchors
eq('SEC-04 Get-Process readonly', ps.isReadonlyPsCommand('Get-Process'), true);
eq('SEC-04 Get-ChildItem readonly', ps.isReadonlyPsCommand('Get-ChildItem -Force'), true);
eq('SEC-04 Remove-Item not readonly', ps.isReadonlyPsCommand('Remove-Item'), false);

console.log(`\n==== LOGIC RESULT: pass=${pass} fail=${fail} ====`);
process.exit(fail === 0 ? 0 : 1);
