function uid(){ return Math.random().toString(36).slice(2,9); }
function todaySP(){
  return new Date().toLocaleDateString('en-CA', {timeZone:'America/Sao_Paulo'});
}
function nowTimeSP(){
  return new Date().toLocaleTimeString('en-GB', {timeZone:'America/Sao_Paulo', hour:'2-digit', minute:'2-digit'});
}
function handleAutocompleteKeydown(e, listId){
  const box = document.getElementById(listId);
  if(!box || box.style.display==='none' || !box.innerHTML.trim()) return;
  const items = Array.from(box.querySelectorAll('.autocomplete-item'));
  if(items.length===0) return;
  let idx = items.findIndex(it=>it.classList.contains('autocomplete-active'));
  if(e.key==='ArrowDown'){
    e.preventDefault();
    idx = (idx+1) % items.length;
    items.forEach(it=>it.classList.remove('autocomplete-active'));
    items[idx].classList.add('autocomplete-active');
    items[idx].scrollIntoView({block:'nearest'});
  } else if(e.key==='ArrowUp'){
    e.preventDefault();
    idx = idx<=0 ? items.length-1 : idx-1;
    items.forEach(it=>it.classList.remove('autocomplete-active'));
    items[idx].classList.add('autocomplete-active');
    items[idx].scrollIntoView({block:'nearest'});
  } else if(e.key==='Enter'){
    e.preventDefault();
    const active = items[idx>=0?idx:0];
    if(active) active.dispatchEvent(new MouseEvent('mousedown', {bubbles:true}));
  } else if(e.key==='Escape'){
    box.style.display='none';
  }
}
function fmtBRL(v){ return new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(v); }
function fmtDate(d){ if(!d) return ''; const [y,m,day]=d.split('-'); return `${day}/${m}`; }

function mondayOf(dateStr){
  const d = new Date(dateStr+'T00:00:00');
  const day = d.getDay();
  const diff = (day===0?-6:1-day);
  d.setDate(d.getDate()+diff);
  return d.toISOString().slice(0,10);
}
function weekLabel(mondayStr){
  const d = new Date(mondayStr+'T00:00:00');
  const sun = new Date(d); sun.setDate(d.getDate()+6);
  const f = x=>x.toLocaleDateString('pt-BR',{day:'2-digit',month:'2-digit',year:'numeric'});
  return `${f(d)} – ${f(sun)}`;
}

