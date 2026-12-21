// Письма: входящие из e-klase (чтение). Написать или ответить — в официальном окне e-klase.
import { html, raw, mount, $, on } from '../lib/dom.js';
import { icon } from '../lib/icons.js';
import { empty, hydrate, skeletonRows, toast } from '../lib/ui.js';
import { sanitize } from '../lib/sanitize.js';
import { dm, withYear } from '../lib/i18n.js';
import { fmtMailDate, fmtSize, fmtTime, tr } from '../lib/format.js';

let el = null, ctx = null, selectedId = null, query = '', filter = 'all', refreshing = false;

export function render(root, c) { el = root; ctx = c; draw(); }
export function destroy() { el = null; }
export function update(c, why) { ctx = c; if (why === 'data' || why === 'status') draw(true); }

export function key(e) {
  if (e.target.closest('input')) { if (e.key === 'Escape') { e.target.blur(); } return; }
  if (e.key === '/' ) { e.preventDefault(); const s = $('#mailSearch', el); s && s.focus(); }
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'j' || e.key === 'k') {
    const list = visible();
    const i = list.findIndex(m => m.id === selectedId);
    const ni = Math.max(0, Math.min(list.length - 1, i + (e.key === 'ArrowDown' || e.key === 'j' ? 1 : -1)));
    if (list[ni]) { e.preventDefault(); selectedId = list[ni].id; draw(true); }
  }
}

function messages() { const s = ctx.state.snapshot; return (s && s.mail && s.mail.messages) || []; }
function visible() {
  const q = query.trim().toLowerCase();
  return messages().filter(m => (filter === 'all' || m.unread) && (!q || (m.subject + ' ' + m.from + ' ' + m.preview).toLowerCase().includes(q)));
}

