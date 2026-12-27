import {labels,indiaToday,leadsCsv} from './admin-utils.mjs';
const $ = id => document.getElementById(id);
let page=1, rows=[], total=0, current=null, baseline='', listController, detailController;
let pendingLeadId=null;
const today=indiaToday();
function node(tag,text,cls) {const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;}
function date(value) {if(!value)return '—';return new Intl.DateTimeFormat('en-IN',{day:'numeric',month:'short',year:'numeric',timeZone:'Asia/Kolkata'}).format(new Date(value.length===10 ? value+'T12:00:00+05:30' : value));}
function filterValues(){return new URLSearchParams(new FormData($('filters')));}
function due(l){return l.follow_up_date && l.follow_up_date<=today && !['won','lost'].includes(l.status);}
async function api(path,options={}) {
  const response=await fetch(path,{credentials:'same-origin',cache:'no-store',...options,signal:options.signal ? AbortSignal.any([options.signal,AbortSignal.timeout(15000)]) : AbortSignal.timeout(15000)});
  if(!response.headers.get('content-type')?.includes('application/json'))throw Object.assign(Error('Sign in through Cloudflare Access, then reload this page.'),{code:'sign_in'});
  const data=await response.json();if(!response.ok)throw Object.assign(Error(data.error||'Request failed.'),{code:data.code,status:response.status});return data;
}
async function load() {
  listController?.abort();const controller=listController=new AbortController();
  $('notice').textContent='Loading enquiries…';$('notice').className='notice';$('refresh').disabled=true;
  try {
    const query=filterValues();query.set('page',page);
    const result=await api('/api/admin/leads?'+query,{signal:controller.signal});
    if(controller.signal.aborted)return;
    rows=result.leads;total=result.total;
    $('gate').hidden=true;$('workspace').hidden=false;$('account').textContent=result.adminEmail;
    const counts=Object.fromEntries(result.summary.map(row=>[row.status,row.count]));
    $('totalStat').textContent=result.summary.reduce((n,row)=>n+row.count,0);
    $('newStat').textContent=counts.new||0;$('dueStat').textContent=result.due;$('wonStat').textContent=counts.won||0;
    const closed=(counts.won||0)+(counts.lost||0);$('winRate').textContent=(closed ? Math.round((counts.won||0)/closed*100) : 0)+'% of closed enquiries';
    const selected=$('sourceFilter').value;$('sourceFilter').replaceChildren(new Option('All sources',''),...result.sources.map(source=>new Option(source,source)));
    $('sourceFilter').value=selected;
    renderRows();$('notice').textContent='';
  } catch(error) {
    if(error.name==='AbortError')return;
    $('notice').textContent=error.message;$('notice').className='notice error';
    $('workspace').hidden=true;$('gate').hidden=false;
    $('gateTitle').textContent=error.code==='setup_required' ? 'Connect your private workspace' : error.code==='sign_in' ? 'Sign in to your workspace' : 'Workspace temporarily unavailable';
    $('gateText').textContent=error.message;
  } finally {if(!controller.signal.aborted)$('refresh').disabled=false;}
}
function toast(msg){const t=$('toast');if(!t)return;t.textContent=msg;t.classList.add('show');clearTimeout(toast._t);toast._t=setTimeout(()=>t.classList.remove('show'),2400);}
function addDays(n){const d=new Date(today+'T12:00:00+05:30');d.setDate(d.getDate()+n);return new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata'}).format(d);}
function waGreeting(l){const raw=l.phone.replace(/\D/g,'');const digits=raw.length===10?'91'+raw:raw;const msg=encodeURIComponent(`Hello ${l.name}, thank you for contacting Leaf Infra regarding ${l.project_type||'your construction project'} in ${l.location||'your area'}. When would be a good time to speak?`);return `https://wa.me/${digits}?text=${msg}`;}
function syncChips(){const st=$('statusFilter').value,fl=$('followFilter').value;document.querySelectorAll('.chip').forEach(c=>{const v=c.dataset.chip;c.classList.toggle('active',v==='due'?fl==='due':(!fl && st===v));});}
function syncStagePills(){const st=$('editStatus').value;document.querySelectorAll('[data-stage]').forEach(p=>p.classList.toggle('active',p.dataset.stage===st));}
function renderRows() {
  $('leadsBody').replaceChildren();$('filteredCount').textContent=total;syncChips();
  rows.forEach(l=>{
    const tr=node('tr'),client=node('td'),open=node('button',l.name,'lead-open');open.type='button';open.addEventListener('click',()=>openLead(l.id));
    client.append(open,node('small',l.project_type));tr.append(client,node('td',l.location),node('td',l.lead_source));
    const status=node('td');status.append(node('span',labels[l.status]||l.status,'badge '+(labels[l.status]?l.status:'')));tr.append(status);
    tr.append(node('td',date(l.follow_up_date),due(l)?'due':''),node('td',date(l.created_at)));
    const manage=node('td'),acts=node('div',undefined,'row-actions');
    const wa=node('a','WA','icon-act wa');wa.href=waGreeting(l);wa.target='_blank';wa.rel='noopener noreferrer';wa.title='WhatsApp '+l.name;wa.setAttribute('aria-label','Message '+l.name+' on WhatsApp');
    const view=node('button','Manage ↗','manage-lead');view.type='button';view.setAttribute('aria-label','View and manage enquiry from '+l.name);view.addEventListener('click',()=>openLead(l.id));
    acts.append(wa,view);manage.append(acts);tr.append(manage);$('leadsBody').append(tr);
  });
  $('empty').hidden=rows.length>0;
  $('emptyText').textContent=[...filterValues().values()].some(Boolean) ? 'Try a different search or reset your filters.' : 'New website enquiries will appear here once the form is active.';
  $('pageInfo').textContent=total ? `${(page-1)*50+1}–${Math.min(page*50,total)} of ${total} enquiries` : '0 enquiries';
  $('prev').disabled=page===1;$('next').disabled=page*50>=total;$('export').disabled=!rows.length;$('copyAll').disabled=!rows.length;
}
function snapshot(){return JSON.stringify({status:$('editStatus').value,notes:$('editNotes').value,followUpDate:$('editFollow').value||null});}
function canDiscard(){return !current || snapshot()===baseline || confirm('Discard your unsaved changes?');}
async function openLead(id) {
  detailController?.abort();const controller=detailController=new AbortController();
  pendingLeadId=id;current=null;$('save').disabled=false;
  $('detailTitle').textContent='Opening enquiry…';$('detailContent').hidden=true;
  $('detailLoadStatus').textContent='Loading project and contact details…';$('retryDetail').hidden=true;
  if(!$('detail').open)$('detail').showModal();
  try {
    const lead=(await api('/api/admin/leads?id='+encodeURIComponent(id),{signal:controller.signal})).lead;
    if(controller.signal.aborted)return;
    current=lead;fillDetail(lead);$('detailLoadStatus').textContent='';$('detailContent').hidden=false;
  } catch(error){if(error.name!=='AbortError'){
    $('detailTitle').textContent='Unable to open this enquiry';
    $('detailLoadStatus').textContent=error.message;$('retryDetail').hidden=false;
  }}
}
$('retryDetail').addEventListener('click',()=>{if(pendingLeadId)openLead(pendingLeadId);});

function fillDetail(l) {
  $('detailTitle').textContent=l.name;$('detailMeta').textContent=`Received ${date(l.created_at)} · Ref ${l.id.slice(-8)}`;
  $('contactActions').replaceChildren();
    const rawDigits=l.phone.replace(/\D/g,'');const digits=rawDigits.length===10?'91'+rawDigits:rawDigits;
    const call=node('a','☎ Call client');call.href='tel:+'+digits;
    const wa=node('a','💬 WhatsApp greeting','wa-chip');wa.href=waGreeting(l);wa.target='_blank';wa.rel='noopener noreferrer';
    $('contactActions').append(call,wa);
    if(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(l.email)){const em=node('a','✉ Email client');em.href='mailto:'+encodeURIComponent(l.email);$('contactActions').append(em);}
    const cpPhone=node('button','⧉ Copy phone');cpPhone.type='button';cpPhone.addEventListener('click',async()=>{try{await navigator.clipboard.writeText(l.phone);toast('Phone copied: '+l.phone);}catch{toast('Copy failed');}});
    const cpSum=node('button','⧉ Copy summary');cpSum.type='button';cpSum.addEventListener('click',async()=>{const txt=`${l.name}\nPhone: ${l.phone}\nEmail: ${l.email||'—'}\nProject: ${l.project_type}\nLocation: ${l.location}\nArea: ${l.area||'—'}\nStatus: ${labels[l.status]||l.status}\nNotes: ${l.notes||'—'}`;try{await navigator.clipboard.writeText(txt);toast('Lead summary copied');}catch{toast('Copy failed');}});
    $('contactActions').append(cpPhone,cpSum);
  let attribution={};try{attribution=JSON.parse(l.attribution||'{}');}catch{}
  $('leadDetails').replaceChildren();
  const fields=[['Project',l.project_type],['Location',l.location],['Area',l.area],['Phone',l.phone],['Email',l.email],['Source',attribution.utm_source||l.source],['Campaign',attribution.utm_campaign],['Consent version',l.consent_version],['Notification',l.notification_status]];
  fields.forEach(([key,value])=>{if(value)$('leadDetails').append(node('dt',key),node('dd',value));});
  $('leadMessage').textContent=l.message||'No additional project details.';
  $('editStatus').value=l.status;$('editNotes').value=l.notes||'';$('editFollow').value=l.follow_up_date||'';syncStagePills();
  $('lastUpdated').textContent=l.updated_at ? `Last updated ${date(l.updated_at)} by ${l.updated_by}` : 'No team updates yet.';
  $('saveNotice').textContent='';$('save').disabled=false;baseline=snapshot();
}
$('editLead').addEventListener('submit',async event=>{
  event.preventDefault();if(!current)return;$('save').disabled=true;$('reloadLead').disabled=true;$('saveNotice').textContent='Saving…';
  const values=JSON.parse(snapshot());
  try {
    const result=await api('/api/admin/leads?id='+encodeURIComponent(current.id),{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({...values,revision:current.revision})});
    Object.assign(current,{status:values.status,notes:values.notes.trim(),follow_up_date:values.followUpDate,revision:result.revision,updated_at:new Date().toISOString(),updated_by:$('account').textContent});
    fillDetail(current);$('saveNotice').textContent='Changes saved.';await load();
  } catch(error){$('saveNotice').textContent=error.message;}
  finally{$('save').disabled=false;$('reloadLead').disabled=false;}
});
$('reloadLead').addEventListener('click',()=>{if(canDiscard())openLead(current.id);});
$('closeDetail').addEventListener('click',()=>{if(!$('save').disabled && canDiscard()){detailController?.abort();$('detail').close();current=null;pendingLeadId=null;}});
$('detail').addEventListener('cancel',event=>{if($('save').disabled || !canDiscard())event.preventDefault();else {detailController?.abort();current=null;pendingLeadId=null;}});
window.addEventListener('beforeunload',event=>{if(current && snapshot()!==baseline){event.preventDefault();event.returnValue='';}});
$('filters').addEventListener('submit',event=>{event.preventDefault();page=1;load();});
$('clear').addEventListener('click',()=>{$('filters').reset();page=1;load();});
$('prev').addEventListener('click',()=>{page--;load();});$('next').addEventListener('click',()=>{page++;load();});
$('refresh').addEventListener('click',()=>load());
$('export').addEventListener('click',()=>{
  const url=URL.createObjectURL(new Blob([leadsCsv(rows)],{type:'text/csv;charset=utf-8'}));
  const a=node('a');a.href=url;a.download=`leafinfra-leads-page-${page}-${today}.csv`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  toast('CSV exported');
});
$('copyAll').addEventListener('click',async()=>{
  const lines=rows.map((l,i)=>`${i+1}. ${l.name} | ${l.phone} | ${l.project_type} | ${l.location} | ${labels[l.status]||l.status}`);
  try{await navigator.clipboard.writeText(lines.join('\n'));toast(`Copied ${rows.length} enquiries`);}catch{toast('Copy failed');}
});
document.querySelectorAll('.chip').forEach(btn=>btn.addEventListener('click',()=>{
  const v=btn.dataset.chip;
  if(v==='due'){$('statusFilter').value='';$('followFilter').value='due';}
  else{$('followFilter').value='';$('statusFilter').value=v;}
  page=1;load();
}));
let searchTimer;$('search').addEventListener('input',()=>{clearTimeout(searchTimer);searchTimer=setTimeout(()=>{page=1;load();},280);});
$('editStatus').addEventListener('change',syncStagePills);
$('stagePills').addEventListener('click',e=>{const b=e.target.closest('[data-stage]');if(!b)return;$('editStatus').value=b.dataset.stage;syncStagePills();});
$('quickDates').addEventListener('click',e=>{const b=e.target.closest('[data-days]');if(!b)return;$('editFollow').value=b.dataset.days==='clear'?'':addDays(Number(b.dataset.days));});
$('noteTemplates').addEventListener('click',e=>{const b=e.target.closest('[data-note]');if(!b)return;const ta=$('editNotes');const stamp=`[${date(today)}] `;ta.value=(ta.value.trim()?ta.value.trim()+'\n':'')+stamp+b.dataset.note;ta.focus();});
load();
