// Visão do painel: 'betwin' = só a parte real da BetWin (clientes com parceria entram só com a sua fatia); 'geral' = valores cheios.
let DASH_VIEW = (()=>{ try{ return localStorage.getItem('betwin_dash_view')==='geral' ? 'geral' : 'betwin'; }catch(e){ return 'betwin'; } })();
function setDashView(v){ DASH_VIEW = v==='geral' ? 'geral' : 'betwin'; try{ localStorage.setItem('betwin_dash_view', DASH_VIEW); }catch(e){} render(); }
function countBadges(tickets){
  let green=0, red=0, pending=0, voidCount=0;
  tickets.forEach(t=>{
    const r = ticketResult(t);
    if(r==='green') green++;
    else if(r==='red') red++;
    else if(r==='pending') pending++;
    else if(r==='void') voidCount++;
  });
  let html='';
  if(green) html += `<span class="chip chip-green" style="margin-right:4px">✓ ${green}</span>`;
  if(red) html += `<span class="chip chip-red" style="margin-right:4px">✗ ${red}</span>`;
  if(pending) html += `<span class="chip chip-pending" style="margin-right:4px">⏱ ${pending}</span>`;
  if(voidCount) html += `<span class="chip chip-void" style="margin-right:4px">⊘ ${voidCount}</span>`;
  return html || '—';
}

