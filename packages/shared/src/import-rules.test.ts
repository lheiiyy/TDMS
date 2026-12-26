import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as r from './import-rules.js';

const eq = (a: unknown, b: unknown) => assert.deepStrictEqual(a, b);

describe('import rules: transitions', () => {
  it('follows WF-009 and ends at recorded or rejected', () => {
    assert.ok(r.canTransition('uploaded', 'validated'));
    assert.ok(r.canTransition('validated', 'validated'));
    assert.ok(r.canTransition('validated', 'submitted'));
    assert.ok(r.canTransition('submitted', 'verified'));
    assert.ok(r.canTransition('verified', 'recorded'));
    assert.ok(r.canTransition('submitted', 'rejected'));
    assert.ok(!r.canTransition('uploaded', 'submitted'));
    assert.ok(!r.canTransition('validated', 'recorded'));
    assert.ok(!r.canTransition('recorded', 'rejected'));
    assert.ok(!r.canTransition('rejected', 'validated'));
  });
  it('lets rows change only before submit', () => {
    assert.ok(r.isEditable('uploaded') && r.isEditable('validated'));
    assert.ok(!r.isEditable('submitted') && !r.isEditable('recorded'));
  });
});

describe('import rules: CSV parser', () => {
  const ok = (t: string) => {
    const x = r.parseCsv(t);
    assert.ok(x.ok, JSON.stringify(x));
    return x.value;
  };
  const bad = (t: string) => {
    const x = r.parseCsv(t);
    assert.ok(!x.ok);
    return x;
  };
  it('reads a plain file with LF, CRLF, BOM and no final newline', () => {
    eq(ok('a,b\n1,2\n3,4').rows, [
      { a: '1', b: '2' },
      { a: '3', b: '4' },
    ]);
    eq(ok('a,b\r\n1,2\r\n').rows, [{ a: '1', b: '2' }]);
    eq(ok('\uFEFFa,b\n1,2\n').header, ['a', 'b']);
  });
  it('keeps empty cells, quotes, commas and line breaks inside quotes', () => {
    eq(ok('a,b,c\n,"x,y","say ""hi"""\n').rows, [{ a: '', b: 'x,y', c: 'say "hi"' }]);
    eq(ok('a,b\n"l1\nl2",z\n').rows, [{ a: 'l1\nl2', b: 'z' }]);
  });
  it('skips blank lines and does not trim cells', () => {
    eq(ok('a\n\n x \n\n').rows, [{ a: ' x ' }]);
  });
  it('refuses empty, header only, bad encoding and bad shape', () => {
    assert.equal(bad('').code, 'EMPTY');
    assert.equal(bad('a,b\n').code, 'EMPTY');
    assert.equal(bad('a,b\n1,\uFFFD\n').code, 'ENCODING');
    assert.equal(bad('a,b\n1,\u0000\n').code, 'ENCODING');
    assert.equal(bad('a,b\n1\n').code, 'FORMAT');
    assert.equal(bad('a,b\n1,2,3\n').code, 'FORMAT');
    assert.equal(bad('a,a\n1,2\n').code, 'FORMAT');
    assert.equal(bad('a,\n1,2\n').code, 'FORMAT');
    assert.equal(bad('a,b\n"1,2\n').code, 'FORMAT');
    assert.equal(bad('a,b\n1"x,2\n').code, 'FORMAT');
    assert.equal(bad('a,b\n"1"x,2\n').code, 'FORMAT');
  });
  it('reports the line of a ragged row', () => {
    const x = bad('a,b\n1,2\n3\n');
    assert.equal(x.ok === false && x.line, 3);
  });
  it('caps rows and cell length (L4)', () => {
    const many = 'a\n' + 'x\n'.repeat(r.MAX_ROWS + 1);
    assert.equal(bad(many).code, 'TOO_MANY_ROWS');
    assert.equal(ok('a\n' + 'x\n'.repeat(r.MAX_ROWS)).rows.length, r.MAX_ROWS);
    assert.equal(bad('a\n' + 'y'.repeat(r.MAX_CELL + 1) + '\n').code, 'TOO_LONG');
  });
});

describe('import rules: legacy_ref and row status', () => {
  it('makes a key from kind and trimmed reference', () => {
    assert.equal(r.legacyRefKey('history', ' SVMI-0007 '), 'history:SVMI-0007');
    assert.equal(r.legacyRefKey('history', '  '), null);
    assert.equal(r.legacyRefKey('history', 'a\u0001b'), null);
    assert.equal(r.legacyRefKey('history', 'x'.repeat(101)), null);
  });
  it('picks the row status', () => {
    assert.equal(r.rowStatusAfterValidation({ errors: [], alreadyImported: false }), 'valid');
    assert.equal(
      r.rowStatusAfterValidation({ errors: [], alreadyImported: true }),
      'already_imported',
    );
    assert.equal(
      r.rowStatusAfterValidation({
        errors: [{ field: 'a', code: 'REQUIRED' }],
        alreadyImported: true,
      }),
      'invalid',
    );
  });
  it('checks a row error shape', () => {
    assert.ok(r.isRowError({ field: 'name', code: 'REQUIRED' }));
    assert.ok(!r.isRowError({ field: 'name', code: 'bad code' }));
    assert.ok(!r.isRowError({ field: 'name', code: 'X', value: 'raw' }));
  });
  it('allows submit only when nothing is pending or invalid (RULE-091)', () => {
    const c = r.emptyCounts();
    assert.ok(!r.canSubmit(c));
    assert.ok(r.canSubmit({ ...c, valid: 2, skipped: 1, already_imported: 1 }));
    assert.ok(!r.canSubmit({ ...c, valid: 2, invalid: 1 }));
    assert.ok(!r.canSubmit({ ...c, valid: 2, pending: 1 }));
  });
});