function draw(keepScroll) {
  if (!el) return;
  const snap = ctx.state.snapshot || {};
  const mail = snap.mail || { available: false, messages: [] };
  const list = visible();
  if (!selectedId && list.length) selectedId = list[0].id;
  const sel = messages().find(m => m.id === selectedId) || null;
  const listScroll = keepScroll && $('.mail-list', el) ? $('.mail-list', el).scrollTop : 0;
  const focusSearch = document.activeElement && document.activeElement.id === 'mailSearch';
  const caret = focusSearch ? document.activeElement.selectionStart : 0;
  const loading = !snap.fetchedAt || (!mail.available && !snap.errors?.mail && !snap.demo);

  mount(el, html`
    <div class="banners">${ctx.banners()}</div>
    <div class="page-head">
      <div><h1>Письма</h1><div class="sub">${mail.available ? `${tr('Входящие')} · ${mail.total || mail.messages.length}${mail.unread ? tr(' · {0} непрочит.', mail.unread) : ''}` : tr('Входящие e-klase')}</div></div>
      <div class="grow"></div>
      ${!snap.demo ? html`<button class="btn ghost" data-compose>${icon('pen', 'sm')}Написать в e-klase</button>` : ''}
      <button class="btn quiet icon" data-mrefresh title="Обновить письма">${raw(String(icon('refresh')).replace('class="i ', `class="i ${refreshing ? 'spin ' : ''}`))}</button>
    </div>
    ${snap.errors && snap.errors.mail ? html`<div class="banner red" style="margin-bottom:12px">${icon('alert')}<div class="grow"><b>Письма не загрузились.</b> ${tr(snap.errors.mail)}</div></div>` : ''}
    <div class="mail card">
      <aside class="mail-side">
        <div class="mail-tools">
          <div class="search">${icon('search', 'sm')}<input id="mailSearch" type="search" placeholder="Поиск по теме и автору" value="${query}" autocomplete="off" spellcheck="false"><span class="kbd">/</span></div>
          <div class="mail-filter"><button class="${filter === 'all' ? 'on' : ''}" data-filter="all">Все</button><button class="${filter === 'unread' ? 'on' : ''}" data-filter="unread">Непрочитанные${mail.unread ? ` · ${mail.unread}` : ''}</button></div>
        </div>
        <div class="mail-list">${loading ? html`<div style="padding:12px">${skeletonRows(6, 58)}</div>` : list.length ? list.map((m, i) => html`
          <button class="mail-item ${m.id === selectedId ? 'on' : ''} ${m.unread ? 'unread' : ''}" data-mail="${m.id}" style="--i:${Math.min(i, 10)}">
            <div class="mi-top"><span class="mi-from truncate">${cleanName(m.from)}</span><span class="mi-date mono">${fmtMailDate(m.date)}</span></div>
            <div class="mi-subj truncate">${m.subject}</div>
            <div class="mi-prev">${m.preview}</div>
            ${m.attachments.length ? html`<span class="mi-clip">${icon('clip', 'sm')}</span>` : ''}
          </button>`) : empty({ picto: 'inbox', title: query ? tr('Ничего не найдено') : filter === 'unread' ? tr('Непрочитанных нет') : tr('Писем нет'), text: query ? tr('Попробуйте другой запрос.') : '' })}</div>
      </aside>
      <section class="mail-read">${sel ? reader(sel, snap) : loading ? html`<div style="padding:32px">${skeletonRows(5, 22)}</div>` : empty({ picto: 'inbox', title: tr('Выберите письмо'), text: tr('Его текст появится здесь.') })}</section>
    </div>`);

  hydrate(el);
  const ml = $('.mail-list', el); if (ml) ml.scrollTop = listScroll;
  const s = $('#mailSearch', el);
  if (focusSearch && s) { s.focus(); s.setSelectionRange(caret, caret); }
  s && s.addEventListener('input', () => { query = s.value; selectedId = null; draw(true); });

  on(el, 'click', '[data-mail]', (_e, b) => { selectedId = b.dataset.mail; draw(true); });
  on(el, 'click', '[data-filter]', (_e, b) => { filter = b.dataset.filter; selectedId = null; draw(); });
  on(el, 'click', '[data-compose]', () => window.kd.openOfficial('mail'));
  on(el, 'click', '[data-open-official]', () => window.kd.openOfficial('mail'));
  on(el, 'click', '[data-mrefresh]', async () => {
    if (refreshing) return;
    refreshing = true; draw(true);
    const r = await window.kd.refreshMail();
    refreshing = false;
    if (r.snapshot) ctx.setState({ snapshot: r.snapshot });
    if (!r.ok) toast(r.error || tr('Не удалось обновить письма'), 'err'); else toast(tr('Письма обновлены'), 'ok', 1800);
    draw(true);
  });
  on(el, 'click', '.mail-body a[data-href]', (e, a) => { e.preventDefault(); window.kd.openExternal(a.dataset.href); });
  on(el, 'click', '.mail-body a[data-eklase]', (e) => { e.preventDefault(); window.kd.openOfficial('mail'); });
}

const cleanName = n => String(n || '').replace(/\s*\((darbinieks|skolēns|vecāks)\)/i, '').trim() || 'e-klase';
const role = n => { const m = String(n || '').match(/\((darbinieks|skolēns|vecāks)\)/i); return m ? ({ darbinieks: tr('сотрудник школы'), 'skolēns': tr('ученик'), 'vecāks': tr('родитель') })[m[1].toLowerCase()] : ''; };

function reader(m, snap) {
  const d = new Date(m.date);
  const initials = cleanName(m.from).split(/\s+/).map(x => x[0]).slice(0, 2).join('').toUpperCase();
  return html`<article class="reader" data-id="${m.id}">
    <header class="rd-head">
      <h2 class="selectable">${m.subject}</h2>
      <div class="rd-from">
        <div class="avatar sm">${initials}</div>
        <div class="grow"><b>${cleanName(m.from)}</b>${role(m.from) ? html`<span class="faint"> · ${role(m.from)}</span>` : ''}${m.recipients.length ? html`<div class="faint rd-to truncate">кому: ${m.recipients.map(cleanName).join(', ')}</div>` : ''}</div>
        <span class="faint mono rd-date">${isNaN(d) ? '' : `${withYear(dm(d), d.getFullYear())}, ${fmtTime(m.date)}`}</span>
      </div>
    </header>
    <div class="mail-body rich selectable">${raw(sanitize(m.html))}</div>
    ${m.attachments.length ? html`<div class="rd-att"><span class="eyebrow">Вложения</span><div class="att-list">${m.attachments.map(a => html`<span class="att">${icon('clip', 'sm')}<span class="truncate">${a.name}</span>${a.size ? html`<span class="faint">${fmtSize(a.size)}</span>` : ''}</span>`)}</div></div>` : ''}
    ${!snap.demo ? html`<footer class="rd-foot"><button class="btn ghost" data-open-official>${icon('external', 'sm')}Ответить в e-klase</button><span class="faint">Ответы, вложения и отметка «прочитано» — в официальном окне e-klase.</span></footer>` : ''}
  </article>`;
}
