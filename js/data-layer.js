// O Supabase/PostgREST limita cada requisição a um número máximo de linhas (por padrão, 1000 —
// configurável em Project Settings > API > Max Rows, mas o código não deve depender disso).
// Sem paginação, uma tabela que passa desse teto simplesmente perde as linhas mais novas (as que
// ficam depois do corte, numa consulta ordenada crescente) — foi exatamente isso que fez apostas
// novas "sumirem" ao atualizar a página depois que a tabela 'tickets' passou de 1000 linhas.
// Esta função busca TODAS as linhas, avançando em blocos, não importa quantas existam.
async function fetchAllRows(table, orderColumn){
  const PAGE_SIZE = 1000;
  let allRows = [];
  let from = 0;
  while(true){
    let q = supabaseClient.from(table).select('*');
    if(orderColumn) q = q.order(orderColumn);
    const {data, error} = await q.range(from, from + PAGE_SIZE - 1);
    if(error) return {data: null, error};
    allRows = allRows.concat(data || []);
    if(!data || data.length < PAGE_SIZE) break;
    from += PAGE_SIZE;
  }
  return {data: allRows, error: null};
}

// Converte as linhas cruas do banco (ou do link público) para o STATE usado pelas telas.
function mapCoreRows(clients, tickets, settlements, withdrawals, transactions, commissioners, commissionerClients, weekDiscounts, weekCommissioners, discountHistory){
  STATE.clients = (clients||[]).map(c=>({id:c.id, name:c.name, code:c.code, discount:parseFloat(c.discount)||0, phone:c.phone||'', isDescarga:c.is_descarga||false, waGroupId:c.wa_group_id||null}));
  STATE.tickets = (tickets||[]).map(t=>({
    id:t.id, clientId:t.client_id, date:t.date, time: t.time ? t.time.slice(0,5) : null,
    stake: parseFloat(t.stake), odds: t.odds!=null ? parseFloat(t.odds) : null, matches: (t.matches||[]).map(m=>(m && typeof m.selection==='string') ? {...m, selection: ouToPt(m.selection)} : m),
    createdAt: t.created_at, ticketNumber: t.ticket_number,
    createdBy: t.created_by||null, conferido: t.conferido||false, conferidoAt: t.conferido_at||null, conferidoBy: t.conferido_by||null, printPath: t.print_path||null, weekOverride: t.week_override||null, freebet: t.freebet===true
  }));
  STATE.settlements = (settlements||[]).map(s=>({
    id:s.id, clientId:s.client_id, weekStart:s.week_start, amount:parseFloat(s.amount), paidAt:s.paid_at, excluded:s.excluded||false, createdBy:s.created_by||null
  }));
  STATE.withdrawals = (withdrawals||[]).map(w=>({
    id:w.id, amount:parseFloat(w.amount), description:w.description||'', createdAt:w.created_at, excluded:w.excluded||false, createdBy:w.created_by||null
  }));
  STATE.transactions = (transactions||[]).map(t=>({
    id:t.id, type:t.type, category:t.category||'', description:t.description||'', amount:parseFloat(t.amount), date:t.date, createdAt:t.created_at, clientId:t.client_id||null, excluded:t.excluded||false, createdBy:t.created_by||null, commissionerId:t.commissioner_id||null, partnerId:t.partner_id||null, weekStart:t.week_start||null
  }));
  STATE.commissioners = (commissioners||[]).map(c=>({id:c.id, name:c.name, phone:c.phone||'', code:c.code||''}));
  STATE.commissionerClients = (commissionerClients||[]).map(cc=>({
    id:cc.id, commissionerId:cc.commissioner_id, clientId:cc.client_id, percent:parseFloat(cc.percent)||0, effectiveFromWeek:cc.effective_from_week||null
  }));
  STATE.clientWeekDiscounts = (weekDiscounts||[]).map(d=>({
    id:d.id, clientId:d.client_id, weekStart:d.week_start, discountPercent:parseFloat(d.discount_percent)||0
  }));
  STATE.clientWeekCommissioners = (weekCommissioners||[]).map(w=>({
    id:w.id, clientId:w.client_id, weekStart:w.week_start, commissionerId:w.commissioner_id||null, percent:w.percent!=null?parseFloat(w.percent):null
  }));
  STATE.clientDiscountHistory = (discountHistory||[]).map(h=>({
    id:h.id, clientId:h.client_id, discountPercent:parseFloat(h.discount_percent)||0, effectiveFromWeek:h.effective_from_week||null
  }));
}


