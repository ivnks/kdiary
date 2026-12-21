// «Сообщить о проблеме»: пользователь видит весь отчёт и сам решает, куда его отдать
import { html, $ } from '../lib/dom.js';
import { icon } from '../lib/icons.js';
import { openModal } from '../lib/modal.js';
import { toast } from '../lib/ui.js';
import { t as tr } from '../lib/i18n.js';

const ISSUES = 'https://github.com/ivnks/kdiary/issues/new';

export async function openReport() {
  const info = await window.kd.reportInfo();
  const m = openModal(html`
    <h2>Сообщить о проблеме</h2>
    <p class="faint">Опишите, что случилось и после какого нажатия. Ниже весь отчёт: имени, школы, оценок и писем в нём нет.</p>
    <textarea class="field rp-text" maxlength="1500" placeholder="Что случилось?" aria-label="Что случилось?"></textarea>
    <pre class="rp-info selectable" tabindex="0">${info}</pre>
    <p class="faint rp-note">${icon('info', 'sm')}<span>На GitHub нужен аккаунт, и обращение видно всем, поэтому не пишите там имя и логин. Без аккаунта скопируйте отчёт и отправьте тому, кто дал вам kDiary.</span></p>
    <div class="share-btns"><button class="btn ghost" data-copy>Скопировать отчёт</button><button class="btn accent" data-git>${icon('external', 'sm')}Открыть GitHub</button></div>`, { cls: 'report', label: tr('Сообщить о проблеме') });
  const text = $('.rp-text', m.el);
  text.focus();
  const copy = () => window.kd.copyText(`${text.value.trim()}\n\n\`\`\`\n${info}\n\`\`\``.trim());
  $('[data-copy]', m.el).onclick = async () => { await copy(); toast('Отчёт скопирован', 'ok'); };
  // Windows не открывает ссылки длиннее 2081 знака, поэтому сам отчёт передаётся через буфер обмена
  $('[data-git]', m.el).onclick = async () => {
    await copy();
    const title = text.value.trim().split('\n')[0].slice(0, 80);
    window.kd.openExternal(`${ISSUES}?${new URLSearchParams({ title, body: tr('Вставьте отчёт сюда: Ctrl+V') })}`);
    toast('Отчёт скопирован: вставьте его на открывшейся странице', 'ok', 6000);
  };
}
