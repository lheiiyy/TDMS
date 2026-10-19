'use strict';
// Env.propsPort() and Env.epochStore() (slice 1-004, D076 and D077). The Props port is read only. The epoch store reads and writes
// only keys that start with EPOCH_, holds whole numbers from 0, and never goes down.
const test = require('node:test');
const assert = require('node:assert/strict');
const Env = require('../../src/core/env');
const { register } = require('../platform/contract-runner');

// A Script Properties stand-in that has ONLY getProperty, setProperty and getKeys, and records the keys it is asked about.
function props(initial, only) {
  const data = new Map(Object.entries(initial || {}));
  const touched = [];
  const p = {
    data: data,
    touched: touched,
    getProperty(k) {
      touched.push(k);
      return data.has(k) ? data.get(k) : null;
    },
    setProperty(k, v) {
      touched.push(k);
      assert.equal(typeof v, 'string', 'Script Properties hold text');
      data.set(k, v);
    },
    getKeys: () => [...data.keys()],
  };
  if (only === 'read') delete p.setProperty;
  return p;
}

// ---- Props port (read only) ----
register('env props', require('../platform/contracts/props.contract'), (values) => ({ port: Env.propsPort(props(values, 'read')) }));

test('env props: the stand-in has no setProperty and the port still works, so the port cannot write', () => {
  const port = Env.propsPort(props({ ENV: 'dev' }, 'read'));
  assert.equal(port.get('ENV'), 'dev');
  assert.deepEqual(Object.keys(port).sort(), ['get', 'keys']);
});

// ---- Epoch store ----
register('env epochs', require('../platform/contracts/epochstore.contract'), () => {
  const p = props({ ENV: 'dev', DB_ID: 'x' });
  return { store: Env.epochStore(p), touched: p.touched, exactNames: true };
});

test('env epochs: reads and writes use the key EPOCH_<name>, and the written value is text of a whole number', () => {
  const p = props({});
  const s = Env.epochStore(p);
  assert.equal(s.bump('settings'), 1);
  assert.equal(p.data.get('EPOCH_settings'), '1');
  assert.equal(s.bump('settings'), 2);
  assert.equal(p.data.get('EPOCH_settings'), '2');
  assert.deepEqual([...p.data.keys()], ['EPOCH_settings']);
});

test('env epochs: other properties in the same store are never read, written or listed', () => {
  const p = props({ ENV: 'dev', DB_ID: 'secret', DRIVE_ROOT_ID: 'secret2' });
  const s = Env.epochStore(p);
  s.bump('perm');
  s.read('perm');
  assert.ok(p.touched.every((k) => k.startsWith('EPOCH_')));
  assert.equal(p.data.get('ENV'), 'dev');
  assert.equal(p.data.get('DB_ID'), 'secret');
});

test('env epochs: the store works with a properties object that has no getKeys or deleteProperty (it never uses them)', () => {
  const p = props({});
  delete p.getKeys;
  const s = Env.epochStore(p);
  assert.equal(s.bump('a'), 1);
});

test('env epochs: a stored value that is not a whole number from 0 is refused, for read and for bump', () => {
  for (const bad of ['abc', '-1', '1.5', '1e3', '01', ' 2', '2 ', '', 'NaN', 'Infinity', '9007199254740993', '0x10']) {
    const s = Env.epochStore(props({ EPOCH_x: bad }));
    assert.throws(() => s.read('x'), /epoch value/i, JSON.stringify(bad));
    assert.throws(() => s.bump('x'), /epoch value/i, JSON.stringify(bad));
  }
  assert.equal(Env.epochStore(props({ EPOCH_x: '0' })).read('x'), 0);
  assert.equal(Env.epochStore(props({ EPOCH_x: '41' })).read('x'), 41);
});

test('env epochs: a bad value is never overwritten with a lower one (bump refuses and leaves it)', () => {
  const p = props({ EPOCH_x: '-5' });
  assert.throws(() => Env.epochStore(p).bump('x'));
  assert.equal(p.data.get('EPOCH_x'), '-5');
});

test('env epochs: the value never goes down, even when another execution raised it between the read and the write', () => {
  const p = props({ EPOCH_x: '5' });
  const s = Env.epochStore(p);
  let first = true;
  const real = p.getProperty.bind(p);
  p.getProperty = (k) => {
    const v = real(k);
    if (first) {
      first = false;
      p.data.set(k, '9'); // another execution bumped after this read
    }
    return v;
  };
  const before = Number(p.data.get('EPOCH_x'));
  const got = s.bump('x');
  const after = Number(p.data.get('EPOCH_x'));
  assert.ok(after >= 9, 'the stored value is not lowered below what another execution wrote');
  assert.ok(got > before);
  assert.ok(got >= after || got === after);
});

test('env epochs: the largest safe whole number cannot be bumped further', () => {
  const p = props({ EPOCH_x: String(Number.MAX_SAFE_INTEGER) });
  assert.throws(() => Env.epochStore(p).bump('x'), /epoch value/i);
});

test('env epochs: a properties object must have the methods it needs', () => {
  assert.throws(() => Env.epochStore({}), /properties/i);
  assert.throws(() => Env.propsPort({}), /properties/i);
});

test('env: the existing reader still works', () => {
  assert.deepEqual(Env.read(props({ ENV: 'test', DB_ID: 'x' })), { env: 'test', dbId: 'x' });
});