// ---------- TICKET (bilhete) HELPERS ----------
function ticketDate(ticket){
  return ticket.date || todaySP();
}
// Data em que o bilhete foi RESOLVIDO (e não a do cadastro). Cada seleção guarda 'resultAt' (dia em que o resultado foi marcado).
// Bilhete vermelho vale desde a primeira seleção vermelha; os demais, desde a última seleção resolvida.
// Bilhete pendente, ou antigo sem esse registro, continua na data do cadastro. Nunca fica antes do cadastro.
function ticketResolvedDate(ticket){
  if(ticket.weekOverride) return ticket.weekOverride;      // semana escolhida à mão (relógio no detalhe da aposta)
  const base = ticketDate(ticket);
  const ms = ticket.matches||[];
  const res = ms.filter(m=>m.result && m.result!=='pending' && m.resultAt);
  if(!res.length) return base;
  const reds = res.filter(m=>m.result==='red');
  let d;
  if(ms.some(m=>m.result==='red')){
    if(!reds.length) return base;
    d = reds.map(m=>m.resultAt).sort()[0];
  } else {
    if(ms.some(m=>m.result==='pending')) return base;
    d = res.map(m=>m.resultAt).sort().pop();
  }
  return d && d>base ? d : base;
}
// Segunda-feira da semana a que o bilhete pertence nas contas
function ticketWeek(ticket){ return mondayOf(ticketResolvedDate(ticket)); }
// Resultado por seleção: 'pending' | 'green' | 'half_green' (meia ganha) | 'red' | 'half_red' (meia perdida) | 'void'
// Fator da seleção no retorno do bilhete: green = a própria odd; meia ganha = metade ganha na odd e metade devolvida;
// meia perdida = metade perdida e metade devolvida (0,5); anulada = 1 (não altera a multiplicação); vermelha = 0.
function legFactor(m){
  const odd = Number(m.odd)||0;
  switch(m.result){
    case 'half_green': return 1 + (odd-1)/2;
    case 'half_red': return 0.5;
    case 'void': return 1;
    case 'red': return 0;
    default: return odd;
  }
}
function hasHalfLeg(ticket){ return ticket.matches.some(m=>m.result==='half_green' || m.result==='half_red'); }
// Resultado do bilhete para contas e totais: 'green' | 'red' | 'void' | 'pending'.
// Com meia ganha/perdida, vale o sinal do lucro (fator > 1 = green, < 1 = red, = 1 = anulada).
function ticketResult(ticket){
  if(!ticket.matches.length) return 'pending';
  if(ticket.matches.some(m=>m.result==='red')) return 'red';
  if(ticket.matches.every(m=>m.result==='void')) return 'void';
  if(ticket.matches.some(m=>m.result==='pending')) return 'pending';
  if(hasHalfLeg(ticket)){
    const f = ticket.matches.reduce((p,m)=>p*legFactor(m),1);
    return f>1+1e-9 ? 'green' : (f<1-1e-9 ? 'red' : 'void');
  }
  return 'green';
}
// Para exibir: igual ao ticketResult, mas mostra "meia ganha"/"meia perdida" quando é o caso.
function ticketResultDetail(ticket){
  const r = ticketResult(ticket);
  if((r==='green' || r==='red') && !ticket.matches.some(m=>m.result==='red') && hasHalfLeg(ticket)) return r==='green' ? 'half_green' : 'half_red';
  return r;
}
function ticketOddTotal(ticket){
  return ticket.matches.filter(m=>m.result!=='void').reduce((p,m)=>p*(m.result==='half_green'||m.result==='half_red' ? legFactor(m) : m.odd),1);
}
function effectiveOdds(ticket){
  // Seleção anulada ou meia ganha/perdida muda o prêmio: a odd é recalculada seleção a seleção
  // (a odd total digitada à mão deixa de valer, pois ela não sabia desse resultado).
  if(ticket.matches.some(m=>m.result==='void') || hasHalfLeg(ticket)) return ticketOddTotal(ticket);
  return (ticket.odds && ticket.odds>0) ? ticket.odds : ticketOddTotal(ticket);
}
// Freebet: o valor apostado não é dinheiro do cliente. Green paga só o lucro (valor × (odd − 1)); red/anulada = R$ 0.
function ticketReturn(ticket){
  const o = effectiveOdds(ticket);
  return ticket.freebet ? ticket.stake*Math.max(0,o-1) : ticket.stake*o;
}
function ticketProfit(ticket){
  const r = ticketResult(ticket);
  let profit;
  if(ticket.freebet){
    if(r==='green'){ const odds = effectiveOdds(ticket); profit = odds ? ticket.stake*(odds-1) : 0; }
    else profit = 0;
    const clf = STATE.clients.find(c=>c.id===ticket.clientId);
    if(clf && clf.isDescarga) profit = -profit;
    return profit;
  }
  if(r==='red' && !hasHalfLeg(ticket)) profit = -ticket.stake;
  else if(ticket.matches.some(m=>m.result==='red')) profit = -ticket.stake;
  else if(r==='green' || r==='red'){ const odds = effectiveOdds(ticket); profit = odds ? (ticket.stake*odds) - ticket.stake : 0; }
  else profit = 0;
  const cl = STATE.clients.find(c=>c.id===ticket.clientId);
  if(cl && cl.isDescarga) profit = -profit;
  return profit;
}
function resultChip(r){
  const map = {green:['chip-green','GREEN'], red:['chip-red','RED'], half_green:['chip-green half','½ GREEN'], half_red:['chip-red half','½ RED'], void:['chip-void','ANULADA'], pending:['chip-pending','PENDENTE']};
  const [cls,label] = map[r]||map.pending;
  return `<span class="chip ${cls}">${label}</span>`;
}
function resultIconSmall(r){
  if(r==='green') return '<span style="color:var(--green);font-weight:700">✓</span>';
  if(r==='half_green') return '<span style="color:var(--green);font-weight:800;border:1px solid var(--green);border-radius:5px;padding:0 3px;font-size:11px;background:linear-gradient(90deg,rgba(52,211,153,.45) 0 50%,transparent 50%)">½</span>';
  if(r==='red') return '<span style="color:var(--red);font-weight:700">✗</span>';
  if(r==='half_red') return '<span style="color:var(--red);font-weight:800;border:1px solid var(--red);border-radius:5px;padding:0 3px;font-size:11px;background:linear-gradient(90deg,rgba(242,109,109,.45) 0 50%,transparent 50%)">½</span>';
  if(r==='void') return '<span style="color:var(--text-muted);font-weight:700">⊘</span>';
  return '<span style="color:var(--gold);font-weight:700">⏱</span>';
}
function allWeeksSorted(){
  const set = new Set();
  STATE.tickets.forEach(t=>set.add(ticketWeek(t)));
  return Array.from(set).sort().reverse();
}

