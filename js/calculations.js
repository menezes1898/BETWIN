function getWeekDiscount(client, weekStart){
  // 1) Sobrescrita manual daquela semana específica (feita na aba Semanas) sempre vence.
  const ov = STATE.clientWeekDiscounts.find(o=>o.clientId===client.id && o.weekStart===weekStart);
  if(ov) return ov.discountPercent;
  // 2) Senão, usa a linha do tempo do desconto padrão: pega o valor que estava em vigor
  // naquela semana (não o valor atual), pra mudanças não afetarem semanas passadas.
  const history = STATE.clientDiscountHistory.filter(h=>h.clientId===client.id && (!h.effectiveFromWeek || h.effectiveFromWeek<=weekStart));
  if(history.length===0) return client.discount||0;
  history.sort((a,b)=>(a.effectiveFromWeek||'0000-00-00').localeCompare(b.effectiveFromWeek||'0000-00-00'));
  return history[history.length-1].discountPercent;
}
// Calcula o valor do desconto em cima de um resultado. Pra cliente normal, o desconto
// incide quando ele PERDE (resultado negativo). Pra conta de Descarga é o contrário:
// como você é o "cliente" dentro do sistema do parceiro, o desconto incide quando o
// saldo da descarga fica POSITIVO (que é quando você deve pra ele).
function computeDescontoAmount(client, resultado, weekStart){
  const pct = getWeekDiscount(client, weekStart);
  if(pct<=0) return 0;
  if(client.isDescarga){
    return resultado>0 ? resultado*pct/100 : 0;
  }
  return resultado<0 ? Math.abs(resultado)*pct/100 : 0;
}
// Junta resultado + desconto no sentido certo. Cliente normal: o desconto é um benefício
// PARA ELE, então soma (amortece a perda dele). Conta de Descarga: o desconto é um
// benefício PRA VOCÊ (não pro parceiro), então subtrai do saldo dele.
function applyDescontoSign(client, resultado, desconto){
  return client.isDescarga ? (resultado - desconto) : (resultado + desconto);
}

// Comissionados ativos de um cliente numa semana: se existir QUALQUER sobrescrita
// manual pra essa semana, ela substitui por completo a lista (uma linha com
// commissionerId nulo representa "sem comissionado nessa semana"). Sem sobrescrita,
// usa a linha do tempo dos vínculos (só entram os que já estavam em vigor naquela semana).
function getActiveCommissionersForWeek(clientId, weekStart){
  const overrides = STATE.clientWeekCommissioners.filter(o=>o.clientId===clientId && o.weekStart===weekStart);
  if(overrides.length>0){
    return overrides.filter(o=>o.commissionerId).map(o=>({commissionerId:o.commissionerId, percent:o.percent||0}));
  }
  const applicable = STATE.commissionerClients.filter(l=>l.clientId===clientId && (!l.effectiveFromWeek || l.effectiveFromWeek<=weekStart));
  const byCommissioner = {};
  applicable.forEach(l=>{
    const existing = byCommissioner[l.commissionerId];
    if(!existing || (l.effectiveFromWeek||'0000-00-00') > (existing.effectiveFromWeek||'0000-00-00')){
      byCommissioner[l.commissionerId] = l;
    }
  });
  return Object.values(byCommissioner).map(l=>({commissionerId:l.commissionerId, percent:l.percent}));
}
function grossLossForWeek(clientId, weekStart){
  const tickets = STATE.tickets.filter(t=>t.clientId===clientId && ticketWeek(t)===weekStart && ticketResult(t)!=='pending' && ticketResult(t)!=='void');
  const resultado = tickets.reduce((s,t)=>s+ticketProfit(t),0);
  return resultado<0 ? Math.abs(resultado) : 0;
}
function computeCommissionAmount(clientId, percent, weekStart){
  return grossLossForWeek(clientId, weekStart) * (percent/100);
}

