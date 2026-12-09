function getSettlementsFor(clientId, weekStart){
  return STATE.settlements.filter(s=>s.clientId===clientId && s.weekStart===weekStart && !s.excluded);
}
function getAllSettlementsForClient(clientId){
  return STATE.settlements.filter(s=>s.clientId===clientId && !s.excluded).reduce((s,x)=>s+x.amount,0);
}
// Quanto já foi efetivamente pago de comissão pra esse comissionado, naquela semana
// (soma as despesas tipo "Comissão" ligadas a ele pela semana — mesmo mecanismo usado
// tanto no botão do Financeiro > Comissões quanto no botão da aba Parceiros).
function getComissaoPagaSemana(commissionerId, weekStart){
  return STATE.transactions.filter(t=>t.type==='despesa' && t.commissionerId===commissionerId && t.weekStart===weekStart && !t.excluded).reduce((s,x)=>s+x.amount,0);
}
// Quanto já foi acertado com um parceiro (Parceria) numa semana, do ponto de vista do parceiro:
// despesas (você pagou a ele) menos receitas (ele pagou a você). Mesmo mecanismo das comissões.
function getParceriaAcertadaSemana(partnerId, weekStart){
  const list = STATE.transactions.filter(t=>t.partnerId===partnerId && t.weekStart===weekStart && !t.excluded);
  const pago = list.filter(t=>t.type==='despesa').reduce((s,x)=>s+x.amount,0);
  const recebido = list.filter(t=>t.type==='receita').reduce((s,x)=>s+x.amount,0);
  return pago - recebido;
}
// Saldo contínuo (perspectiva admin, positivo = cliente deve) de todas as apostas já
// resolvidas + saldo em aberto, descontando tudo que já foi pago em qualquer semana.
// excludeWeek (opcional) tira uma semana específica do cálculo das apostas — usado no
// fechamento pra separar "saldo da semana" do "saldo anterior".
// Com excludeWeek: devolve o saldo ANTERIOR àquela semana — só entram as semanas ANTES dela (nunca a própria nem as
// semanas seguintes) e só os pagamentos que não pertencem a ela nem a semanas posteriores.
function computeContinuousBalance(clientId, excludeWeek){
  const cl = STATE.clients.find(c=>c.id===clientId);
  const resolvedTickets = STATE.tickets.filter(t=>t.clientId===clientId && ticketResult(t)!=='pending' && ticketResult(t)!=='void' && (!excludeWeek || ticketWeek(t)<excludeWeek));
  const weekGroups = {};
  resolvedTickets.forEach(t=>{
    const wk = ticketWeek(t);
    (weekGroups[wk] = weekGroups[wk]||[]).push(t);
  });
  let totalBetAdmin = 0;
  Object.entries(weekGroups).forEach(([wk, list])=>{
    const descontoPct = cl ? getWeekDiscount(cl, wk) : 0;
    const resultadoW = list.reduce((s,t)=>s+ticketProfit(t),0);
    const descontoW = cl ? computeDescontoAmount(cl, resultadoW, wk) : 0;
    totalBetAdmin += -(cl ? applyDescontoSign(cl, resultadoW, descontoW) : resultadoW);
  });
  const emAbertoAmount = STATE.transactions.filter(t=>t.type==='em_aberto' && t.clientId===clientId && !t.excluded).reduce((s,x)=>s+x.amount,0);
  const totalOwed = totalBetAdmin + emAbertoAmount;
  // Pagamentos presos à semana excluída ficam de fora: eles pertencem àquela semana (aparecem no "saldo da semana"
  // do fechamento), e não ao saldo anterior. O total geral continua o mesmo.
  const totalPaid = STATE.settlements.filter(x=>x.clientId===clientId && !x.excluded && !(excludeWeek && x.weekStart && x.weekStart>=excludeWeek)).reduce((a,x)=>a+x.amount,0);
  return totalOwed - totalPaid;
}
// Soma dos pagamentos/baixas presos a UMA semana específica daquele cliente ("Marcar como pago" da semana).
function getWeekSettlementsSum(clientId, weekStart){
  return STATE.settlements.filter(x=>x.clientId===clientId && !x.excluded && x.weekStart===weekStart).reduce((a,x)=>a+x.amount,0);
}
// Devolve o valor (perspectiva admin: positivo = você deve receber) que UMA semana
// específica de UM cliente gerou sozinha, sem misturar com o saldo de outras semanas.
function computeWeekOwedAmount(clientId, weekStart){
  const cl = STATE.clients.find(c=>c.id===clientId);
  if(!cl) return 0;
  const tickets = STATE.tickets.filter(t=>t.clientId===clientId && ticketWeek(t)===weekStart && ticketResult(t)!=='pending' && ticketResult(t)!=='void');
  const resultadoW = tickets.reduce((s,t)=>s+ticketProfit(t),0);
  const descontoW = computeDescontoAmount(cl, resultadoW, weekStart);
  return -applyDescontoSign(cl, resultadoW, descontoW);
}