describe('import rules: who may decide', () => {
  const who = (over: Partial<r.Decider> = {}): r.Decider => ({
    userId: 'USR-0002',
    roleCode: 'admin',
    execomOfficer: false,
    ...over,
  });
  it('needs a FLAG-001 holder who did not submit a trainee import (D037)', () => {
    const none = r.mayDecide('trainee', who(), 'USR-0001');
    assert.ok(!none.allowed && none.ruleId === null);
    assert.equal(r.mayDecide('trainee', who({ execomOfficer: true }), 'USR-0001').allowed, true);
    const own = r.mayDecide('trainee', who({ execomOfficer: true }), 'USR-0002');
    assert.ok(!own.allowed && own.ruleId === 'RULE-010');
  });
  it('never lets the uploader decide their own import', () => {
    const own = r.mayDecide('history', who(), null, 'USR-0002');
    assert.ok(!own.allowed && own.ruleId === 'RULE-010');
    const flag = r.mayDecide('trainee', who({ execomOfficer: true }), 'USR-0001', 'USR-0002');
    assert.ok(!flag.allowed && flag.ruleId === 'RULE-010');
    assert.equal(r.mayDecide('history', who(), null, 'USR-0001').allowed, true);
  });
  it('never lets the submitter decide a non-trainee import', () => {
    const own = r.mayDecide('history', who(), 'USR-0002');
    assert.ok(!own.allowed && own.ruleId === 'RULE-010');
  });
  it('refuses a __proto__ header', () => {
    assert.ok(!r.parseCsv('a,__proto__\n1,2\n').ok);
  });
  it('lets only an Admin use the tdd_team kind (FS-37); PERM-044 alone decides the others', () => {
    assert.equal(r.mayUseKind('tdd_team', 'admin'), true);
    for (const role of ['officer', 'supervisor', 'manager', 'senior', '']) {
      assert.equal(r.mayUseKind('tdd_team', role), false);
      assert.equal(r.mayUseKind('trainee', role), true);
      assert.equal(r.mayUseKind('store', role), true);
    }
  });
  it('leaves the other kinds to an Admin', () => {
    assert.equal(r.mayDecide('history', who(), 'USR-0001').allowed, true);
    assert.equal(
      r.mayDecide('history', who({ roleCode: 'supervisor' }), 'USR-0001').allowed,
      false,
    );
    assert.equal(
      r.mayDecide('history', who({ execomOfficer: true, roleCode: 'manager' }), null).allowed,
      false,
    );
  });
});

describe('import rules: bodies', () => {
  it('start', () => {
    eq(r.checkStartBody({ kind: 'history' }), { ok: true, value: { kind: 'history' } });
    assert.ok(!r.checkStartBody({ kind: 'nope' }).ok);
    assert.ok(!r.checkStartBody({}).ok);
    assert.ok(!r.checkStartBody({ kind: 'history', x: 1 }).ok);
    assert.ok(!r.checkStartBody(null).ok);
  });
  it('upload', () => {
    assert.ok(r.checkUploadBody({ file_name: 'a.csv', csv: 'a\n1\n' }).ok);
    assert.ok(!r.checkUploadBody({ file_name: 'a.csv', csv: '  ' }).ok);
    assert.ok(!r.checkUploadBody({ file_name: '', csv: 'a' }).ok);
    assert.ok(!r.checkUploadBody({ file_name: 'a.csv', csv: 5 }).ok);
  });
  it('version and reject', () => {
    assert.ok(r.checkVersionBody({ row_version: 1 }).ok);
    assert.ok(!r.checkVersionBody({}).ok);
    assert.ok(!r.checkVersionBody({ row_version: 0 }).ok);
    assert.ok(r.checkRejectBody({ row_version: 2, reason: 'wrong file' }).ok);
    assert.ok(!r.checkRejectBody({ row_version: 2 }).ok);
  });
  it('row patch', () => {
    assert.ok(r.checkRowPatchBody({ row_version: 1, decision: 'skip' }).ok);
    assert.ok(r.checkRowPatchBody({ row_version: 1, decision: 'accept' }).ok);
    assert.ok(r.checkRowPatchBody({ row_version: 1, decision: 'fix', values: { name: 'A' } }).ok);
    assert.ok(!r.checkRowPatchBody({ row_version: 1, decision: 'fix' }).ok);
    assert.ok(!r.checkRowPatchBody({ row_version: 1, decision: 'skip', values: { name: 'A' } }).ok);
    assert.ok(!r.checkRowPatchBody({ row_version: 1, decision: 'fix', values: { name: 1 } }).ok);
    assert.ok(!r.checkRowPatchBody({ row_version: 1, decision: 'drop' }).ok);
  });
  it('list queries', () => {
    assert.ok(r.checkListQuery({}).ok);
    assert.ok(!r.checkListQuery({ limit: '0' }).ok);
    eq(r.checkRowListQuery({ status: 'invalid', after: '10', limit: '20' }), {
      ok: true,
      value: { limit: 20, afterRowNo: 10, status: 'invalid' },
    });
    assert.ok(!r.checkRowListQuery({ limit: '201' }).ok);
    assert.ok(!r.checkRowListQuery({ status: 'nope' }).ok);
  });
});