// ---------- PARCERIAS (sócio do resultado do cliente) ----------
// Regra: cada APOSTA usa o vínculo de parceria vigente para ela:
//  - o vínculo precisa valer na semana da aposta (effectiveFromWeek <= semana; vazio = sempre);
//  - se o vínculo tem startAt (momento em que foi feito), ele NÃO vale para apostas lançadas antes disso — assim uma
//    parceria nova nunca pega apostas antigas, nem as de semanas passadas que só foram resolvidas depois;
//  - entre os vínculos válidos do mesmo parceiro, vale o mais recente (semana de vigência, depois o momento).
// Vínculos antigos (sem startAt) funcionam como sempre funcionaram: a % da semana vale para todas as apostas dela.
function partnerLinkFor(clientId, partnerId, weekStart, createdAt){
  const created = createdAt ? Date.parse(createdAt) : NaN;
  let best = null, bestKey = '';
  STATE.partnerClients.forEach(l=>{
    if(l.clientId!==clientId || l.partnerId!==partnerId) return;
    if(l.effectiveFromWeek && l.effectiveFromWeek>weekStart) return;
    const st = l.startAt ? Date.parse(l.startAt) : NaN;
    if(!isNaN(st) && !isNaN(created) && st>created) return;
    const key = (l.effectiveFromWeek||'0000-00-00')+'|'+String(isNaN(st)?0:st).padStart(16,'0');
    if(!best || key>bestKey){ best = l; bestKey = key; }
  });
  return best;
}
// Parceiros ativos de um cliente numa semana. Cada item: {partnerId, percent (a % mais recente), segs:[{percent, tickets}]}
function getActivePartnersForWeek(clientId, weekStart){
  const tickets = STATE.tickets.filter(t=>t.clientId===clientId && ticketWeek(t)===weekStart && ticketResult(t)!=='void');
  const ids = Array.from(new Set(STATE.partnerClients.filter(l=>l.clientId===clientId).map(l=>l.partnerId)));
  const out = [];
  ids.forEach(pid=>{
    const groups = {};
    tickets.forEach(t=>{
      const l = partnerLinkFor(clientId, pid, weekStart, t.createdAt);
      if(l){ (groups[l.id] = groups[l.id] || {link:l, tickets:[]}).tickets.push(t); }
    });
    if(tickets.length===0){
      const l = partnerLinkFor(clientId, pid, weekStart, null);
      if(l && !l.startAt) groups[l.id] = {link:l, tickets:[]};
    }
    const gl = Object.values(groups);
    if(!gl.length) return;
    let latest = gl[0].link;
    gl.forEach(g=>{ const a = (g.link.effectiveFromWeek||'')+'|'+(g.link.startAt||''), b = (latest.effectiveFromWeek||'')+'|'+(latest.startAt||''); if(a>b) latest = g.link; });
    out.push({partnerId:pid, percent:latest.percent, segs:gl.map(g=>({percent:g.link.percent, tickets:g.tickets}))});
  });
  return out;
}
function owedForTickets(clientId, weekStart, tickets){
  const cl = STATE.clients.find(c=>c.id===clientId);
  if(!cl) return 0;
  const done = tickets.filter(t=>ticketResult(t)!=='pending' && ticketResult(t)!=='void');
  const res = done.reduce((s,t)=>s+ticketProfit(t),0);
  return -applyDescontoSign(cl, res, computeDescontoAmount(cl, res, weekStart));
}
function partnerSegs(clientId, a, weekStart){
  if(a && typeof a==='object') return a.segs;
  return [{percent:a, tickets: STATE.tickets.filter(t=>t.clientId===clientId && ticketWeek(t)===weekStart)}];
}
// Parte do parceiro no resultado da semana, já com o desconto do cliente.
// Positivo = você paga pro parceiro (o cliente perdeu: ele leva a % do que sobrou pra você).
// Negativo = o parceiro paga pra você (o cliente ganhou: ele banca a mesma % do ganho).
// 'a' é o item de getActivePartnersForWeek (ou só um número de %, que vale para a semana toda).
function computePartnerShare(clientId, a, weekStart){
  return partnerSegs(clientId, a, weekStart).reduce((s,sg)=>s + owedForTickets(clientId, weekStart, sg.tickets)*(sg.percent/100), 0);
}
// Detalhe da parte do parceiro numa semana, no ponto de vista DELE (positivo = ele recebe):
//  - resultadoCliente: resultado do cliente (só das apostas que contam para ele; negativo = cliente perdeu)
//  - bruto: a % dele em cima do resultado bruto (cliente perdeu 1.000 a 30% => +300; ganhou 1.000 => -300)
//  - desconto: a parte dele no desconto dado ao cliente (só existe quando o cliente perde)
//  - liquido: bruto - desconto (é o mesmo valor de computePartnerShare)
function computePartnerBreakdown(clientId, a, weekStart){
  let resultadoCliente = 0, bruto = 0, volume = 0;
  partnerSegs(clientId, a, weekStart).forEach(sg=>{
    const done = sg.tickets.filter(t=>ticketResult(t)!=='pending' && ticketResult(t)!=='void');
    const r = done.reduce((s,t)=>s+ticketProfit(t),0);
    resultadoCliente += r; bruto += -r*(sg.percent/100); volume += done.reduce((s,t)=>s+t.stake,0);
  });
  const liquido = computePartnerShare(clientId, a, weekStart);
  return {resultadoCliente, bruto, desconto: bruto - liquido, liquido, volume};
}