// ---------- CAIXA: só a parte financeira real (o que de fato entrou/saiu) ----------
// As quatro fontes de dinheiro de verdade no sistema. "em_aberto" NUNCA entra aqui —
// é só um marcador de dívida antiga do cliente, não é caixa.
function caixaTotalCalc(){
  const entradasClientes = STATE.settlements.filter(x=>!x.excluded).reduce((s,x)=>s+x.amount,0);
  const retiradas = STATE.withdrawals.filter(x=>!x.excluded).reduce((s,x)=>s+x.amount,0);
  const receitas = STATE.transactions.filter(t=>t.type==='receita' && !t.excluded).reduce((s,x)=>s+x.amount,0);
  const despesas = STATE.transactions.filter(t=>t.type==='despesa' && !t.excluded).reduce((s,x)=>s+x.amount,0);
  return entradasClientes - retiradas + receitas - despesas;
}
// Todas as movimentações reais de caixa, unificadas numa lista só, ordenável por data.
// Inclui as excluídas (marcadas, não removidas de verdade) pra manter auditoria completa.
function getAllCaixaMovements(){
  const list = [];
  STATE.settlements.forEach(s=>{
    list.push({kind:'baixa', id:s.id, date:(s.paidAt||'').slice(0,10), amount:s.amount, excluded:s.excluded, clientId:s.clientId, weekStart:s.weekStart, paidAt:s.paidAt});
  });
  STATE.withdrawals.forEach(w=>{
    list.push({kind:'retirada', id:w.id, date:(w.createdAt||'').slice(0,10), amount:-w.amount, excluded:w.excluded, description:w.description, createdAt:w.createdAt});
  });
  STATE.transactions.filter(t=>t.type==='receita'||t.type==='despesa').forEach(t=>{
    list.push({kind:t.type, id:t.id, date:t.date, amount: t.type==='despesa' ? -t.amount : t.amount, excluded:t.excluded, description:t.description, category:t.category, clientId:t.clientId, createdAt:t.createdAt});
  });
  return list.sort((a,b)=> (b.date||'').localeCompare(a.date||'') || (b.createdAt||b.paidAt||'').localeCompare(a.createdAt||a.paidAt||''));
}
// Caixa acumulado até ANTES da semana informada (não inclui movimentações dela).
function computeCaixaBeforeWeek(weekStart){
  const before = (d)=> d && d < weekStart;
  const entradasClientes = STATE.settlements.filter(x=>!x.excluded && before((x.paidAt||'').slice(0,10))).reduce((s,x)=>s+x.amount,0);
  const retiradas = STATE.withdrawals.filter(x=>!x.excluded && before((x.createdAt||'').slice(0,10))).reduce((s,x)=>s+x.amount,0);
  const receitas = STATE.transactions.filter(t=>t.type==='receita' && !t.excluded && before(t.date)).reduce((s,x)=>s+x.amount,0);
  const despesas = STATE.transactions.filter(t=>t.type==='despesa' && !t.excluded && before(t.date)).reduce((s,x)=>s+x.amount,0);
  return entradasClientes - retiradas + receitas - despesas;
}
// Só o que se moveu DURANTE a semana informada (entradas/saídas reais, nada de projeção).
function computeCaixaMovementForWeek(weekStart){
  const weekEnd = shiftWeek(weekStart, 6);
  const inWeek = (d)=> d && d>=weekStart && d<=weekEnd;
  const settlementsW = STATE.settlements.filter(s=>!s.excluded && inWeek((s.paidAt||'').slice(0,10)));
  const withdrawalsW = STATE.withdrawals.filter(w=>!w.excluded && inWeek((w.createdAt||'').slice(0,10)));
  const receitasW = STATE.transactions.filter(t=>t.type==='receita' && !t.excluded && inWeek(t.date));
  const despesasW = STATE.transactions.filter(t=>t.type==='despesa' && !t.excluded && inWeek(t.date));
  const entradas = settlementsW.reduce((s,x)=>s+x.amount,0) + receitasW.reduce((s,x)=>s+x.amount,0);
  const saidas = withdrawalsW.reduce((s,x)=>s+x.amount,0) + despesasW.reduce((s,x)=>s+x.amount,0);
  return {entradas, saidas, liquido: entradas-saidas, settlementsW, withdrawalsW, receitasW, despesasW};
}

