// ==================== ATIVIDADE DA EQUIPE ====================
// Registra QUEM fez O QUE (site e robô de WhatsApp) na tabela "atividades" e mostra a quantidade de trabalho por pessoa.
// Se a tabela ainda não existe (SQL não rodado), o registro é ignorado e a página avisa.
let ATV_PERIOD = 'hoje';          // hoje | ontem | semana | 7dias | mes
let ATV_ROWS = [], ATV_KEY = '', ATV_LOADING = false, ATV_ERR = '', ATV_PERSON = '';
let ATV_TABLE_OK = true;

const ATV_LABEL = {validou:'Validou (robô)', criou:'Criou', editou:'Editou', duplicou:'Duplicou', excluiu:'Excluiu', resultado:'Resultado', resultado_auto:'Resultado (busca)', conferiu:'Conferiu', cancelou:'Cancelou (robô)'};

// Chamado pelas outras telas. Nunca atrapalha o que a pessoa está fazendo: se der erro, só ignora.
function logAtividade(acao, ticket, detalhe){
  try{
    if(!ATV_TABLE_OK || typeof supabaseClient==='undefined') return;
    const uid = currentUserId();
    const meuPerfil = (STATE.profiles||[]).find(p=>p.id===uid);
    if(meuPerfil && meuPerfil.monitorar===false) return;                 // esta pessoa foi tirada do mapeamento
    const nome = (typeof authorName==='function' && authorName(uid)) || (currentUserEmail()||'').split('@')[0] || 'usuário';
    const row = {origem:'site', pessoa_id:uid, pessoa_nome:nome, acao,
      ticket_id: (ticket && ticket.id) || null, ticket_numero: (ticket && ticket.ticketNumber) || null,
      cliente: ticket ? apClientName(ticket) : null, detalhe: detalhe ? String(detalhe).slice(0,200) : null};
    Promise.resolve(supabaseClient.from('atividades').insert(row)).then(r=>{
      if(r && r.error && /does not exist|schema cache|relation/i.test(r.error.message||'')) ATV_TABLE_OK = false;
    }).catch(()=>{});
  }catch(e){ /* registro é opcional */ }
}

function atvRange(){
  const hoje = todaySP();
  let ini = hoje, fim = null;
  if(ATV_PERIOD==='ontem'){ ini = shiftWeek(hoje,-1); fim = hoje; }
  else if(ATV_PERIOD==='semana') ini = mondayOf(hoje);
  else if(ATV_PERIOD==='7dias') ini = shiftWeek(hoje,-6);
  else if(ATV_PERIOD==='mes') ini = hoje.slice(0,8)+'01';
  return {ini: ini+'T00:00:00-03:00', fim: fim ? fim+'T00:00:00-03:00' : null};
}
async function atvLoad(){
  const key = ATV_PERIOD;
  if(ATV_LOADING) return;
  ATV_LOADING = true; ATV_ERR = '';
  try{
    const {ini, fim} = atvRange();
    let all = [], from = 0;
    while(all.length < 10000){
      let q = supabaseClient.from('atividades').select('*').gte('created_at', ini).order('created_at',{ascending:false});
      if(fim) q = q.lt('created_at', fim);
      const {data, error} = await q.range(from, from+999);
      if(error){
        if(/does not exist|schema cache|relation/i.test(error.message||'')){ ATV_TABLE_OK = false; ATV_ERR = 'tabela'; } else ATV_ERR = error.message;
        all = []; break;
      }
      all = all.concat(data||[]);
      if(!data || data.length<1000) break;
      from += 1000;
    }
    ATV_ROWS = all; ATV_KEY = key;
  }catch(e){ ATV_ERR = e.message||String(e); }
  ATV_LOADING = false;
  render();
}
function atvSetPeriod(p){ ATV_PERIOD = p; ATV_KEY = ''; ATV_PERSON = ''; render(); }
function atvSetPerson(k){ ATV_PERSON = (ATV_PERSON===k) ? '' : k; render(); }