// ---------- LINKS PÚBLICOS (cliente, comissionado, parceiro, encontro) ----------
// Quem abre um link público NÃO está logado: em vez de baixar o banco inteiro, pede ao servidor (função public_scope)
// só os dados daquele link. Depois que o SQL de segurança for rodado, esse é o único caminho aberto para visitantes.
function publicScopeFromHash(){
  const h = window.location.hash || '';
  let m;
  if((m = h.match(/cliente=([a-zA-Z0-9]+)/))) return {kind:'cliente', code:m[1]};
  if((m = h.match(/comissionado=([a-zA-Z0-9]+)/))) return {kind:'comissionado', code:m[1]};
  if((m = h.match(/encontro=([a-zA-Z0-9]+)/))) return {kind:'encontro', code:m[1]};
  if((m = h.match(/parceiro=([a-zA-Z0-9]+)/))) return {kind:'parceiro', code:m[1]};
  return null;
}
async function loadPublicScope(scope){
  const {data, error} = await supabaseClient.rpc('public_scope', {p_kind: scope.kind, p_code: scope.code});
  if(error){
    // função ainda não criada no banco (antes de rodar o SQL): usa o modo antigo
    const legacy = /Could not find the function|PGRST202|function public\.public_scope/i.test(error.message||'');
    return {ok:false, legacy, error: error.message};
  }
  const R = data || {};
  mapCoreRows(R.clients||[], R.tickets||[], R.settlements||[], [], R.transactions||[], R.commissioners||[], R.commissioner_clients||[], R.client_week_discount||[], R.client_week_commissioners||[], R.client_discount_history||[]);
  STATE.partners = (R.partners||[]).map(p=>({id:p.id, name:p.name, phone:'', code:p.code||''}));
  STATE.partnerClients = (R.partner_clients||[]).map(pc=>({id:pc.id, partnerId:pc.partner_id, clientId:pc.client_id, percent:parseFloat(pc.percent)||0, effectiveFromWeek:pc.effective_from_week||null, startAt:pc.start_at||null}));
  STATE.accountMeetings = (R.account_meetings||[]).map(x=>({id:x.id, name:x.name||'', code:x.code||'', clientIds:Array.isArray(x.client_ids)?x.client_ids:[], extras:Array.isArray(x.extras)?x.extras:[], createdAt:x.created_at}));
  STATE.accountMeetingsOk = true;
  STATE.profiles = []; STATE.whatsappGroups = []; STATE.botValidators = []; STATE.botGroups = []; STATE.botStatus = null;
  return {ok:true};
}

