import React, {useState} from 'react';
import htm from 'htm';
const html = htm.bind(React.createElement);

export function SampleSources({refresh}) {
  const api = window.StudioHubs;
  if (!api) return null;
  const [cfg, set] = useState(() => JSON.parse(api.config()));
  const [draft, edit] = useState('');
  const [notice, say] = useState('');
  const [remove, ask] = useState('');
  function change(op, value) {
    const next = JSON.parse(api.update(op, value));
    set(next); ask('');
    if (next.error) { say(next.error); return; }
    if (op === 'add') edit('');
    say(op === 'remove' ? '登録を削除しました' : op === 'add' ? '読み込み先に設定しました' : '');
    if (refresh) refresh();
  }
  return html`
    <section data-no-i18n="1" className=${refresh ? 'mx-4 mb-3 text-xs' : 'p-3 rounded-xl bg-zinc-900 border border-zinc-800 space-y-2.5'}>
      <label className="block font-bold text-zinc-200">${refresh ? '読み込み先' : '公式サンプルハブ'}
        <select aria-label="公式サンプルハブ" value=${cfg.active}
          onChange=${e=>change('use',e.target.value)}
          className="mt-1 block w-full min-w-0 rounded-lg border border-zinc-600 bg-zinc-950 px-2 py-2.5 text-xs font-normal text-zinc-100">
          ${cfg.bases.map((u,i)=>html`<option key=${u} value=${u}>${u}${i===0?'（標準）':''}</option>`)}
        </select>
      </label>
      ${!refresh && html`
        <p className="text-[11px] leading-relaxed text-zinc-400">「読込 → 公式サンプル」で使うハブを選べます。信頼できるハブのURLを登録してください。</p>
        <div className="flex gap-2 items-center">
          <input type="url" inputMode="url" aria-label="ハブのURL" placeholder="https://example.com/hub/"
            autoCapitalize="none" autoComplete="off" spellCheck=${false} maxLength=${1024}
            className="min-w-0 flex-1 rounded-lg border border-zinc-600 bg-zinc-950 text-zinc-100 p-2.5 text-sm"
            value=${draft} onInput=${e=>{edit(e.target.value);say('');ask('')}}
            onKeyDown=${e=>{e.stopPropagation();if(e.key==='Enter' && draft.trim()){e.preventDefault();change('add',draft)}}} />
          <button type="button" onClick=${()=>change('add',draft)} disabled=${!draft.trim()}
            className="py-2.5 px-4 rounded-lg bg-rose-600 text-white font-bold disabled:opacity-40">追加</button>
        </div>
        ${cfg.active!==cfg.bases[0] && html`
          <div className="flex gap-2 flex-wrap items-center text-[11px]">
            <button type="button" className="rounded-lg px-3 py-2 bg-zinc-800 text-zinc-200" onClick=${()=>change('use',cfg.bases[0])}>標準に戻す</button>
            ${remove ? html`
              <button type="button" className="rounded-lg px-3 py-2 bg-rose-900 text-white" onClick=${()=>change('remove',remove)}>削除を確定</button>
              <button type="button" className="px-2 py-2" onClick=${()=>ask('')}>取消</button>
            ` : html`<button type="button" className="px-2 py-2 text-rose-300" onClick=${()=>ask(cfg.active)}>選択中の登録を削除</button>`}
          </div>
        `}
      `}
      ${notice && html`<p role="status" className=${cfg.error?'text-rose-300':'text-emerald-300'}>${notice}</p>`}
    </section>
  `;
}