function atvNomeBot(r){
  const tail = String(r.telefone||'').replace(/\D/g,'').slice(-8);
  const v = tail && (STATE.botValidators||[]).find(x=>String(x.phone||'').replace(/\D/g,'').slice(-8)===tail);
  return (v && v.name) || r.pessoa_nome || r.telefone || 'Número desconhecido';
}
function atvMonitorado(r){
  if(r.origem==='bot'){
    const tail = String(r.telefone||'').replace(/\D/g,'').slice(-8);
    const v = tail && (STATE.botValidators||[]).find(x=>String(x.phone||'').replace(/\D/g,'').slice(-8)===tail);
    return !(v && v.monitorar===false);
  }
  const p = (STATE.profiles||[]).find(x=>x.id===r.pessoa_id);
  return !(p && p.monitorar===false);
}
async function atvToggleMonitor(tipo, id){
  const lista = tipo==='bot' ? STATE.botValidators : STATE.profiles;
  const item = (lista||[]).find(x=>x.id===id); if(!item) return;
  const novo = item.monitorar===false;                       // estava fora -> entra
  const {error} = await supabaseClient.from(tipo==='bot' ? 'bot_validators' : 'profiles').update({monitorar: novo}).eq('id', id);
  if(error){
    showToast(/monitorar/i.test(error.message||'') ? 'Rode o SQL do mapeamento no Supabase (coluna "monitorar") e recarregue.' : 'Erro ao salvar: '+error.message, 'error');
    return;
  }
  item.monitorar = novo; ATV_PERSON = ''; render();
}
function atvPainelMapear(){
  const bots = (STATE.botValidators||[]), users = (STATE.profiles||[]);
  const linha = (tipo, x, sub)=>`<label class="fb-check" style="margin:4px 0;font-size:13px;color:var(--text)"><input type="checkbox" ${x.monitorar===false?'':'checked'} onchange="atvToggleMonitor('${tipo}','${x.id}')"> ${evtEsc(x.name||'(sem nome)')}${sub?` <span style="color:var(--text-muted);font-size:11.5px">${evtEsc(sub)}</span>`:''}</label>`;
  const nOff = bots.filter(x=>x.monitorar===false).length + users.filter(x=>x.monitorar===false).length;
  return `<details class="ev-table-wrap" style="padding:12px 14px;margin-bottom:14px"><summary style="cursor:pointer;font-weight:700">Quem mapear <span style="font-weight:400;color:var(--text-muted);font-size:12px">${nOff?nOff+' fora do mapeamento':'todos mapeados'}</span></summary>
    <div style="font-size:12px;color:var(--text-muted);margin:8px 0">Desmarque quem NÃO deve entrar na contagem (ex.: validadores das saídas). Vale também para o que já foi registrado.</div>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:2px 20px">
      <div><div style="font-size:11px;text-transform:uppercase;letter-spacing:.5px;color:var(--text-muted);margin:6px 0">Validadores do robô (WhatsApp)</div>${bots.length ? bots.map(x=>linha('bot',x,x.phone)).join('') : '<div style="font-size:12px;color:var(--text-muted)">nenhum cadastrado</div>'}</div>
      <div><div style="font-size:11px;text-transform:uppercase;letter-spacing:.5px;color:var(--text-muted);margin:6px 0">Usuários do site</div>${users.length ? users.map(x=>linha('site',x,'')).join('') : '<div style="font-size:12px;color:var(--text-muted)">nenhum cadastrado</div>'}</div>
    </div></details>`;
}
function atvPessoa(r){ return r.origem==='bot' ? {key:'bot:'+atvNomeBot(r), nome:atvNomeBot(r), origem:'WhatsApp'} : {key:'site:'+(r.pessoa_id||r.pessoa_nome), nome:r.pessoa_nome||'usuário', origem:'Site'}; }

