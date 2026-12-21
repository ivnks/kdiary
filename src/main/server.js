'use strict';
// Связь с сервером kDiary (server/Reports.cs): работает ли он, и безымянная статистика.
// Случайный номер живёт до закрытия программы и нигде не сохраняется, поэтому узнать по нему человека
// или связать два запуска нельзя. На диске лежит только отметка, что этот компьютер уже посчитан.
// Имя, школа, логин и данные дневника сюда не попадают.
const crypto = require('crypto');
const pkg = require('../../package.json');

// KDIARY_SERVER_URL нужен для проверки и действует только при запуске из исходников
function address(app = require('electron').app) {
  const dev = !!app && !app.isPackaged, u = (dev && process.env.KDIARY_SERVER_URL) || pkg.serverUrl || '';
  return /^https:\/\/[\w.-]+$/.test(u) || (dev && /^http:\/\/127\.0\.0\.1:\d+$/.test(u)) ? u : null;
}

const today = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// io: url, fetch, online(), stats(): включена ли статистика, info(), load(), save(), onChange(down)
class Server {
  constructor(io) { this.io = io; this.id = crypto.randomBytes(16).toString('hex'); this.launch = true; this.fails = 0; this.down = false; this.born = Date.now(); }

  // Первую минуту статистика не уходит: за это время её можно прочитать в «Что нового» и выключить
  async check(now = new Date(), quiet = 60e3) {
    if (!this.io.online()) { this.fails = 0; this.set(false); return; }   // нет интернета: сервер ни при чём
    const count = this.io.stats() && now - this.born >= quiet;
    const seen = this.io.load() || {}, day = today(now), first = !seen.counted, fresh = seen.day !== day;
    try {
      const o = { credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(15000) };
      if (count) Object.assign(o, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ s: this.id, ...this.io.info(), launch: this.launch, first, day: fresh }) });
      const r = await this.io.fetch(this.io.url + (count ? '/ping' : '/health'), o);
      const ok = r.ok && (await r.json()).ok === true;
      if (!ok && r.status !== 429) throw new Error('bad');
      if (ok && count) { this.launch = false; if (first || fresh) this.io.save({ counted: true, day }); }
      this.fails = 0; this.set(false);
    } catch { if (this.io.online() && ++this.fails >= 2) this.set(true); }   // один сбой ещё ничего не значит
  }
  set(v) { if (v !== this.down) { this.down = v; this.io.onChange(v); } }

  start(k = 1) {
    const loop = async () => { await this.check(new Date(), 60e3 * k); this.timer = setTimeout(loop, k * (this.fails === 1 ? 15e3 : this.down ? 60e3 : 2 * 60e3)); };
    this.timer = setTimeout(loop, k * 5e3);
    this.early = setTimeout(() => this.check(new Date(), 60e3 * k), k * 62e3);
  }
}

module.exports = { Server, address };