// Refaz o saldo devedor de UM cliente do zero, número por número (apostas de cada semana,
// saldo em aberto, baixas já pagas) e compara com o valor que o sistema mostra de verdade.
// Usada tanto no diagnóstico individual do cliente quanto no diagnóstico geral (todos de
// uma vez), garantindo que os dois usem exatamente a mesma conta.
function computeClientReconciliation(cl){
  const clientTickets = STATE.tickets.filter(t=>t.clientId===cl.id);
  const weeksSet = new Set(clientTickets.map(t=>ticketWeek(t)));
  const weeks = Array.from(weeksSet).sort().reverse();

  let totalBetAdmin = 0;
  const weekBlocks = weeks.map(wk=>{
    const resolvedTickets = clientTickets.filter(t=>ticketWeek(t)===wk && ticketResult(t)!=='pending' && ticketResult(t)!=='void');
    const pendingTickets = clientTickets.filter(t=>ticketWeek(t)===wk && ticketResult(t)==='pending');
    const voidTickets = clientTickets.filter(t=>ticketWeek(t)===wk && ticketResult(t)==='void');
    const resultado = resolvedTickets.reduce((s,t)=>s+ticketProfit(t),0);

    const weekOverride = STATE.clientWeekDiscounts.find(o=>o.clientId===cl.id && o.weekStart===wk);
    let descontoOrigem;
    if(weekOverride){
      descontoOrigem = 'sobrescrita manual dessa semana';
    } else {
      const history = STATE.clientDiscountHistory.filter(h=>h.clientId===cl.id && (!h.effectiveFromWeek || h.effectiveFromWeek<=wk)).sort((a,b)=>(a.effectiveFromWeek||'0000-00-00').localeCompare(b.effectiveFromWeek||'0000-00-00'));
      const chosen = history[history.length-1];
      descontoOrigem = chosen ? `padrão do cliente, vigente desde ${chosen.effectiveFromWeek?weekLabel(chosen.effectiveFromWeek):'sempre'}` : 'nenhum desconto configurado';
    }
    const descontoPct = getWeekDiscount(cl, wk);
    const desconto = computeDescontoAmount(cl, resultado, wk);
    const liquido = applyDescontoSign(cl, resultado, desconto);
    totalBetAdmin += -liquido;

    const weekCommOverride = STATE.clientWeekCommissioners.filter(o=>o.clientId===cl.id && o.weekStart===wk);
    const activeCommissioners = getActiveCommissionersForWeek(cl.id, wk);
    const comissaoDetalhe = activeCommissioners.map(a=>{
      const cm = STATE.commissioners.find(c=>c.id===a.commissionerId);
      return {name: cm?cm.name:'?', percent:a.percent, amount: computeCommissionAmount(cl.id, a.percent, wk)};
    });
    const comissaoOrigem = weekCommOverride.length>0 ? 'sobrescrita manual dessa semana' : 'vínculo padrão (linha do tempo)';

    return {wk, resolvedTickets, pendingTickets, voidTickets, resultado, descontoPct, descontoOrigem, desconto, liquido, comissaoDetalhe, comissaoOrigem};
  });

  const emAberto = STATE.transactions.filter(t=>t.type==='em_aberto' && t.clientId===cl.id);
  const emAbertoTotal = emAberto.filter(t=>!t.excluded).reduce((s,x)=>s+x.amount,0);

  const settlements = STATE.settlements.filter(s=>s.clientId===cl.id).sort((a,b)=>(a.paidAt||'').localeCompare(b.paidAt||''));
  const totalPago = settlements.filter(s=>!s.excluded).reduce((s,x)=>s+x.amount,0);

  const totalDevidoBruto = totalBetAdmin + emAbertoTotal;
  const saldoFinalManual = totalDevidoBruto - totalPago;
  const saldoFinalReal = computeContinuousBalance(cl.id, null);
  const diferenca = saldoFinalManual - saldoFinalReal;
  const bateuOk = Math.abs(diferenca) < 0.01;

  return {weekBlocks, emAberto, emAbertoTotal, settlements, totalPago, totalBetAdmin, totalDevidoBruto, saldoFinalManual, saldoFinalReal, diferenca, bateuOk};
}