function renderDashboardTab(){
  const weeks = allWeeksSorted();
  if(weeks.length===0) return '<div class="card"><div class="empty-cta"><span>Ainda não há apostas. Assim que você lançar a primeira, os totais da semana aparecem aqui.</span><button class="btn-primary" onclick="ADMIN_TAB=\'apostas\';startNewTicket()">+ Lançar a primeira aposta</button></div></div>';
  if(!DASH_WEEK) DASH_WEEK = weeks[0];

  const rows = STATE.clients.map(cl=>{
    const tickets = STATE.tickets.filter(t=>t.clientId===cl.id && ticketWeek(t)===DASH_WEEK);
    if(tickets.length===0) return null;
    const volume = tickets.reduce((s,t)=>s+t.stake,0);
    const resultado = tickets.reduce((s,t)=>s+ticketProfit(t),0);
    const descontoPct = getWeekDiscount(cl, DASH_WEEK);
    const desconto = computeDescontoAmount(cl, resultado, DASH_WEEK);
    const activeCommissioners = getActiveCommissionersForWeek(cl.id, DASH_WEEK);
    const comissao = activeCommissioners.reduce((s,a)=>s+computeCommissionAmount(cl.id, a.percent, DASH_WEEK),0);
    // Parceria: positivo = você paga ao parceiro (cliente perdeu), negativo = parceiro paga a você (cliente ganhou).
    const parceria = getActivePartnersForWeek(cl.id, DASH_WEEK).reduce((s,a)=>s+computePartnerShare(cl.id, a, DASH_WEEK),0);
    const liquido = applyDescontoSign(cl, resultado, desconto) - comissao + parceria;
    const perf = volume>0 ? (resultado/volume*100) : 0;
    // fatia do parceiro no resultado do cliente (0 a 1): a BetWin fica com o resto
    const X = applyDescontoSign(cl, resultado, desconto);
    const partPct = getActivePartnersForWeek(cl.id, DASH_WEEK).reduce((s,a)=>s+a.percent,0);
    const rawEff = Math.abs(X)>=0.005 ? parceria/(-X) : 0;
    // fatia fora de 0–100% = parceria que não bate com o resultado da semana (ex.: cliente de repasse/descarga): não escala, só avisa
    const estranha = Math.abs(parceria)>=0.005 && (rawEff<-0.0005 || rawEff>1.0005);
    const eff = estranha ? 0 : rawEff;
    return {id:cl.id, name:cl.name, code:cl.code, tickets, volume, resultado, desconto, descontoPct, comissao, parceria, liquido, perf, eff, partPct, estranha};
  }).filter(Boolean).map(r=> (DASH_VIEW==='betwin' && Math.abs(r.eff)>=0.0005)
      ? {...r, volume:r.volume*(1-r.eff), resultado:r.resultado*(1-r.eff), desconto:r.desconto*(1-r.eff), parceria:0, real:true}
      : (DASH_VIEW==='betwin' ? {...r, parceria:0} : r)
  ).sort((a,b)=>a.resultado-b.resultado);
  const V = DASH_VIEW==='betwin';

  const totalVolume = rows.reduce((s,r)=>s+r.volume,0);
  const totalResultado = rows.reduce((s,r)=>s+r.resultado,0);
  const totalDesconto = rows.reduce((s,r)=>s+r.desconto,0);
  const totalComissao = rows.reduce((s,r)=>s+r.comissao,0);
  const totalParceria = rows.reduce((s,r)=>s+r.parceria,0);
  const totalLiquido = rows.reduce((s,r)=>s+r.liquido,0);
  const allTickets = rows.flatMap(r=>r.tickets);

  const resumoResultado = -totalResultado;
  const resumoLiquido = -totalLiquido;
  const resumoParceria = -totalParceria; // perspectiva sua: negativo = você paga ao parceiro

  // ---- helpers só de apresentação ----
  const MESES = ['JAN','FEV','MAR','ABR','MAI','JUN','JUL','AGO','SET','OUT','NOV','DEZ'];
  const fmtDM = ds => `${ds.slice(8,10)}/${ds.slice(5,7)}`;
  const fmtLong = ds => `${ds.slice(8,10)} ${MESES[parseInt(ds.slice(5,7),10)-1]} ${ds.slice(0,4)}`;
  const weekEnd = shiftWeek(DASH_WEEK, 6);
  const weekNum = isoWeekNum(DASH_WEEK);
  // zero fica discreto; negativo vermelho; positivo verde
  const cls = v => Math.abs(v)<0.005 ? 'v-zero' : (v>0 ? 'profit-pos' : 'profit-neg');
  const num = v => fmtNum(Math.abs(v)<0.005 ? 0 : v);
  const pct = v => fmtNum(Math.abs(v)<0.005 ? 0 : v)+'%';
  const ICO_CHART = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>';
  const ICO_USERS = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.3c2 .8 3.5 2.6 3.5 5.7"/></svg>';
  const ICO_CAL = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>';
  const ICO_EXT = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>';
  const ICO_RECEIPT = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/></svg>';
  const ICO_PDF = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M12 11v6M9.5 14.5 12 17l2.5-2.5"/></svg>';
  const ICO_PREV = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m15 6-6 6 6 6"/></svg>';
  const ICO_NEXT = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 6 6 6-6 6"/></svg>';

  const baseUrl = window.location.href.split('#')[0];
  // destaques da semana (perspectiva sua; rows já está ordenado do cliente que mais perdeu p/ o que mais ganhou)
  const abertos = allTickets.filter(t=>ticketResult(t)==='pending');
  const abertoQtd = abertos.length;
  const abertoValor = abertos.reduce((sm,t)=>sm+t.stake,0);
  const melhor = rows.length && rows[0].resultado<0 ? rows[0] : null;
  const pior = rows.length && rows[rows.length-1].resultado>0 ? rows[rows.length-1] : null;
  const resRow = (label, valueHtml, extra) => `<div class="rs-row ${extra||''}"><span class="rs-l">${label}</span><span class="rs-v">${valueHtml}</span></div>`;

  return `
    <div class="dash-top">
      <div class="card dash-week">
        <div class="dash-card-title"><span class="dct-l">${ICO_CAL}<span>Semana</span></span><button class="btn-ghost btn-sm wk-today" onclick="DASH_WEEK=mondayOf(todaySP());render()">Semana atual</button></div>
        <div class="wk-nav">
          <button class="wk-btn" onclick="changeDashWeek(-1)" aria-label="Semana anterior">${ICO_PREV}</button>
          <div class="wk-mid">
            <span class="wk-kicker">SEMANA</span>
            <span class="wk-num"><small>#</small>${weekNum}</span>
            <span class="wk-range">${fmtLong(DASH_WEEK)} — ${fmtLong(weekEnd)}</span>
          </div>
          <button class="wk-btn" onclick="changeDashWeek(1)" aria-label="Próxima semana">${ICO_NEXT}</button>
        </div>
        <div class="kpi-grid">
          <div class="kpi"><span class="k-l">Clientes na semana</span><b class="k-v">${rows.length}</b><span class="k-s">${allTickets.length} apostas</span></div>
          <div class="kpi"><span class="k-l">Em aberto</span><b class="k-v">${fmtNum(abertoValor)}</b><span class="k-s">${abertoQtd} pendentes</span></div>
          <div class="kpi"><span class="k-l">Performance</span><b class="k-v ${cls(resumoResultado)}">${pct(totalVolume>0 ? (resumoResultado/totalVolume)*100 : 0)}</b><span class="k-s">resultado / volume</span></div>
          <div class="kpi"><span class="k-l">Maior ganho</span><b class="k-v profit-pos">${melhor ? num(-melhor.resultado) : '—'}</b><span class="k-s">${melhor ? melhor.name : 'nenhum cliente'}</span></div>
          <div class="kpi"><span class="k-l">Maior perda</span><b class="k-v profit-neg">${pior ? num(-pior.resultado) : '—'}</b><span class="k-s">${pior ? pior.name : 'nenhum cliente'}</span></div>
          <div class="kpi"><span class="k-l">Aposta média</span><b class="k-v">${fmtNum(allTickets.length ? totalVolume/allTickets.length : 0)}</b><span class="k-s">volume / apostas</span></div>
        </div>
      </div>

      <div class="card rs-card">
        <div class="rs-title">${ICO_CHART}<span class="rs-tt">${V?'BetWin':'Geral'}</span></div>
        ${resRow('Apostas', `<b>${allTickets.length}</b> ${countBadges(allTickets)}`)}
        ${resRow('Volume', `<b>${fmtNum(totalVolume)}</b>`)}
        ${resRow('Resultado', `<b class="${cls(resumoResultado)}">${num(resumoResultado)}</b>`)}
        ${resRow('Desconto', `<b class="${totalDesconto>0?'profit-neg':'v-zero'}">${num(-totalDesconto)}</b>`)}
        ${resRow('Comissão', `<b class="${totalComissao>0?'profit-neg':'v-zero'}">${num(-totalComissao)}</b>`)}
        ${(!V && Math.abs(totalParceria)>=0.005) ? resRow('Parceria', `<b class="${cls(resumoParceria)}">${num(resumoParceria)}</b>`) : ''}
        ${resRow('Líquido', `<b class="${cls(resumoLiquido)}">${num(resumoLiquido)}</b>`, 'rs-total')}
      </div>
    </div>

    <div class="card tbl-card">
      <div class="tbl-tabs" style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap"><div class="tbl-tab">${ICO_USERS}<span>Clientes (${rows.length})</span></div>
        <div style="display:flex;gap:6px;padding:6px 12px">
          <button class="btn-ghost btn-sm" style="${V?'border-color:var(--gold);color:var(--gold);font-weight:700':''}" onclick="setDashView('betwin')" title="Só a parte real da BetWin (clientes com parceria entram só com a sua fatia)">Visão BetWin</button>
          <button class="btn-ghost btn-sm" style="${!V?'border-color:var(--gold);color:var(--gold);font-weight:700':''}" onclick="setDashView('geral')" title="Valores cheios, sem separar a parte do parceiro">Visão geral</button>
        </div></div>
      ${rows.length===0 ? '<div class="empty">Nenhuma aposta nessa semana.</div>' : `
      <div class="tbl-note">${V ? 'Visão BetWin: nos clientes com parceria (🤝) aparece só a sua parte — volume, resultado e desconto já sem a fatia do parceiro. ' : 'Visão geral: valores cheios, parceria separada na coluna. '}Resultado negativo = o cliente perdeu (a banca ganha). O quadro ao lado mostra o mesmo valor do seu lado (verde = lucro seu).</div>
      <div class="tbl-scroll">
      <table class="dash-table">
        <thead><tr><th>Cliente</th><th>Apostas</th><th>Volume</th><th>Resultado</th><th>Desconto</th><th>Comissão</th>${V?'':'<th>Parceria</th>'}<th>Perf.</th><th>Líquido</th></tr></thead>
        <tbody>
        ${rows.map(r=>`
          <tr>
            <td class="left"><div class="cl-cell"><a class="cl-name cl-link" href="javascript:void(0)" onclick="openClientFromDashboard('${r.id}')" title="Abrir a página do cliente">${r.name}</a>${(V && r.estranha) ? `<span class="chip" title="A parceria desse cliente não bate com o resultado da semana — aparece o valor cheio. Abra o cliente e confira/apague a parceria (✎)." style="margin-left:6px;font-size:10px;color:var(--gold)">⚠ conferir parceria</span>` : ''}${(V && r.real) ? `<span class="chip" title="Parceria: aqui aparece só a sua parte" style="margin-left:6px;font-size:10px">🤝 sua parte ${fmtNum((1-r.eff)*100)}%</span>` : ''}<a class="ic-act" href="${baseUrl}#cliente=${r.code}" target="_blank" title="Abrir relatório do cliente">${ICO_EXT}</a><button class="ic-act" onclick="gerarFechamento('${r.id}')" title="Gerar imagem de fechamento">${ICO_RECEIPT}</button><button class="ic-act" onclick="gerarFechamentoPDF('${r.id}')" title="Baixar fechamento em PDF (com os jogos da semana)">${ICO_PDF}</button></div></td>
            <td>${countBadges(r.tickets)}</td>
            <td class="num strong">${fmtNum(r.volume)}</td>
            <td class="num ${cls(r.resultado)}">${num(r.resultado)}</td>
            <td class="num">${r.desconto>0 ? `<div class="dsc"><b>${fmtNum(r.desconto)}</b><small>${r.descontoPct||0}%</small></div>` : '<span class="v-zero">0,00</span>'}</td>
            <td class="num">${r.comissao>0 ? `<b class="cm">${fmtNum(r.comissao)}</b>` : '<span class="v-zero">0,00</span>'}</td>
            ${V?'':`<td class="num ${Math.abs(r.parceria)>=0.005?(r.parceria>0?'profit-neg':'profit-pos'):'v-zero'}">${num(-r.parceria)}</td>`}
            <td class="num perf">${pct(r.perf)}</td>
            <td class="num ${cls(r.liquido)}">${num(r.liquido)}</td>
          </tr>
        `).join('')}
        <tr class="total">
          <td class="left">Total</td>
          <td>${countBadges(allTickets)}</td>
          <td class="num strong">${fmtNum(totalVolume)}</td>
          <td class="num ${cls(totalResultado)}">${num(totalResultado)}</td>
          <td class="num">${totalDesconto>0 ? fmtNum(totalDesconto) : '<span class="v-zero">0,00</span>'}</td>
          <td class="num">${totalComissao>0 ? `<b class="cm">${fmtNum(totalComissao)}</b>` : '<span class="v-zero">0,00</span>'}</td>
          ${V?'':`<td class="num ${Math.abs(totalParceria)>=0.005?(totalParceria>0?'profit-neg':'profit-pos'):'v-zero'}">${num(-totalParceria)}</td>`}
          <td class="num perf">${pct(totalVolume>0 ? (totalResultado/totalVolume)*100 : 0)}</td>
          <td class="num ${cls(totalLiquido)}">${num(totalLiquido)}</td>
        </tr>
        </tbody>
      </table>
      </div>
      `}
    </div>
  `;
}

// Número da semana ISO (só para exibir "#42" no seletor de semana).
function isoWeekNum(ds){
  const d = new Date(ds+'T00:00:00Z');
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate()+4-day);
  const y0 = new Date(Date.UTC(d.getUTCFullYear(),0,1));
  return Math.ceil(((d-y0)/864e5+1)/7);
}

// ---------- FINANCEIRO ----------