async function loadState(){
  LOAD_ERROR = null;
  if(!SESSION){
    const scope = publicScopeFromHash();
    if(scope){
      try{
        const r = await loadPublicScope(scope);
        if(r.ok) return;
        if(!r.legacy){ LOAD_ERROR = 'link público: '+(r.error || 'erro ao carregar'); return; }
      }catch(e){ LOAD_ERROR = (e && e.message) || 'erro de conexão'; return; }
      // r.legacy: continua abaixo no modo antigo (só até o SQL de segurança ser rodado)
    } else {
      return;   // tela de login: nada para carregar antes de entrar
    }
  }
  try{
    const [{data: clients, error: err1}, {data: tickets, error: err2}, {data: settlements, error: err3}, {data: withdrawals, error: err4}, {data: transactions, error: err5}, {data: commissioners, error: err6}, {data: commissionerClients, error: err7}, {data: weekDiscounts, error: err8}, {data: weekCommissioners, error: err9}, {data: discountHistory, error: err10}, {data: profiles, error: err11}, {data: whatsappGroups, error: err12}, {data: partners, error: err13}, {data: partnerClients, error: err14}, {data: botValidators, error: err15}] = await Promise.all([
      fetchAllRows('clients', 'created_at'),
      fetchAllRows('tickets', 'created_at'),
      fetchAllRows('settlements', 'paid_at'),
      fetchAllRows('withdrawals', 'created_at'),
      fetchAllRows('transactions', 'date'),
      fetchAllRows('commissioners', 'created_at'),
      fetchAllRows('commissioner_clients', 'created_at'),
      fetchAllRows('client_week_discount'),
      fetchAllRows('client_week_commissioners'),
      fetchAllRows('client_discount_history'),
      fetchAllRows('profiles'),
      fetchAllRows('whatsapp_groups', 'created_at'),
      fetchAllRows('partners', 'created_at'),
      fetchAllRows('partner_clients', 'created_at'),
      fetchAllRows('bot_validators', 'created_at')
    ]);
    if(err1 || err2 || err3 || err4 || err5 || err6 || err7 || err8 || err9 || err10){
      LOAD_ERROR = (err1||err2||err3||err4||err5||err6||err7||err8||err9||err10).message || 'erro desconhecido';
      return;
    }
    // profiles e whatsapp_groups são opcionais (só existem depois de rodar a migração correspondente)
    // — não travam o sistema se ainda não existirem.
    STATE.profiles = (!err11 && profiles) ? profiles.map(p=>({id:p.id, name:p.name, monitorar:p.monitorar!==false})) : [];
    STATE.whatsappGroups = (!err12 && whatsappGroups) ? whatsappGroups.map(g=>({id:g.id, name:g.name})) : [];
    // validadores do robô de WhatsApp (opcional até rodar o SQL do robô)
    STATE.botValidatorsOk = !err15;
    STATE.botValidators = (!err15 && botValidators) ? botValidators.map(v=>({id:v.id, name:v.name||'', phone:v.phone||'', monitorar:v.monitorar!==false})) : [];
    // partners / partner_clients (Parcerias) também são opcionais até rodar a migração.
    STATE.partners = (!err13 && partners) ? partners.map(p=>({id:p.id, name:p.name, phone:p.phone||'', code:p.code||''})) : [];
    STATE.partnerClients = (!err14 && partnerClients) ? partnerClients.map(pc=>({id:pc.id, partnerId:pc.partner_id, clientId:pc.client_id, percent:parseFloat(pc.percent)||0, effectiveFromWeek:pc.effective_from_week||null, startAt:pc.start_at||null})) : [];
    // status do robô (opcional até rodar o SQL do status)
    try{
      const {data: bs, error: bse} = await supabaseClient.from('bot_status').select('*').eq('id','main').maybeSingle();
      STATE.botStatusOk = !bse; STATE.botStatus = (!bse && bs) ? bs : null;
    }catch(e){ STATE.botStatusOk = false; STATE.botStatus = null; }
    // grupos de WhatsApp que o robô enxerga (opcional até rodar o SQL do vínculo)
    try{
      const {data: bg, error: bge} = await fetchAllRows('bot_groups', 'name');
      STATE.botGroupsOk = !bge;
      STATE.botGroups = (!bge && bg) ? bg.map(g=>({id:g.wa_group_id, name:g.name||''})).sort((a,b)=>a.name.localeCompare(b.name,'pt-BR')) : [];
    }catch(e){ STATE.botGroupsOk = false; STATE.botGroups = []; }
    // encontros de contas (opcional até rodar o SQL)
    try{
      const {data: am, error: ame} = await fetchAllRows('account_meetings', 'created_at');
      STATE.accountMeetingsOk = !ame;
      STATE.accountMeetings = (!ame && am) ? am.map(x=>({id:x.id, name:x.name||'', code:x.code||'', clientIds:Array.isArray(x.client_ids)?x.client_ids:[], extras:Array.isArray(x.extras)?x.extras:[], createdAt:x.created_at})) : [];
    }catch(e){ STATE.accountMeetingsOk = false; STATE.accountMeetings = []; }
    mapCoreRows(clients, tickets, settlements, withdrawals, transactions, commissioners, commissionerClients, weekDiscounts, weekCommissioners, discountHistory);
  }catch(e){
    LOAD_ERROR = (e && e.message) || 'erro de conexão';
  }
}