// ---------- AUTORIA (quem fez) ----------
function currentUserId(){
  return (SESSION && SESSION.user && SESSION.user.id) || null;
}
function currentUserEmail(){
  return (SESSION && SESSION.user && SESSION.user.email) || '';
}
function authorName(userId){
  if(!userId) return null;
  const p = STATE.profiles.find(x=>x.id===userId);
  if(p) return p.name;
  if(userId===currentUserId() && currentUserEmail()) return currentUserEmail().split('@')[0];
  return 'usuário removido';
}

// ---------- NOTIFICAÇÕES (TOAST) ----------
// Substitui o alert() nativo do navegador por uma notificação discreta, que some sozinha.
function showToast(message, type){
  if(!type){
    type = /erro|inválid|falhou|obrigat[oó]ri/i.test(message) ? 'error' : 'success';
  }
  let container = document.getElementById('toast-container');
  if(!container){
    container = document.createElement('div');
    container.id = 'toast-container';
    document.body.appendChild(container);
  }
  const toast = document.createElement('div');
  toast.className = 'toast toast-'+type;
  toast.textContent = message;
  container.appendChild(toast);
  requestAnimationFrame(()=> toast.classList.add('toast-show'));
  const remove = ()=>{
    toast.classList.remove('toast-show');
    setTimeout(()=>{ toast.remove(); }, 250);
  };
  const timer = setTimeout(remove, type==='error' ? 5500 : 3200);
  toast.onclick = ()=>{ clearTimeout(timer); remove(); };
}

// ---------- ROOT RENDER ----------


// ---------- Mais / Menos (português) ----------
// O sistema mostra "Mais de 2.5" / "Menos de 2.5". Apostas antigas gravadas como "Over"/"Under" continuam valendo:
// ouToPt() troca para exibir; ouToEn() troca de volta só dentro da conferência de resultados.
function ouToPt(s){
  return String(s==null?'':s)
    .replace(/\bover\b(?=\s+e\s+(?:sim|n[aã]o)\b)/gi, 'Mais').replace(/\bunder\b(?=\s+e\s+(?:sim|n[aã]o)\b)/gi, 'Menos')
    .replace(/\bover\b(?=\s*[\d(+-])/gi, 'Mais de').replace(/\bunder\b(?=\s*[\d(+-])/gi, 'Menos de')
    .replace(/\bover\b(?=\s*$)/gi, 'Mais de').replace(/\bunder\b(?=\s*$)/gi, 'Menos de');
}
function ouToEn(s){
  return String(s==null?'':s).replace(/(^|\s)(mais|menos)(?:\s+de)?(?=\s+(?:\d|e\s+(?:sim|n[aã]o)\b))/gi, (m,p,w)=> p+(/^mais/i.test(w)?'Over':'Under'));
}
