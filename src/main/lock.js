'use strict';
// PIN-код на вход в программу. Хранится только соль и хеш (scrypt). После пяти ошибок подряд нужно ждать,
// и счётчик переживает перезапуск. Чистая логика без Electron (тест: test/app.test.js).
const crypto = require('crypto');

const VALID = /^\d{4,8}$/;
const FREE = 5, WAIT = 30e3, WAIT_MAX = 15 * 60e3;
const hash = (pin, salt) => crypto.scryptSync(pin, Buffer.from(salt, 'hex'), 32).toString('hex');

class Lock {
  // file: { load() → объект | null, save(объект | null) → удалось ли }
  constructor(file) { this.file = file; this.s = null; this.loaded = false; }
  get state() { if (!this.loaded) { this.s = this.file.load(); this.loaded = true; } return this.s; }
  _save(s) { this.s = s; this.loaded = true; return this.file.save(s) !== false; }

  has() { return !!this.state; }
  length() { return this.state ? this.state.len : 0; }
  wait(now = Date.now()) { return this.state ? Math.max(0, Math.min(WAIT_MAX, (this.state.until || 0) - now)) : 0; }

  set(pin) {
    if (!VALID.test(pin)) return false;
    const salt = crypto.randomBytes(16).toString('hex');
    if (this._save({ salt, hash: hash(pin, salt), len: pin.length, fails: 0, until: 0 })) return true;
    this._save(null);
    return false;
  }
  clear() { this._save(null); }

  // → { ok } или { ok: false, wait: мс до следующей попытки }
  check(pin, now = Date.now()) {
    const s = this.state;
    if (!s) return { ok: true };
    if (this.wait(now)) return { ok: false, wait: this.wait(now) };
    const ok = VALID.test(pin) && crypto.timingSafeEqual(Buffer.from(hash(pin, s.salt), 'hex'), Buffer.from(s.hash, 'hex'));
    if (ok) { if (s.fails) this._save({ ...s, fails: 0, until: 0 }); return { ok: true }; }
    const fails = s.fails + 1, pause = fails < FREE ? 0 : Math.min(WAIT_MAX, WAIT * 2 ** (fails - FREE));
    this._save({ ...s, fails, until: pause ? now + pause : 0 });
    return { ok: false, wait: pause };
  }
}

module.exports = { Lock };
