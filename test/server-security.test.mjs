import test from 'node:test';
import assert from 'node:assert/strict';
import { isAllowedLocalRequest } from '../request-security.mjs';

const request = (host, origin) => ({ headers: { host, ...(origin === undefined ? {} : { origin }) } });

test('accepts only same-origin loopback browser requests and local clients without Origin', () => {
  assert.equal(isAllowedLocalRequest(request('127.0.0.1:4174', 'http://127.0.0.1:4174'), 4174), true);
  assert.equal(isAllowedLocalRequest(request('localhost:4174', 'http://localhost:4174'), 4174), true);
  assert.equal(isAllowedLocalRequest(request('127.0.0.1:4174'), 4174), true);
});

test('rejects cross-site, opaque, malformed and mismatched-host requests', () => {
  assert.equal(isAllowedLocalRequest(request('127.0.0.1:4174', 'https://attacker.example'), 4174), false);
  assert.equal(isAllowedLocalRequest(request('127.0.0.1:4174', 'null'), 4174), false);
  assert.equal(isAllowedLocalRequest(request('127.0.0.1:4174', 'http://localhost:4174'), 4174), false);
  assert.equal(isAllowedLocalRequest(request('attacker.example', 'http://attacker.example'), 4174), false);
  assert.equal(isAllowedLocalRequest(request('127.0.0.1:4174', 'http://127.0.0.1:4174/evil'), 4174), false);
  assert.equal(isAllowedLocalRequest(request('127.0.0.1:9999', 'http://127.0.0.1:9999'), 4174), false);
});