// ---------- IMAGEM DE FECHAMENTO ----------
function roundRect(ctx,x,y,w,h,r){
  ctx.beginPath();
  ctx.moveTo(x+r,y);
  ctx.arcTo(x+w,y,x+w,y+h,r);
  ctx.arcTo(x+w,y+h,x,y+h,r);
  ctx.arcTo(x,y+h,x,y,r);
  ctx.arcTo(x,y,x+w,y,r);
  ctx.closePath();
}

// ---------- CONTROLE FINANCEIRO POR CLIENTE (abatimento da dívida mais antiga primeiro) ----------
// Junta TODAS as baixas do cliente num bolo só (não importa a qual semana foram presas) e abate das semanas
// da mais antiga para a mais nova. O saldo em aberto (dívida antiga) entra como o item mais antigo de todos.
// Perspectiva sua: positivo = o cliente deve a você. Soma de tudo bate com computeContinuousBalance.
function computeClientLedger(clientId, extra){
  const cl = STATE.clients.find(c=>c.id===clientId);
  const itens = [];
  const emAberto = STATE.transactions.filter(t=>t.type==='em_aberto' && t.clientId===clientId && !t.excluded).reduce((s,x)=>s+x.amount,0);
  if(Math.abs(emAberto)>=0.005) itens.push({key:'aberto', wk:null, label:'Saldo anterior (em aberto)', owed:emAberto});
  const weeks = Array.from(new Set(STATE.tickets.filter(t=>t.clientId===clientId).map(t=>ticketWeek(t)))).sort();
  weeks.forEach(wk=>{
    const owed = cl ? computeWeekOwedAmount(clientId, wk) : 0;
    if(Math.abs(owed)>=0.005) itens.push({key:wk, wk, label:null, owed});
  });
  const sets = STATE.settlements.filter(x=>x.clientId===clientId && !x.excluded).map(x=>({amount:x.amount, weekStart:x.weekStart||null}));
  (extra||[]).forEach(x=>sets.push({amount:x.amount, weekStart:x.weekStart||null}));
  const totalPago = sets.reduce((a,x)=>a+x.amount,0);
  // 1) baixa dada numa semana específica (week_start) abate ESSA semana primeiro; o que passar do valor dela volta pro bolo geral
  let pool = 0;
  const alvo = {};
  sets.forEach(x=>{
    const it = x.weekStart ? itens.find(i=>i.wk===x.weekStart) : null;
    if(it) alvo[it.key] = (alvo[it.key]||0) + x.amount; else pool += x.amount;
  });
  itens.forEach(it=>{
    const t = alvo[it.key]||0; let a = 0;
    if(it.owed>0 && t>0) a = Math.min(t, it.owed);
    else if(it.owed<0 && t<0) a = Math.max(t, it.owed);
    it.pago = a; pool += (t - a);
  });
  // 2) o bolo geral (baixas sem semana + sobras) abate da semana mais antiga para a mais nova
  itens.forEach(it=>{
    const falta = it.owed - it.pago; let a = 0;
    if(falta>0 && pool>0) a = Math.min(pool, falta);
    else if(falta<0 && pool<0) a = Math.max(pool, falta);
    it.pago += a; pool -= a; it.restante = it.owed - it.pago;
  });
  const totalOwed = itens.reduce((s,i)=>s+i.owed,0);
  return {itens, totalOwed, totalPago, credito: pool, restante: totalOwed - totalPago, byWeek: Object.fromEntries(itens.filter(i=>i.wk).map(i=>[i.wk, i]))};
}
// Simula uma baixa nova (valor com sinal: + recebido / − pago), opcionalmente presa a uma semana, sem gravar nada.
function simulateSettlement(clientId, amount, weekStart){
  const L0 = computeClientLedger(clientId);
  const L1 = computeClientLedger(clientId, [{amount, weekStart: weekStart||null}]);
  const out = [];
  L1.itens.forEach((it,i)=>{
    const before = L0.itens[i];
    const a = it.pago - (before ? before.pago : 0);
    if(Math.abs(a)>=0.005) out.push({...it, abate:a, ficaria: it.restante});
  });
  return {abates: out, sobra: L1.credito, antes: L0.restante, depois: L1.restante};
}