// ---------- SAÚDE DO ROBÔ (últimos 7 dias) ----------
let SAUDE_ROWS = null, SAUDE_LOADING = false, SAUDE_AT = 0, SAUDE_OK = true;
async function saudeLoad(){
  if(SAUDE_LOADING) return;
  SAUDE_LOADING = true;
  try{
    const ini = new Date(Date.now()-7*86400000).toISOString();
    let all = [], from = 0;
    while(all.length < 8000){
      const {data, error} = await supabaseClient.from('bot_leituras').select('status,erro,reparado,stake_deduzido,corrigido,group_name,created_at').gte('created_at', ini).order('created_at',{ascending:false}).range(from, from+999);
      if(error){ if(/does not exist|schema cache|relation/i.test(error.message||'')) SAUDE_OK = false; all = null; break; }
      all = all.concat(data||[]);
      if(!data || data.length<1000) break;
      from += 1000;
    }
    SAUDE_ROWS = all; SAUDE_AT = Date.now();
  }catch(e){ SAUDE_ROWS = null; }
  SAUDE_LOADING = false;
  render();
}
function renderSaudeBot(){
  if(!SAUDE_OK) return '';
  if((!SAUDE_ROWS || Date.now()-SAUDE_AT > 5*60*1000) && !SAUDE_LOADING) setTimeout(saudeLoad, 0);
  const i = (typeof botStatusInfo==='function') ? botStatusInfo() : {tone:'warn', title:'—', text:''};
  const cor = i.tone==='ok' ? 'var(--green)' : (i.tone==='warn' ? 'var(--gold)' : 'var(--red)');
  const st = STATE.botStatus || {};
  const desde = st.started_at && i.tone==='ok' ? (()=>{ const m = Math.max(0, Math.round((Date.now()-Date.parse(st.started_at))/60000)); return m<60 ? m+' min' : (m<1440 ? Math.floor(m/60)+' h '+(m%60)+' min' : Math.floor(m/1440)+' dia(s)'); })() : '';
  const topo = `<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:12px"><span style="width:12px;height:12px;border-radius:50%;background:${cor};flex-shrink:0"></span><b style="font-size:16px;color:${cor}">${evtEsc(i.title)}</b><span style="font-size:12.5px;color:var(--text-muted)">${desde?'ligado há '+desde+' · ':''}${i.ago&&i.tone==='ok'?'último sinal '+evtEsc(i.ago):evtEsc(i.text||'')}</span></div>`;
  let corpo = '<div class="ev-empty">Carregando leituras…</div>';
  if(SAUDE_ROWS){
    const R = SAUDE_ROWS, n = R.length;
    const dia = Date.now()-86400000;
    const n24 = R.filter(r=>Date.parse(r.created_at)>=dia).length;
    const ok = R.filter(r=>r.status==='ok'), erro = R.filter(r=>r.status!=='ok');
    const rep = ok.filter(r=>r.reparado).length, corr = ok.filter(r=>r.corrigido).length;
    const pct = (a,b)=> b ? Math.round(a*100/b)+'%' : '—';
    const ultima = R[0] ? new Date(R[0].created_at).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}) : '—';
    const kp = `<div class="ap-kpis">${apKpi('Prints lidos (7 dias)', n, '')}${apKpi('Últimas 24 h', n24, '')}${apKpi('Taxa de acerto', pct(ok.length-corr, n), '')}${apKpi('Corrigidos por você', corr, pct(corr, ok.length))}${apKpi('Reparados pelo robô', rep, pct(rep, ok.length))}${apKpi('Com erro', erro.length, pct(erro.length, n))}${apKpi('Última leitura', ultima, '')}</div>`;
    const grp = new Map();
    R.forEach(r=>{ const g = r.group_name || '(sem grupo)'; const o = grp.get(g) || {g, n:0, corr:0, erro:0}; o.n++; if(r.status!=='ok') o.erro++; else if(r.corrigido) o.corr++; grp.set(g,o); });
    const piores = Array.from(grp.values()).filter(o=>o.corr+o.erro>0).sort((a,b)=>(b.corr+b.erro)-(a.corr+a.erro)).slice(0,6);
    const errs = new Map();
    erro.forEach(r=>{ const k = String(r.erro||'sem detalhe').slice(0,80); errs.set(k,(errs.get(k)||0)+1); });
    const topErr = Array.from(errs.entries()).sort((a,b)=>b[1]-a[1]).slice(0,5);
    corpo = kp + (piores.length ? `<div style="font-weight:700;margin:12px 0 6px">Onde o robô mais precisa de correção</div><div class="ev-table-wrap"><table class="ev-table"><thead><tr><th>Grupo</th><th class="r">Lidos</th><th class="r">Corrigidos</th><th class="r">Erros</th><th class="r">% com problema</th></tr></thead><tbody>${piores.map(o=>`<tr><td>${evtEsc(o.g)}</td><td class="r">${o.n}</td><td class="r">${o.corr||'—'}</td><td class="r">${o.erro||'—'}</td><td class="r">${pct(o.corr+o.erro, o.n)}</td></tr>`).join('')}</tbody></table></div>` : (n ? '<div style="font-size:12.5px;color:var(--text-muted);margin-top:8px">Nenhuma leitura com correção ou erro nos últimos 7 dias.</div>' : '<div class="ev-empty">Nenhuma leitura registrada nos últimos 7 dias.</div>'))
      + (topErr.length ? `<div style="font-weight:700;margin:12px 0 6px">Erros mais comuns</div>${topErr.map(([k,c])=>`<div style="display:flex;justify-content:space-between;gap:10px;font-size:12.5px;padding:4px 0;border-bottom:1px solid var(--line-soft)"><span>${evtEsc(k)}</span><b>${c}</b></div>`).join('')}` : '');
  }
  return `<div class="card" style="margin-bottom:16px"><div style="display:flex;justify-content:space-between;align-items:center;gap:10px"><h3 style="margin:0">Saúde do robô</h3><button class="btn-ghost btn-sm" onclick="SAUDE_AT=0;saudeLoad()">Atualizar</button></div>${topo}${corpo}</div>`;
}

