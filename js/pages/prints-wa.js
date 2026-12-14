// ==================== ABA "PRINTS DO WHATSAPP" ====================
// Conferência WhatsApp × sistema: o robô lê o histórico dos grupos dos clientes (inclusive de quando estava desligado)
// e grava, para cada print enviado na semana (seg→dom), se ele virou aposta no sistema. Aqui você vê o resultado por semana
// e por cliente, pede "Conferir agora" e manda o robô "Lançar" os prints em que o validador já tinha respondido "vl".
// Tabelas: bot_conferencia (um print por linha), bot_conferencia_grupos (como foi a leitura de cada grupo),
// bot_conferencia_pedidos (os pedidos de "Conferir agora"). Nada aqui mexe em contas.

let PW = {week:null, rows:[], grupos:[], pedido:null, ok:true, err:'', loaded:null, loading:false, filtro:'abertos', cliente:'', busca:'', aberto:'', expTudo:false};
let PW_POLL = null, PW_POLL_N = 0;

const PW_SIT = {
  lancado:            {l:'✓ Lançado',            cor:'var(--green)',  ab:false},
  cancelado:          {l:'Cancelado',            cor:'var(--text-muted)', ab:false},
  cancelado_no_grupo: {l:'❌ no grupo',          cor:'var(--text-muted)', ab:false},
  perdido:            {l:'⚠ "vl" perdido',       cor:'var(--red)',    ab:true},
  sem_validacao:      {l:'● Sem validação',      cor:'var(--gold)',   ab:true},
  enviado_equipe:     {l:'Da equipe (arte)',     cor:'var(--text-muted)', ab:false},
  erro:               {l:'✖ Erro do robô',       cor:'var(--red)',    ab:true},
  sem_cliente:        {l:'? Sem cliente',        cor:'var(--red)',    ab:true},
  aposta_apagada:     {l:'⚠ Aposta apagada',     cor:'var(--red)',    ab:true}
};
function pwEsc(s){ return String(s==null?'':s).replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function pwQuando(iso){
  if(!iso) return '';
  const d = new Date(iso);
  return d.toLocaleDateString('pt-BR',{timeZone:'America/Sao_Paulo',day:'2-digit',month:'2-digit'})+' '+d.toLocaleTimeString('pt-BR',{timeZone:'America/Sao_Paulo',hour:'2-digit',minute:'2-digit'});
}
function pwQuandoDia(iso){
  if(!iso) return '';
  const d = new Date(iso);
  const dia = d.toLocaleDateString('pt-BR',{timeZone:'America/Sao_Paulo',weekday:'short'}).replace('.','');
  return dia+' '+d.toLocaleDateString('pt-BR',{timeZone:'America/Sao_Paulo',day:'2-digit',month:'2-digit'})+' às '+d.toLocaleTimeString('pt-BR',{timeZone:'America/Sao_Paulo',hour:'2-digit',minute:'2-digit'});
}
function pwAberto(r){ return !r.ignorado && (PW_SIT[r.situacao]||{}).ab; }

function renderPrintsWaTab(){
  if(!PW.week) PW.week = mondayOf(todaySP());
  const atual = PW.week===mondayOf(todaySP());
  if((PW.loaded!==PW.week || Date.now()-(PW.at||0)>30000) && !PW.loading) setTimeout(()=>pwCarregar(), 0);
  return `
    <div class="card" style="margin-bottom:14px">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap">
        <div style="display:flex;align-items:center;gap:10px">
          <button class="btn-ghost btn-sm" onclick="pwSemana(-1)" aria-label="Semana anterior">‹</button>
          <div style="text-align:center"><div style="font-size:11px;color:var(--text-muted)">SEMANA${atual?' (atual)':''}</div><b>${weekLabel(PW.week)}</b></div>
          <button class="btn-ghost btn-sm" onclick="pwSemana(1)" aria-label="Próxima semana">›</button>
          ${atual ? '' : '<button class="btn-ghost btn-sm" onclick="PW.week=mondayOf(todaySP());PW.loaded=null;render()">Semana atual</button>'}
        </div>
        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
          <span id="pw-status" style="font-size:12px;color:var(--text-muted)"></span>
          <button class="btn-primary btn-sm" id="pw-conferir" onclick="pwConferir()">🔄 Conferir agora</button>
        </div>
      </div>
      <p style="font-size:12.5px;color:var(--text-muted);margin:10px 0 0">O robô lê o histórico dos grupos dos clientes (também o período em que ficou desligado) e compara com o que foi lançado. Ele confere sozinho ao ligar e a cada 3 horas. O robô precisa estar ligado e o cliente precisa ter o grupo vinculado em Clientes.</p>
    </div>
    <div id="pw-body">${PW.loaded===PW.week ? pwBody() : '<div class="card"><div class="empty">Carregando…</div></div>'}</div>`;
}
function pwSemana(dir){
  PW.week = shiftWeek(PW.week, dir*7); PW.loaded = null; PW.rows = []; PW.grupos = []; PW.pedido = null; PW.cliente = '';
  render();
}
function pwRepaint(){
  if(ADMIN_TAB!=='prints') return;
  const b = document.getElementById('pw-body'); if(b) b.innerHTML = pwBody();
  pwStatus();
}
async function pwPaginar(montar){
  const out = [];
  for(let i=0;;i+=1000){
    const {data, error} = await montar().range(i, i+999);
    if(error) throw error;
    out.push(...(data||[])); if(!data || data.length<1000) break;
  }
  return out;
}
async function pwCarregar(){
  if(PW.loading) return;
  PW.loading = true;
  const sem = PW.week;
  try{
    const rows = await pwPaginar(()=>supabaseClient.from('bot_conferencia').select('*').eq('week_start', sem).order('sent_at',{ascending:false}));
    const grupos = await pwPaginar(()=>supabaseClient.from('bot_conferencia_grupos').select('*').eq('week_start', sem));
    const {data: ped} = await supabaseClient.from('bot_conferencia_pedidos').select('*').eq('week_start', sem).order('created_at',{ascending:false}).limit(1);
    if(PW.week===sem){ PW.rows = rows; PW.grupos = grupos; PW.pedido = (ped&&ped[0])||null; PW.ok = true; PW.err = ''; PW.loaded = sem; }
  }catch(e){
    PW.ok = false; PW.err = (e && e.message) || String(e); PW.loaded = sem;
  }
  PW.loading = false; PW.at = Date.now();
  pwRepaint();
  pwPollSeNecessario();
}
function pwPollSeNecessario(){
  clearTimeout(PW_POLL);
  const ped = PW.pedido, lancando = PW.rows.some(r=>r.acao==='lancar'||r.acao==='lancando');
  const rodando = ped && (ped.status==='pendente' || ped.status==='rodando');
  if((rodando || lancando) && PW_POLL_N < 60 && ADMIN_TAB==='prints'){
    PW_POLL_N++;
    PW_POLL = setTimeout(()=>{ if(ADMIN_TAB==='prints'){ PW.loaded = null; pwCarregar(); } }, 4000);
  } else PW_POLL_N = 0;
}
function pwStatus(){
  const el = document.getElementById('pw-status'), bt = document.getElementById('pw-conferir');
  if(!el) return;
  const p = PW.pedido; let t = '', ocupado = false;
  const ultima = PW.grupos.length ? PW.grupos.map(g=>g.checked_at).filter(Boolean).sort().pop() : null;
  if(p && (p.status==='pendente')){ t = '⏳ Pedido enviado — aguardando o robô…'; ocupado = true; }
  else if(p && p.status==='rodando'){ t = '⏳ O robô está lendo os grupos…'; ocupado = true; }
  else if(p && p.status==='erro'){ t = '✖ Erro na última conferência: '+pwEsc(p.detalhe||''); }
  else if(ultima){ t = 'Última conferência: '+pwQuando(ultima); }
  else t = 'Ainda não conferida';
  el.innerHTML = t;
  if(bt){ bt.disabled = ocupado; }
}

// ---- tela ----
function pwBody(){
  if(!PW.ok){
    return `<div class="card" style="border:1px solid var(--red)"><b>A conferência ainda não está pronta no banco.</b>
      <p style="font-size:13px;margin:6px 0 0">Rode o SQL da conferência no Supabase (as tabelas bot_conferencia, bot_conferencia_grupos e bot_conferencia_pedidos) e recarregue a página.</p>
      <small style="color:var(--text-muted)">${pwEsc(PW.err)}</small></div>`;
  }
  const rows = PW.rows;
  const cnt = f=>rows.filter(f).length;
  const abertos = cnt(pwAberto);
  const card = (n, txt, cor, sub)=>`<div class="card" style="margin:0;padding:12px 14px"><div style="font-size:11px;color:var(--text-muted)">${txt}</div><div style="font-size:24px;font-weight:800;color:${cor||'inherit'}">${n}</div>${sub?`<div style="font-size:11px;color:var(--text-muted)">${sub}</div>`:''}</div>`;
  const resumo = `<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:10px;margin-bottom:14px">
    ${card(rows.length, 'Prints no WhatsApp')}
    ${card(cnt(r=>r.situacao==='lancado'), 'Lançados', 'var(--green)')}
    ${card(cnt(r=>!r.ignorado && r.situacao==='perdido'), '"vl" perdido', cnt(r=>!r.ignorado && r.situacao==='perdido')?'var(--red)':'inherit', 'dá para lançar')}
    ${card(cnt(r=>!r.ignorado && r.situacao==='sem_validacao'), 'Sem validação', cnt(r=>!r.ignorado && r.situacao==='sem_validacao')?'var(--gold)':'inherit', 'ninguém respondeu')}
    ${cnt(r=>r.situacao==='enviado_equipe') ? card(cnt(r=>r.situacao==='enviado_equipe'), 'Artes da equipe', 'var(--text-muted)', 'não contam') : ''}
    ${card(cnt(r=>!r.ignorado && ['erro','sem_cliente','aposta_apagada'].includes(r.situacao)), 'Erro / sem cliente', cnt(r=>!r.ignorado && ['erro','sem_cliente','aposta_apagada'].includes(r.situacao))?'var(--red)':'inherit')}
  </div>`;
  // grupos que o robô não conseguiu ler direito
  const falhas = PW.grupos.filter(g=>g.status==='falha'), incompletos = PW.grupos.filter(g=>g.status==='ok' && !g.historico_completo);
  const avisoGrupos = (falhas.length || incompletos.length) ? `<div class="card" style="margin-bottom:14px;border:1px solid var(--gold)">
    <b>Atenção: a leitura de alguns grupos não foi completa</b>
    ${falhas.length ? `<div style="font-size:12.5px;margin-top:6px">Não consegui abrir: ${falhas.map(g=>pwEsc(g.client_name||g.group_name)+' <span style="color:var(--text-muted)">('+pwEsc(g.detalhe||'erro')+')</span>').join('; ')}</div>` : ''}
    ${incompletos.length ? `<div style="font-size:12.5px;margin-top:6px">O WhatsApp não entregou o histórico completo da semana nestes grupos, então prints do começo da semana podem não ter sido vistos:<br>${incompletos.map(g=>'• <b>'+pwEsc(g.client_name||g.group_name)+'</b> <span style="color:var(--text-muted)">— '+pwEsc(g.detalhe||'')+'</span>').join('<br>')}</div>` : ''}
  </div>` : '';
  if(!rows.length && !PW.grupos.length){
    return resumo+`<div class="card"><div class="empty">Nenhuma conferência dessa semana ainda. Clique em <b>Conferir agora</b> (o robô precisa estar ligado).</div></div>`;
  }
  // "provável arte": a mesma pessoa mandou imagem no MESMO minuto em vários grupos (quase sempre é arte/aviso, não aposta)
  const rajada = new Map();
  rows.forEach(r=>{ const k = (r.autor||'')+'|'+String(r.sent_at||'').slice(0,16); const g = rajada.get(k) || new Set(); g.add(r.group_id); rajada.set(k, g); });
  const nRajada = r=>{ const g = rajada.get((r.autor||'')+'|'+String(r.sent_at||'').slice(0,16)); return g ? g.size : 1; };
  const linha = r=>{
    const s = PW_SIT[r.situacao] || {l:r.situacao, cor:'inherit'};
    const podeLancar = r.situacao==='perdido' && r.comando_id && ['vl','ok'].includes(r.comando_tipo) && !r.ignorado;
    const lancando = r.acao==='lancar' || r.acao==='lancando';
    const autor = r.autor_nome ? pwEsc(r.autor_nome)+' <span style="color:var(--text-muted)">'+pwEsc(r.autor||'')+'</span>' : pwEsc(r.autor||'');
    return `<div style="display:flex;gap:10px;align-items:flex-start;justify-content:space-between;flex-wrap:wrap;padding:9px 2px;border-bottom:1px solid var(--line-soft);${r.ignorado?'opacity:.55':''}">
      <div style="min-width:0;flex:1 1 320px">
        <div style="font-size:13px"><b>${pwQuandoDia(r.sent_at)}</b> · ${pwEsc(r.client_name||r.group_name||'?')} <span style="color:${s.cor};font-weight:700;margin-left:6px">${s.l}</span></div>
        <div style="font-size:12px;color:var(--text-muted)">Enviado por ${autor||'?'}${r.legenda?' · “'+pwEsc(r.legenda)+'”':''}</div>
        ${(r.situacao==='sem_validacao' && nRajada(r)>=3) ? `<div style="font-size:12px;color:var(--gold)">💡 Provável arte: essa pessoa mandou imagem no mesmo minuto em ${nRajada(r)} grupos.</div>` : ''}
        ${r.comando_texto ? `<div style="font-size:12px">Validador respondeu: <b>${pwEsc(r.comando_texto)}</b>${r.comando_autor?' <span style="color:var(--text-muted)">('+pwEsc(r.comando_autor)+')</span>':''}</div>` : ''}
        ${r.acao_resultado ? `<div style="font-size:12px;color:var(--gold)">${pwEsc(r.acao_resultado)}</div>` : ''}
        ${r.nota ? `<div style="font-size:12px;color:var(--text-muted)">Nota: ${pwEsc(r.nota)}</div>` : ''}
      </div>
      <div style="display:flex;gap:6px;flex-wrap:wrap">
        ${lancando ? '<span style="font-size:12px;color:var(--gold)">⏳ lançando…</span>' : (podeLancar ? `<button class="btn-primary btn-sm" onclick="pwLancar('${r.id}')">Lançar</button>` : '')}
        ${r.ignorado ? `<button class="btn-ghost btn-sm" onclick="pwIgnorar('${r.id}',false)">Voltar a contar</button>` : (pwAberto(r) ? `<button class="btn-ghost btn-sm" title="Não é aposta (comprovante, conversa…)" onclick="pwIgnorar('${r.id}',true)">Ignorar</button>` : '')}
      </div></div>`;
  };
  // por cliente
  const porCli = new Map();
  PW.grupos.forEach(g=>{ if(g.client_id) porCli.set(g.client_id, {id:g.client_id, nome:g.client_name||g.group_name||'?', prints:0, lanc:0, canc:0, aberto:0}); });
  rows.forEach(r=>{
    const k = r.client_id || ('g:'+r.group_id);
    const c = porCli.get(k) || {id:k, nome:r.client_name||r.group_name||'?', prints:0, lanc:0, canc:0, aberto:0}; porCli.set(k, c);
    c.prints++; if(r.situacao==='lancado') c.lanc++; else if(r.situacao==='cancelado'||r.situacao==='cancelado_no_grupo') c.canc++; if(pwAberto(r)) c.aberto++;
  });
  const semana = PW.week, fim = shiftWeek(semana, 7);
  const noSistema = id=>STATE.tickets.filter(t=>t.clientId===id && ticketDate(t)>=semana && ticketDate(t)<fim).length;
  const lista = [...porCli.values()].sort((a,b)=>b.aberto-a.aberto || b.prints-a.prints);
  const tabCli = `<div class="card tbl-card" style="margin-bottom:14px"><div class="tbl-tabs"><div class="tbl-tab"><span>Por cliente</span></div></div><div class="tbl-scroll"><table class="dash-table"><thead><tr><th>Cliente</th><th>Prints</th><th>Lançados</th><th>Cancelados</th><th>Sem lançamento</th><th title="Apostas desse cliente no sistema nessa semana (inclui as lançadas à mão)">Apostas no sistema</th></tr></thead><tbody>
    ${lista.map(c=>{
      const aberta = PW.aberto===c.id;
      const meus = rows.filter(r=>(r.client_id||('g:'+r.group_id))===c.id && (PW.expTudo ? true : pwAberto(r))).sort((x,y)=>String(x.sent_at).localeCompare(String(y.sent_at)));
      const painel = aberta ? `<tr><td colspan="6" style="padding:0;background:var(--surface-2)"><div style="padding:10px 16px 12px">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:4px">
            <b style="font-size:13px">${pwEsc(c.nome)} — ${PW.expTudo?'todos os prints da semana':'prints sem lançamento'} (${meus.length})</b>
            <label style="font-size:12px;color:var(--text-muted);display:flex;gap:6px;align-items:center"><input type="checkbox" style="width:auto" ${PW.expTudo?'checked':''} onchange="PW.expTudo=this.checked;pwRepaint()"> mostrar também os lançados</label>
          </div>
          <div style="font-size:12px;color:var(--text-muted);margin-bottom:4px">Use o dia e o horário para achar o print no grupo do WhatsApp e ver se é um jogo ou uma arte. Se não for aposta, clique em <b>Ignorar</b>.</div>
          ${meus.length ? meus.map(linha).join('') : '<div class="empty" style="font-size:12.5px">Nenhum print sem lançamento desse cliente. 👌</div>'}
        </div></td></tr>` : '';
      return `<tr style="cursor:pointer;${aberta?'background:var(--surface-3)':''}" onclick="pwAbrirCliente('${pwEsc(c.id)}')"><td class="left"><b>${aberta?'▾':'▸'} ${pwEsc(c.nome)}</b></td><td class="num">${c.prints}</td><td class="num" style="color:var(--green)">${c.lanc}</td><td class="num">${c.canc}</td><td class="num strong" style="color:${c.aberto?'var(--red)':'inherit'}">${c.aberto||'—'}</td><td class="num">${noSistema(c.id)}</td></tr>${painel}`;
    }).join('') || '<tr><td colspan="6" class="empty">Sem dados.</td></tr>'}
    </tbody></table></div></div>`;
  // lista de prints
  const filtros = [['abertos','Sem lançamento ('+abertos+')'],['tudo','Todos ('+rows.length+')'],['lancados','Lançados'],['ignorados','Ignorados ('+cnt(r=>r.ignorado)+')']];
  let vis = rows.slice();
  if(PW.cliente) vis = vis.filter(r=>(r.client_id||('g:'+r.group_id))===PW.cliente);
  if(PW.filtro==='abertos') vis = vis.filter(pwAberto);
  else if(PW.filtro==='lancados') vis = vis.filter(r=>r.situacao==='lancado');
  else if(PW.filtro==='ignorados') vis = vis.filter(r=>r.ignorado);
  else vis = vis.filter(r=>!r.ignorado || PW.filtro==='tudo');
  vis.sort((a,b)=>String(b.sent_at).localeCompare(String(a.sent_at)));
  const nLanc = vis.filter(r=>r.situacao==='perdido' && r.comando_id && ['vl','ok'].includes(r.comando_tipo) && !r.ignorado && !(r.acao==='lancar'||r.acao==='lancando')).length;
  const lista2 = `<div class="card">
    <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:8px">
      <div style="display:flex;gap:6px;flex-wrap:wrap">${filtros.map(([k,l])=>`<button class="btn-ghost btn-sm" style="${PW.filtro===k?'border-color:var(--gold);color:var(--gold);font-weight:700':''}" onclick="PW.filtro='${k}';pwRepaint()">${l}</button>`).join('')}
        ${PW.cliente ? `<button class="btn-ghost btn-sm" onclick="PW.cliente='';pwRepaint()">✕ cliente: ${pwEsc((lista.find(c=>c.id===PW.cliente)||{}).nome||'')}</button>` : ''}</div>
      ${nLanc ? `<button class="btn-primary btn-sm" onclick="pwLancarTodos()">Lançar os ${nLanc} com "vl" perdido</button>` : ''}
    </div>
    ${vis.length ? vis.slice(0,300).map(linha).join('') : '<div class="empty">Nada por aqui. 👌</div>'}
    ${vis.length>300 ? `<div class="empty" style="font-size:12px">Mostrando 300 de ${vis.length}. Filtre por cliente para ver o resto.</div>` : ''}
  </div>`;
  return resumo+avisoGrupos+tabCli+lista2;
}
function pwAbrirCliente(id){ PW.aberto = (PW.aberto===id ? '' : id); pwRepaint(); }

// ---- ações ----
async function pwConferir(){
  const bt = document.getElementById('pw-conferir'); if(bt) bt.disabled = true;
  try{
    const email = (SESSION && SESSION.user && SESSION.user.email) || null;
    const {data, error} = await supabaseClient.from('bot_conferencia_pedidos').insert({week_start: PW.week, status:'pendente', created_by: email}).select().single();
    if(error) throw error;
    PW.pedido = data; PW_POLL_N = 0; pwStatus(); pwPollSeNecessario();
    showToast('Pedido enviado. O robô lê os grupos em alguns minutos.');
  }catch(e){ showToast('Não consegui pedir a conferência: '+((e&&e.message)||e)); if(bt) bt.disabled = false; }
}
async function pwLancar(id){
  const r = PW.rows.find(x=>x.id===id); if(!r) return;
  if(!confirm('Refazer o lançamento desse print?\n\n'+(r.client_name||'')+' · enviado em '+pwQuando(r.sent_at)+'\nO validador respondeu: '+(r.comando_texto||'')+'\n\nO robô vai ler o print e lançar a aposta como se o comando tivesse acabado de chegar (e vai responder no grupo do cliente com a confirmação). O robô precisa estar ligado.')) return;
  const {error} = await supabaseClient.from('bot_conferencia').update({acao:'lancar', acao_resultado:null}).eq('id', id);
  if(error){ showToast('Erro: '+error.message); return; }
  r.acao = 'lancar'; r.acao_resultado = null; PW_POLL_N = 0; pwRepaint(); pwPollSeNecessario();
}
async function pwLancarTodos(){
  const alvo = PW.rows.filter(r=>r.situacao==='perdido' && r.comando_id && ['vl','ok'].includes(r.comando_tipo) && !r.ignorado && !(r.acao==='lancar'||r.acao==='lancando'));
  if(!alvo.length) return;
  if(!confirm('Mandar o robô lançar '+alvo.length+' print(s) em que o validador já tinha respondido "vl"/✅?\n\nO robô lê cada print, lança a aposta e responde no grupo do cliente. Um de cada vez, pode levar alguns minutos. Confira os valores depois.')) return;
  const ids = alvo.map(r=>r.id);
  const {error} = await supabaseClient.from('bot_conferencia').update({acao:'lancar', acao_resultado:null}).in('id', ids);
  if(error){ showToast('Erro: '+error.message); return; }
  alvo.forEach(r=>{ r.acao='lancar'; r.acao_resultado=null; }); PW_POLL_N = 0; pwRepaint(); pwPollSeNecessario();
}
async function pwIgnorar(id, valor){
  const r = PW.rows.find(x=>x.id===id); if(!r) return;
  const {error} = await supabaseClient.from('bot_conferencia').update({ignorado: !!valor}).eq('id', id);
  if(error){ showToast('Erro: '+error.message); return; }
  r.ignorado = !!valor; pwRepaint();
}