function renderAtividadeTab(){
  if(ATV_KEY!==ATV_PERIOD && !ATV_LOADING && ATV_TABLE_OK) setTimeout(atvLoad, 0);
  const periodos = [['hoje','Hoje'],['ontem','Ontem'],['semana','Esta semana'],['7dias','Últimos 7 dias'],['mes','Este mês']];
  const barra = `<div class="ev-tabs" style="margin-bottom:14px">${periodos.map(([k,l])=>`<button class="ev-tab ${ATV_PERIOD===k?'on':''}" onclick="atvSetPeriod('${k}')">${l}</button>`).join('')}</div>`;
  if(!ATV_TABLE_OK || ATV_ERR==='tabela') return renderSaudeBot()+atvPainelMapear()+barra+`<div class="ev-empty">A tabela de atividades ainda não foi criada no Supabase. Rode o SQL enviado no chat e recarregue a página.</div>`;
  if(ATV_ERR) return renderSaudeBot()+barra+`<div class="ev-empty">Não consegui carregar: ${evtEsc(ATV_ERR)}</div>`;
  if(ATV_KEY!==ATV_PERIOD) return renderSaudeBot()+barra+`<div class="ev-empty">Carregando…</div>`;
  const rows = ATV_ROWS.filter(atvMonitorado);
  const por = new Map();
  rows.forEach(r=>{
    const p = atvPessoa(r);
    let o = por.get(p.key); if(!o){ o = {...p, validou:0, criou:0, editou:0, resultado:0, conferiu:0, cancelou:0, excluiu:0, duplicou:0, total:0}; por.set(p.key,o); }
    const a = r.acao==='resultado_auto' ? 'resultado' : r.acao;
    if(o[a]!==undefined) o[a]++;
    o.total++;
  });
  const lista = Array.from(por.values()).sort((a,b)=>b.total-a.total);
  const soma = k=>lista.reduce((s,p)=>s+p[k],0);
  const kpis = `<div class="ap-kpis">${apKpi('Ações registradas', rows.length, '')}${apKpi('Pessoas ativas', lista.length, '')}${apKpi('Validações (robô)', soma('validou'), '')}${apKpi('Resultados dados', soma('resultado'), '')}</div>`;
  const tabela = lista.length ? `
    <div class="ev-table-wrap" style="margin-bottom:16px"><table class="ev-table">
      <thead><tr><th>Pessoa</th><th>Onde</th><th class="r">Validou</th><th class="r">Criou</th><th class="r">Editou</th><th class="r">Resultados</th><th class="r">Conferiu</th><th class="r">Cancelou</th><th class="r">Excluiu</th><th class="r">Total</th></tr></thead>
      <tbody>${lista.map(p=>`<tr style="cursor:pointer;${ATV_PERSON===p.key?'background:var(--surface-3)':''}" onclick="atvSetPerson('${evtEsc(p.key).replace(/'/g,'&#39;')}')">
        <td><b>${evtEsc(p.nome)}</b></td><td>${p.origem}</td>
        <td class="r">${p.validou||'—'}</td><td class="r">${p.criou+p.duplicou||'—'}</td><td class="r">${p.editou||'—'}</td><td class="r">${p.resultado||'—'}</td><td class="r">${p.conferiu||'—'}</td><td class="r">${p.cancelou||'—'}</td><td class="r">${p.excluiu||'—'}</td><td class="r"><b>${p.total}</b></td></tr>`).join('')}</tbody></table></div>`
    : `<div class="ev-empty">Nenhuma atividade neste período.</div>`;
  const visiveis = (ATV_PERSON ? rows.filter(r=>atvPessoa(r).key===ATV_PERSON) : rows).slice(0,150);
  const hora = iso=>{ try{ return new Date(iso).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}); }catch(e){ return ''; } };
  const log = visiveis.length ? `
    <div style="font-weight:700;margin:6px 0 8px">${ATV_PERSON ? 'Ações de '+evtEsc((por.get(ATV_PERSON)||{}).nome||'') : 'Últimas ações'} <span style="font-weight:400;color:var(--text-muted);font-size:12px">(${visiveis.length}${rows.length>visiveis.length&&!ATV_PERSON?' de '+rows.length:''})</span></div>
    <div class="ev-table-wrap"><table class="ev-table"><thead><tr><th>Quando</th><th>Pessoa</th><th>Ação</th><th>Aposta</th><th>Cliente</th><th>Detalhe</th></tr></thead>
      <tbody>${visiveis.map(r=>{
        const t = r.ticket_id ? STATE.tickets.find(x=>x.id===r.ticket_id) : null;
        const num = r.ticket_numero || (t && t.ticketNumber) || '';
        const cli = r.cliente || (t ? apClientName(t) : '');
        return `<tr><td style="white-space:nowrap">${hora(r.created_at)}</td><td>${evtEsc(atvPessoa(r).nome)}</td><td>${ATV_LABEL[r.acao]||evtEsc(r.acao)}</td><td>${num?`<a class="ev-num" ${t?`onclick="abrirDetalheAposta('${t.id}')"`:''}>#${num}</a>`:'—'}</td><td>${evtEsc(cli||'—')}</td><td style="color:var(--text-muted)">${evtEsc(r.detalhe||'')}</td></tr>`;
      }).join('')}</tbody></table></div>` : '';
  return renderSaudeBot()+atvPainelMapear()+kpis+barra+tabela+log;
}
