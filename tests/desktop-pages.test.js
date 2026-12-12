import { installLedgerColumnSettings, ledgerHeaders } from '../ledger-columns.js';
import { sortFilterOptions, compareFilterLabels } from '../filter-option-sort.js';
import {createTextMatcher} from '../text-search.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {JSDOM} from 'jsdom';
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const source=readFileSync(new URL('../app.js',import.meta.url),'utf8').replace(/^import .*;$/gm,'');
function fixture(){return {drivers:[{id:1,name:'张师傅',phone:'13800138000',note:'夜班',car_ids:[1,2]},{id:2,name:'李师傅',phone:'',note:'',car_ids:[]}],cars:[{id:1,plate:'测试001',name:'旧车型',vin:'VIN1',note:'备注'},{id:2,plate:'测试002',name:'',vin:'',note:''}],categories:[{id:1,kind:'收入',name:'运费',active:1,requires_route:1},{id:2,kind:'支出',name:'油费',active:1,requires_route:0}],addresses:[{id:1,name:'上海',detail:'',active:1},{id:2,name:'杭州',detail:'',active:1}],entries:Array.from({length:81},(_,i)=>({id:i+1,car_id:i===80?2:1,date:'2026-10-'+String(25+i%7).padStart(2,'0'),kind:i%2?'支出':'收入',category:i%2?'油费':'运费',cents:10000,start_address_id:i%3?1:null,end_address_id:i%3?2:null,start_address:i%3?'上海':null,end_address:i%3?'杭州':null,start_address_detail:i===1?'小区602室':'',end_address_detail:i===1?'园区8号':'',party:i%2?'油站':'客户',note:'备注'}))}}
async function page(route,{admin=true,empty=false}={}){const dom=new JSDOM(html,{url:'http://tauri.localhost/#'+route,runScripts:'outside-only'}),w=dom.window,calls=[],data=fixture();
 w.ledgerHeaders=ledgerHeaders;
 w.installLedgerColumnSettings=installLedgerColumnSettings;
 w.sortFilterOptions=sortFilterOptions;
 w.compareFilterLabels=compareFilterLabels;
 w.isDesktop=true;
 if(empty){data.cars=[];data.entries=[]}
 let accountListener;
 w.onAccountChange=listener=>{accountListener=listener};
 w.applyAccountStatus=value=>accountListener(value);
 w.accountReads=0;
 w.refreshAccount=async()=>{w.accountReads++;accountListener(admin)};
 w.createTextMatcher=createTextMatcher;w.service={request:async()=>({ok:true,json:async()=>structuredClone(data)}),call:async(cmd,args)=>{calls.push({cmd,args});return {cancelled:true}}};w.confirmDialog=async()=>true;w.alertDialog=async()=>{};
 w.HTMLDialogElement.prototype.showModal=function(){this.open=true};w.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new w.Event('close'))};
 const matches=w.Element.prototype.matches;w.Element.prototype.matches=function(s){return s===':popover-open'?this.hasAttribute('data-open'):matches.call(this,s)};
 w.HTMLElement.prototype.showPopover=function(){this.setAttribute('data-open','');this.style.display='block'};w.HTMLElement.prototype.hidePopover=function(){this.removeAttribute('data-open');this.style.removeProperty('display')};
 await vm.runInContext('(async()=>{'+source+'})()',dom.getInternalVMContext());return {dom,w,calls,close:()=>w.close()};}
test('ledger exports use the selected start date and all matching entry IDs',async()=>{
 for(const [route,scope,exportRows] of [
  ['/entries','','exportVehicleRows'],
  ['/cars/1','测试001','exportVehicleRows'],
  ['/cars','','exportVehicleOverview'],
 ]){
  const h=await page(route);
  try{
   const start=h.w.document.querySelector('#start');
   const entries=fixture().entries.filter(entry=>route!=='/cars/1'||entry.car_id===1);
   for(const from of ['2026-10-28','']){
    start.value=from;
    if(exportRows==='exportVehicleRows')h.w.renderVehicleEntries();
    await h.w[exportRows]();
    const {cmd,args}=h.calls.at(-1);
    assert.equal(cmd,'export_ledger');
    assert.equal(args.filename,[scope,from,'收支明细.xlsx'].filter(Boolean).join('-'));
    const expected=entries.filter(entry=>!from||entry.date>=from).map(entry=>entry.id);
    assert.deepEqual(Array.from(args.ids).sort((a,b)=>a-b),expected);
   }
  }finally{h.close()}
 }
});
test('guest search and repeated ledger loads do not refresh account status',async()=>{
 const h=await page('/cars',{admin:false});
 try{
  const {w}=h,d=w.document;
  d.querySelector('#search').value='测试001';
  w.render();
  assert.equal(d.querySelector('#cars .vehicle-link').textContent,'测试001');
  await w.load();
  assert.equal(w.accountReads,1);
 }finally{h.close()}
});

test('vehicle search and driver pickers match full pinyin and surname initials', async () => {
 const h=await page('/cars'),w=h.w,d=w.document,state=fixture();
 try{
  state.cars[0].plate='沪A12345';
  state.drivers[0].name='单师傅';
  state.drivers[0].car_ids=[1];
  w.service.request=async()=>({ok:true,json:async()=>state});await w.load();
  for(const query of ['hua12345','HA12345','ssf 12345','单师傅']){
   d.querySelector('#search').value=query;w.render();
   assert.deepEqual([...d.querySelectorAll('#cars .vehicle-link')].map(link=>link.textContent),['沪A12345'],query);
   assert.match(d.querySelector('#vehicleOverviewTotals').textContent,/1 辆/);
  }
  d.querySelector('#vehicleDriverSearch').value='shan 138';w.renderVehicleDriverFilter();
  assert.match(d.querySelector('#vehicleDriverChoices').textContent,/单师傅/);
  assert.doesNotMatch(d.querySelector('#vehicleDriverChoices').textContent,/李师傅/);
  w.carForm(1);
  const search=d.querySelector('#carDriverSearch');
  search.value='SSF';search.dispatchEvent(new w.Event('input',{bubbles:true}));
  assert.deepEqual([...d.querySelectorAll('.driver-choices label:not([hidden]) input')].map(box=>[box.value,box.checked]),[['1',true]]);
 }finally{h.close()}
});

test('driver, category, address and ledger filters match phonetic names in their original fields', async () => {
 const checks=[
  ['/drivers', '#driverSearch', 'zsf 138', 'renderDriverRows', '#driverRows', '曾师傅', '李师傅'],
  ['/addresses', '#addressSearch', 'SH', 'renderAddressRows', '#addressRows', '上海', '杭州'],
  ['/addresses', '#customAddressSearch', 'hz cangku 602', 'renderCustomAddressRows', '#customAddressRows', '杭州仓库', '上海'],
  ['/entries', '#startRouteSearch', 'shanghai', 'renderRouteFilters', '#startRouteChoices', '上海', '无', 'start'],
  ['/entries', '#endRouteSearch', 'hz', 'renderRouteFilters', '#endRouteChoices', '杭州', '无', 'end'],
  ['/entries', '#partyRouteSearch', 'KH', 'renderRouteFilters', '#partyRouteChoices', '客户', '油站', 'party'],
  ['/entries', '#ledgerVehicleSearch', 'ha12345', 'renderLedgerVehicleFilter', '#ledgerVehicleChoices', '沪A12345', '测试002'],
 ];
 for(const [route,field,query,render,results,expected,excluded,side] of checks){
  const h=await page(route),w=h.w,d=w.document,state=fixture();
  try{
   state.drivers[0].name='曾师傅';state.cars[0].plate='沪A12345';
   state.addresses[0].region_code='310000';state.addresses[1].name='杭州仓库';state.addresses[1].detail='小区602室';
   w.service.request=async()=>({ok:true,json:async()=>state});await w.load();
   d.querySelector(field).value=query;w[render](side);
   assert.ok(d.querySelector(results).textContent.includes(expected),field);
   assert.ok(!d.querySelector(results).textContent.includes(excluded),field);
  }finally{h.close()}
 }
 const h=await page('/categories');
 try{
  h.w.filterCategories('yunfei',0);
  assert.equal(h.w.document.querySelector('#category-group-0 tbody tr').hidden,false);
  h.w.filterCategories('YF',1);
  assert.equal(h.w.document.querySelector('#category-group-1 tbody tr').hidden,false);
 }finally{h.close()}
});
test('login can be retried and immediately enables creation on an empty ledger',async()=>{
 const h=await page('/cars',{admin:false,empty:true});
 try{
  const {w}=h,d=w.document;
  w.openAccount();
  assert.equal(d.querySelector('#accountModal').open,true);
  w.closeAccount();
  assert.equal(d.querySelector('#accountModal').open,false);
  w.openAccount();
  const form=d.querySelector('#loginForm');
  let authenticated=false;
  w.service.call=async(command)=>{
   assert.equal(command,'login');
   if(!authenticated)throw Error('账号或密码错误');
  };
  await form.onsubmit({preventDefault(){},currentTarget:form});
  assert.match(d.querySelector('#accountMessage').textContent,/密码错误/);
  authenticated=true;
  w.refreshAccount=async()=>w.applyAccountStatus(true);
  await form.onsubmit({preventDefault(){},currentTarget:form});
  assert.equal(d.querySelector('#accountModal').open,false);
  assert.match(d.querySelector('.header-actions').textContent,/新增车辆/);
 }finally{h.close()}
});
test('all desktop routes render and expose inline handlers',async()=>{for(const route of ['/cars','/entries','/cars/1','/categories','/addresses','/drivers','/cars/999']){const h=await page(route);try{assert.doesNotMatch(h.w.document.querySelector('main').textContent,/读取失败/);assert.equal(typeof h.w.entryForm,'function');assert.equal(typeof h.w.openSiteSettings,'function');if(route==='/cars/999')assert.match(h.w.document.querySelector('main').textContent,/车辆不存在/)}finally{h.close()}}});
test('project search narrows choices and preserves selections in both ledger views',async()=>{
 for(const route of ['/entries','/cars/1']){
  const h=await page(route),{w}=h,d=w.document;
  try{
   const state=fixture();
   for(const entry of state.entries)if(entry.kind==='支出')entry.category='司机工资';
   w.service.request=async()=>({ok:true,json:async()=>state});await w.load();
   const trigger=d.querySelector('[aria-controls="projectPopover"]');
   w.openProjectFilter(trigger);
   const input=d.querySelector('#projectSearch'),choices=d.querySelector('#projectChoices');
   const search=value=>{input.value=value;input.dispatchEvent(new w.Event('input',{bubbles:true}))};
   w.allVehicleProjects();
   for(const query of ['司机','sijigongzi','sjgz','支出']){
    search(query);
    assert.deepEqual([...choices.querySelectorAll('label')].map(label=>label.textContent),['司机工资支出']);
   }
   const salary=choices.querySelector('input');salary.checked=true;w.toggleVehicleProject(salary);
   search('不存在');assert.match(choices.textContent,/没有匹配的项目/);
   assert.match(d.querySelector('#subtotal').textContent,/40 笔/);
   search('');assert.equal(choices.querySelectorAll('label').length,2);
   assert.deepEqual([...choices.querySelectorAll('input:checked')].map(el=>JSON.parse(el.value)),[['支出','司机工资']]);
  }finally{h.close()}
 }
});
test('ledger pagination, intersecting filters, clear and export use all filtered rows',async()=>{const h=await page('/entries'),w=h.w,d=w.document;try{
 assert.equal(d.querySelectorAll('#vehicleEntries tr').length,20);
 assert.match(d.querySelectorAll('.vehicle-entries th')[1].textContent,/车辆/);
 assert.equal(d.querySelector('#vehicleEntries tr a').getAttribute('href').startsWith('#/cars/'),true);
 w.changeVehiclePageSize(50);assert.equal(d.querySelectorAll('#vehicleEntries tr').length,50);
 w.goVehiclePage(2);assert.equal(d.querySelectorAll('#vehicleEntries tr').length,31);
 w.toggleAllKinds();assert.match(d.querySelector('#subtotal').textContent,/0 笔/);
 w.toggleKind({checked:true,value:'收入'});assert.match(d.querySelector('#subtotal').textContent,/41 笔/);
 w.allVehicleProjects();assert.match(d.querySelector('#subtotal').textContent,/0 笔/);
 w.toggleVehicleProject({checked:true,value:JSON.stringify(['收入','运费'])});assert.match(d.querySelector('#subtotal').textContent,/41 笔/);
 await w.exportVehicleRows();assert.equal(h.calls.at(-1).args.ids.length,41);
 w.clearFilters();assert.match(d.querySelector('#subtotal').textContent,/81 笔/);
 assert.equal(d.querySelectorAll('#vehicleEntries tr').length,50);
}finally{h.close()}});
test('ledger invoice and note columns align with their headings for guests and batch selection',async()=>{
 for(const admin of [false,true]){
  const h=await page('/entries',{admin}),{w}=h,d=w.document,state=fixture();
  try{
   const [income,expense]=state.entries;
   income.note='';
   expense.invoiced=1;
   expense.note='由3笔合并 <原始备注>';
   state.entries=[income,expense];
   w.service.request=async()=>({ok:true,json:async()=>state});
   await w.load();
   const table=d.querySelector('.vehicle-entries');
   const headers=()=>[...table.tHead.rows[0].cells].map(cell=>cell.textContent);
   const checkRows=()=>{
    assert.deepEqual(headers().slice(-4),['品牌','已开票 ▾','备注 ▾','操作']);
    const rows=[...table.tBodies[0].rows];
    assert.equal(rows.length,2);
    for(const row of rows){
     assert.deepEqual([...row.cells].map(cell=>cell.dataset.label),[...headers().slice(0,-4),'品牌','已开票','备注','操作']);
     const isExpense=row.querySelector('.badge').textContent==='支出';
     assert.equal(row.querySelector('[data-label="已开票"]').textContent,isExpense?'是':'否');
     assert.equal(row.querySelector('[data-label="备注"]').textContent,isExpense?expense.note:income.note);
     const actions=row.querySelector('[data-label="操作"]');
     assert.equal(actions.textContent,admin?'编辑':'只读');
     assert.equal(Boolean(actions.querySelector('button')),admin);
    }
   };
   checkRows();
   if(admin){
    d.querySelector('#ledgerBatchToggle').click();
    checkRows();
   }
   w.toggleAllKinds();
   assert.equal(table.tBodies[0].rows[0].cells[0].colSpan,headers().length);
  }finally{h.close()}
 }
});
test('column changes preserve active filters, sort, pagination, markers and batch selection', async () => {
 const h=await page('/entries'), {w}=h, d=w.document, state=fixture();
 try {
  state.cars[0].color='purple';
  state.entries.forEach((entry,index)=>{entry.cents+=index});
  w.service.request=async()=>({ok:true,json:async()=>state});
  await w.load();
  const table=d.querySelector('.all-ledger-table'), body=table.tBodies[0];
  const visible=row=>[...row.cells].filter(cell=>!cell.hidden).map(cell=>cell.dataset.column);
  const search=d.querySelector('#ledgerSearch');
  search.value='测试001';search.dispatchEvent(new w.Event('input'));
  w.toggleAllKinds();w.toggleKind({checked:true,value:'收入'});
  w.toggleVehicleLedgerSort('amount');w.goVehiclePage(2);
  const subtotal=d.querySelector('#subtotal').textContent;
  const pagination=d.querySelector('#vehiclePagination').textContent;
  const rows=[...body.rows], amounts=rows.map(row=>row.querySelector('.amount').textContent);
  assert.equal(rows.length,20);
  table.querySelector('[data-column="actions"] button').click();
  const panel=d.querySelector('#ledgerColumnSettings');
  const choice=(key,selector)=>panel.querySelector(`[data-key="${key}"] ${selector}`);
  const list=panel.querySelector('.column-choices');
  assert.equal(list.querySelector('button'),null);
  const dragColumn=(key,destination,cancel=false)=>{
   list.setPointerCapture=()=>{};
   d.elementFromPoint=()=>choice(destination,'label');
   const pointer=(type,clientY=20)=>new w.PointerEvent(type,{bubbles:true,isPrimary:true,pointerId:1,clientY});
   choice(key,'.column-grip').dispatchEvent(pointer('pointerdown'));
   const ghost=panel.querySelector('.column-drag-ghost'), start=ghost.style.transform;
   assert.equal(ghost.querySelector('label').textContent,choice(key,'label').textContent);
   assert.ok(ghost.inert);
   list.dispatchEvent(pointer('pointermove',80));
   assert.notEqual(ghost.style.transform,start);
   assert.ok(choice(destination,'label').parentElement.hasAttribute('data-drop-edge'));
   list.dispatchEvent(pointer(cancel?'pointercancel':'pointerup',80));
   assert.equal(panel.querySelector('.column-drag-ghost, .drag-source, [data-drop-edge]'),null);
   list.dispatchEvent(pointer('lostpointercapture'));
  };
  const initialOrder=visible(table.tHead.rows[0]);
  dragColumn('date','amount',true);
  assert.deepEqual(visible(table.tHead.rows[0]),initialOrder);
  dragColumn('amount','date');
  choice('brand','input').click();choice('kind','input').click();
  assert.ok(panel.matches(':popover-open'));
  assert.equal(search.value,'测试001');
  assert.equal(d.querySelector('#subtotal').textContent,subtotal);
  assert.equal(d.querySelector('#vehiclePagination').textContent,pagination);
  const headers=visible(table.tHead.rows[0]);
  assert.deepEqual(headers,['amount','date','vehicle','project','route','party','invoiced','note','actions']);
  assert.equal(table.tHead.querySelector('[aria-sort="descending"]').dataset.column,'amount');
  for(const [i,row] of rows.entries()){
   assert.equal(body.rows[i],row);
   assert.deepEqual(visible(row),headers);
   assert.equal(row.cells[0].textContent,amounts[i]);
   assert.equal(row.querySelector('.vehicle-row-marker').parentElement,row.cells[0]);
  }
  d.querySelector('#ledgerBatchToggle').click();
  const box=body.querySelector('.ledger-select input');box.click();
  dragColumn('brand','party');choice('brand','input').click();
  assert.equal(d.querySelector('#ledgerBatchCount').textContent,'已选 1 笔');
  assert.equal(box.checked,true);
  assert.equal(body.rows[0].querySelector('.vehicle-row-marker').parentElement,box.parentElement);
  assert.equal(visible(body.rows[0]).indexOf('brand')+1,visible(body.rows[0]).indexOf('party'));
  search.value='无匹配记录';search.dispatchEvent(new w.Event('input'));
  assert.equal(body.rows[0].cells[0].colSpan,visible(table.tHead.rows[0]).length);
  choice('date','input').click();
  assert.equal(body.rows[0].cells[0].colSpan,visible(table.tHead.rows[0]).length);
  w.clearFilters();
  assert.match(d.querySelector('#subtotal').textContent,/81 笔/);
 } finally {h.close()}
});
test('guests can restore every hidden column from either entry point and keep preferences across views', async () => {
 const h=await page('/entries',{admin:false}), {w}=h, d=w.document;
 try {
  const headers=()=>[...d.querySelectorAll('.vehicle-entries th:not([hidden])')].map(th=>th.dataset.column);
  const initial=headers();
  d.querySelector('.toolbar [aria-controls="ledgerColumnSettings"]').click();
  for(const input of d.querySelectorAll('.column-choice input'))input.click();
  assert.deepEqual(headers(),['actions']);
  assert.equal(d.querySelector('#vehicleEntries [data-column="actions"]').textContent,'只读');
  w.navigateWorkspace('#/cars/1');
  assert.ok(headers().includes('date'));
  assert.equal(d.querySelector('#ledgerColumnSettings'),null);
  w.navigateWorkspace('#/entries');
  assert.deepEqual(headers(),['actions']);
  d.querySelector('th [aria-controls="ledgerColumnSettings"]').click();
  d.querySelector('.column-reset').click();
  assert.deepEqual(headers(),initial);
  assert.equal(d.querySelectorAll('.column-choice input:checked').length,10);
 } finally {h.close()}
});
test('guests can combine ledger invoice and note filters before pagination and clear them',async()=>{
 const h=await page('/entries',{admin:false}),{w}=h,d=w.document,state=fixture();
 try{
  const [merged,blank]=state.entries;
  Object.assign(merged,{invoiced:1,note:'由3笔合并',date:'2026-10-01'});
  Object.assign(blank,{invoiced:true,note:'',date:'2026-10-01'});
  state.entries[2].note=merged.note;
  state.entries[2].date='2026-10-01';
  state.entries[3].note='';
  w.service.request=async()=>({ok:true,json:async()=>state});
  await w.load();
  const notes=()=>[...d.querySelectorAll('#vehicleEntries [data-label="备注"]')].map(cell=>cell.textContent);
  const subtotal=()=>d.querySelector('#subtotal').textContent;
  const header=side=>d.querySelector('.vehicle-entries th [aria-controls="'+side+'RoutePopover"]');
  const setChoice=(side,value,checked)=>{
   const input=[...d.querySelectorAll('#'+side+'RouteChoices input')].find(box=>box.value===value);
   assert.ok(input,'missing '+side+' option '+value);
   input.checked=checked;w.toggleRoute(side,input);
  };
  assert.equal(notes().length,20);
  assert.ok(!notes().includes(merged.note));
  w.openRouteFilter(header('invoiced'),'invoiced');
  assert.deepEqual([...d.querySelectorAll('#invoicedRouteChoices label')].map(label=>label.textContent).sort(),['否','是']);
  w.toggleAllRoutes('invoiced');setChoice('invoiced','是',true);
  assert.match(subtotal(),/2 笔/);
  assert.deepEqual(notes().sort(),['',merged.note]);
  w.openRouteFilter(header('note'),'note');
  assert.match(d.querySelector('#noteRouteChoices').textContent,/（空白）/);
  const search=d.querySelector('#noteRouteSearch');
  search.value='合并';w.renderRouteFilters('note');
  assert.deepEqual([...d.querySelectorAll('#noteRouteChoices label')].map(label=>label.textContent),[merged.note]);
  w.toggleAllRoutes('note');setChoice('note',merged.note,true);
  assert.deepEqual(notes(),[merged.note]);
  search.value='';w.renderRouteFilters('note');
  setChoice('note',merged.note,false);setChoice('note','',true);
  assert.deepEqual(notes(),['']);
  assert.equal(d.querySelector('#vehicleEntries [data-label="已开票"]').textContent,'是');
  assert.match(subtotal(),/1 笔/);
  assert.ok(header('invoiced').classList.contains('is-filtered'));
  assert.ok(header('note').classList.contains('is-filtered'));
  w.clearFilters();
  assert.match(subtotal(),/81 笔/);
  assert.equal(notes().length,20);
  assert.ok(!header('invoiced').classList.contains('is-filtered'));
  assert.ok(!header('note').classList.contains('is-filtered'));
 }finally{h.close()}
});
test('entry forms default to uninvoiced and save invoice changes for income and expenses',async()=>{
 const h=await page('/entries'),{w}=h,d=w.document,state=fixture();
 try{
  const [expense,income]=state.entries.slice(1,3);
  expense.invoiced=1;
  state.entries=[expense,income];
  const saved=[];
  w.service.request=async(path,options)=>{
   if(path==='/api/entries'&&options?.method==='POST'){
    const entry=JSON.parse(options.body);
    saved.push(entry);
    state.entries.find(row=>row.id===Number(entry.id)).invoiced=entry.invoiced;
   }
   return {ok:true,json:async()=>state};
  };
  await w.load();
  const form=d.querySelector('#form');
  w.entryForm(1);
  assert.equal(form.elements.invoiced.value,'0');
  await w.requestClose();
  for(const [entry,previous,next] of [[expense,'1','0'],[income,'0','1']]){
   w.editLedgerEntry(entry.id);
   const select=form.elements.invoiced;
   assert.deepEqual([...select.options].map(option=>option.textContent).sort(),['否','是']);
   assert.equal(select.value,previous);
   select.value=next;
   await form.onsubmit({preventDefault(){}});
   assert.equal(saved.at(-1)?.invoiced,next==='1');
   assert.equal(saved.at(-1)?.note,entry.note);
   assert.equal(saved.at(-1)?.kind,entry.kind);
   w.editLedgerEntry(entry.id);
   assert.equal(form.elements.invoiced.value,next);
   await w.requestClose();
  }
 }finally{h.close()}
});
test('salary entry forms hide the counterparty and preserve existing salary data on edit',async()=>{
 const h=await page('/entries'),{w}=h,d=w.document,state=fixture();
 try{
  state.categories.push({kind:'支出',name:'司机工资',active:1});
  state.entries[1].category='司机工资';
  let saved;
  w.service.request=async(path,options)=>{
   if(options?.method==='POST')saved=JSON.parse(options.body);
   return {ok:true,json:async()=>state};
  };
  await w.load();
  w.entryForm(1);
  const form=d.querySelector('#form'),f=form.elements;
  f.amount.value='10';f.party.value='油站';f.category.value='司机工资';w.syncRoute();
  assert.equal(f.party.closest('label').hidden,true);
  assert.equal(f.party.disabled,true);
  f.category.value='油费';w.syncRoute();assert.equal(f.party.closest('label').hidden,false);
  f.category.value='司机工资';w.syncRoute();
  await form.onsubmit({preventDefault(){}});
  assert.equal(saved.party,'');
  w.editLedgerEntry(2);
  assert.equal(f.party.closest('label').hidden,true);
  await form.onsubmit({preventDefault(){}});
  assert.equal(saved.id,'2');
  assert.equal(saved.party,state.entries[1].party);
 }finally{h.close()}
});
test('entry editing retains values and route swap; cancel does not save',async()=>{const h=await page('/cars/1'),w=h.w,d=w.document;try{
 w.editLedgerEntry(1);const f=d.querySelector('#form');assert.equal(f.elements.car_id.value,'1');assert.equal(f.elements.amount.value,'100.00');assert.equal(f.elements.note.value,'备注');
 f.elements.start_address.value='上海';f.elements.end_address.value='杭州';w.swapRoute();assert.equal(f.elements.start_address.value,'杭州');assert.equal(f.elements.end_address.value,'上海');await w.requestClose();assert.equal(d.querySelector('#modal').open,false);assert.equal(h.calls.length,0);
}finally{h.close()}});
test('income and expense categories have independent search and fixed direction',async()=>{const h=await page('/categories'),w=h.w,d=w.document;try{assert.equal(d.querySelector('#category-group-0 tbody').textContent.includes('油费'),false);assert.equal(d.querySelector('#category-group-1 tbody').textContent.includes('运费'),false);w.filterCategories('无匹配',0);assert.equal(d.querySelector('#category-group-0 tbody tr').hidden,true);assert.equal(d.querySelector('#category-group-1 tbody tr').hidden,false);w.categoryForm(null,'收入');assert.equal(d.querySelector('#form').elements.kind.value,'收入');assert.equal(d.querySelector('#form select[name=kind]'),null);}finally{h.close()}});

test('route search includes every nationwide match and selects a region',async()=>{
 const h=await page('/cars/1'),w=h.w,d=w.document;
 try{
  w.entryForm(1);
  const regions=Array.from({length:125},(_,i)=>({code:String(i),name:'西湖街道',path:`地区${i} / 西湖街道`,level:4}));
  const addresses=fixture().addresses;
  w.service.request=async(path,options={})=>{
   if(path.startsWith('/api/regions?')){assert.equal(new URL(path,'http://local').searchParams.get('all'),'true');return {ok:true,json:async()=>({items:regions})};}
   if(path==='/api/addresses'){const region=regions.find(r=>r.code===JSON.parse(options.body).region_code);addresses.push({id:3,name:region.path,detail:'',active:1,region_code:region.code});}
   return {ok:true,json:async()=>({...fixture(),addresses})};
  };
  const input=d.querySelector('[name=start_address]');input.value='西湖';w.suggest('start');
  await new Promise(resolve=>setTimeout(resolve,230));
  assert.equal(d.querySelectorAll('#start-list [role=option]').length,125);
  d.querySelector('#start-list [role=option]').click();
  await new Promise(resolve=>setTimeout(resolve,20));
  assert.equal(input.value,'地区0 / 西湖街道');assert.equal(d.querySelector('#start-list').hidden,true);
 }finally{h.close()}
});

test('route search ignores stale responses and hidden lists',async()=>{
 const h=await page('/cars/1'),w=h.w,d=w.document;
 try{
  w.entryForm(1);const pending=[];
  w.service.request=path=>new Promise(resolve=>pending.push({path,resolve}));
  const input=d.querySelector('[name=start_address]');
  input.value='西湖';w.suggest('start');await new Promise(r=>setTimeout(r,210));
  input.value='杭州';w.suggest('start');await new Promise(r=>setTimeout(r,210));
  pending[1].resolve({ok:true,json:async()=>({items:[{code:'33',name:'杭州',path:'浙江 / 杭州'}]})});
  await new Promise(r=>setTimeout(r,10));
  pending[0].resolve({ok:true,json:async()=>({items:[{code:'1',name:'西湖',path:'旧结果 / 西湖'}]})});
  await new Promise(r=>setTimeout(r,10));
  assert.doesNotMatch(d.querySelector('#start-list').textContent,/旧结果/);
  input.value='西湖';w.suggest('start');await new Promise(r=>setTimeout(r,210));w.hideSuggestions('start');
  pending[2].resolve({ok:true,json:async()=>({items:[{code:'1',name:'西湖',path:'旧结果 / 西湖'}]})});
  await new Promise(r=>setTimeout(r,10));assert.equal(d.querySelector('#start-list').hidden,true);
 }finally{h.close()}
});

test('region search reports errors and selection can be retried with Enter',async()=>{
 const h=await page('/cars/1'),w=h.w,d=w.document;
 try{
  w.entryForm(1);const input=d.querySelector('[name=end_address]');input.value='西湖';
  w.service.request=async()=>{throw Error('查询失败')};w.suggest('end');await new Promise(r=>setTimeout(r,210));
  assert.match(d.querySelector('#end-list').textContent,/搜索失败/);
  let failed=true;const address={id:5,name:'浙江 / 杭州 / 西湖区',active:1,detail:'',region_code:'330106'};
  w.service.request=async(path)=>{
   if(path.startsWith('/api/regions?'))return {ok:true,json:async()=>({items:[{code:address.region_code,name:'西湖区',path:address.name}]})};
   if(path==='/api/addresses'&&failed){failed=false;throw Error('保存失败，请重试')}
   return {ok:true,json:async()=>({...fixture(),addresses:[...fixture().addresses,address]})};
  };
  w.suggest('end');await new Promise(r=>setTimeout(r,210));const option=d.querySelector('#end-list button');option.click();await new Promise(r=>setTimeout(r,10));
  assert.match(d.querySelector('#end-list').textContent,/保存失败/);assert.equal(d.querySelector('#save').disabled,false);
  option.setAttribute('aria-selected','true');w.addressKey({key:'Enter',target:input,preventDefault(){}},'end');
  await new Promise(r=>setTimeout(r,10));assert.equal(input.value,address.name);
  w.suggest('end');await new Promise(r=>setTimeout(r,210));assert.equal(d.querySelectorAll('#end-list [role=option]').length,1);
 }finally{h.close()}
});


test('route search matches common addresses by full pinyin and initials',async()=>{
 const h=await page('/cars/1'),w=h.w,d=w.document;
 try{
  w.entryForm(1);w.service.request=async()=>({ok:true,json:async()=>({items:[]})});
  const input=d.querySelector('[name=start_address]');
  for(const q of ['hangzhou','HANG ZHOU','hz','hang']){
   input.value=q;w.suggest('start');
   assert.match(d.querySelector('#start-list').textContent,/杭州/);
  }
 }finally{h.close()}
});


test('route detail inputs track dirty state and swap with regions',async()=>{
 const h=await page('/cars/1'),w=h.w,d=w.document;
 try{
  w.entryForm(1);const f=d.querySelector('#form').elements;
  assert.equal(f.start_address_detail.value,'');
  assert.ok(d.querySelector('.route-endpoint-heading button'));
  f.start_address.value='上海';f.end_address.value='杭州';
  f.start_address_detail.value='小区602室';f.end_address_detail.value='园区8号';
  assert.equal(w.frontendDirty(),true);w.swapRoute();
  assert.equal(f.start_address.value,'杭州');assert.equal(f.start_address_detail.value,'园区8号');
  assert.equal(f.end_address_detail.value,'小区602室');
  w.editLedgerEntry(1);assert.equal(d.querySelector('#form').elements.start_address_detail.value,'');
 }finally{h.close()}
});


test('details refill on edit and survive failed saves with full-address tooltips',async()=>{
 const h=await page('/cars/1'),w=h.w,d=w.document;
 try{
  w.changeVehiclePageSize(80);
  assert.ok([...d.querySelectorAll('#vehicleEntries span[title]')].some(e=>e.title==='上海 / 小区602室'&&e.textContent==='上海'));
  w.editLedgerEntry(2);const form=d.querySelector('#form'),f=form.elements;
  assert.equal(f.start_address_detail.value,'小区602室');assert.equal(f.end_address_detail.value,'园区8号');
  let saved;
  w.service.request=async(path,options)=>{saved=JSON.parse(options.body);throw Error('保存失败')};
  await form.onsubmit({preventDefault(){}});
  assert.equal(saved.start_address_detail,'小区602室');assert.equal(f.start_address_detail.value,'小区602室');assert.equal(d.querySelector('#modal').open,true);
  f.start_address.value='';await form.onsubmit({preventDefault(){}});
  assert.match(d.querySelector('#error-start_address').textContent,/请选择地区/);
 }finally{h.close()}
});

test('route suggestions overlay the form below their search input',async()=>{
 const h=await page('/cars/1'),w=h.w,d=w.document;
 try{
  const style=d.createElement('style');style.textContent=readFileSync(new URL('../style.css',import.meta.url),'utf8');d.head.append(style);
  w.entryForm(1);
  for(const side of ['start','end']){
   const box=d.querySelector('#'+side+'-list'),input=d.querySelector('[name='+side+'_address]');
   assert.equal(box.parentElement,input.parentElement);
   assert.equal(w.getComputedStyle(box).position,'absolute');
   assert.equal(w.getComputedStyle(box.parentElement).position,'relative');
   assert.equal(box.parentElement.contains(d.querySelector('[name='+side+'_address_detail]')),false);
  }
 }finally{h.close()}
});


test('an empty driver list leaves the table blank',async()=>{
 const h=await page('/drivers'),w=h.w,d=w.document,state=fixture();
 try{
  state.drivers=[];
  w.service.request=async()=>({ok:true,json:async()=>state});
  await w.load();
  assert.equal(d.querySelector('#driverRows').textContent,'');
  assert.doesNotMatch(d.querySelector('main').textContent,/暂无司机/);
  d.querySelector('#driverSearch').value='张';
  w.renderDriverRows();
  assert.match(d.querySelector('#driverRows').textContent,/没有匹配的司机/);
 }finally{h.close()}
});

test('drivers page profile form retains input after a failed save',async()=>{
 const h=await page('/drivers'),w=h.w,d=w.document;
 try{
  assert.equal(d.querySelector('#pageTitle').textContent,'司机管理');
  assert.equal(d.querySelector('aside nav a:last-child').getAttribute('href'),'#/drivers');
  w.driverForm();const f=d.querySelector('#form');f.elements.name.value='张师傅';f.elements.phone.value='13800138000';f.elements.note.value='夜班';
  const boxes=[...f.querySelectorAll('[name=car_ids]')];assert.equal(boxes.length,0);
  let submitted;w.service.request=async(path,options)=>{submitted=JSON.parse(options.body);throw Error('保存失败')};
  await f.onsubmit({preventDefault(){}});assert.equal(submitted.car_ids,undefined);
  assert.equal(f.elements.name.value,'张师傅');assert.equal(d.querySelector('#modal').open,true);
 }finally{h.close()}
});


test('drivers search edit save and delete through normal page controls',async()=>{
 const h=await page('/drivers'),w=h.w,d=w.document;
 try{
  assert.equal(d.querySelectorAll('#driverRows tr').length,2);
  for(const query of ['张师傅','13800138000','测试002','夜班']){
   d.querySelector('#driverSearch').value=query;w.renderDriverRows();
   assert.equal(d.querySelectorAll('#driverRows tr').length,1);assert.match(d.querySelector('#driverRows').textContent,/张师傅/);
  }
  w.driverForm(1);const f=d.querySelector('#form');assert.equal(f.elements.phone.value,'13800138000');assert.equal(f.querySelectorAll('[name=car_ids]').length,0);
  f.elements.phone.value='';f.elements.note.value='白班';f.querySelectorAll('[name=car_ids]').forEach(box=>box.checked=false);
  const data=fixture(),requests=[];
  w.service.request=async(path,options)=>{
   requests.push(path);
   if(path==='/api/drivers'){const record=JSON.parse(options.body);assert.equal(record.id,1);assert.equal(record.phone,'');assert.equal(record.car_ids,undefined);Object.assign(data.drivers[0],record);}
   if(path==='/api/drivers/delete')data.drivers=data.drivers.filter(driver=>driver.id!==JSON.parse(options.body).id);
   return {ok:true,json:async()=>structuredClone(data)};
  };
  await f.onsubmit({preventDefault(){}});assert.equal(d.querySelector('#modal').open,false);assert.match(d.querySelector('#driverRows').textContent,/白班/);
  w.confirmDialog=async()=>false;await w.removeDriver(1);assert.equal(requests.includes('/api/drivers/delete'),false);
  w.confirmDialog=async()=>true;await w.removeDriver(1);assert.doesNotMatch(d.querySelector('#driverRows').textContent,/张师傅/);
 }finally{h.close()}
});


test('vehicles assign drivers and driver forms only edit profile fields',async()=>{
 const h=await page('/cars'),w=h.w,d=w.document;
 try{
  assert.match(d.querySelector('table:has(#cars) th:nth-child(2)').textContent,/司机/);
  w.carForm(1);const f=d.querySelector('#form');assert.equal(f.elements.vin,undefined);
  assert.equal(f.querySelectorAll('[name=driver_ids]:checked').length,1);
  assert.match(f.textContent,/张师傅/);assert.equal(w.frontendDirty(),false);
  w.driverForm(1);assert.equal(f.querySelectorAll('[name=car_ids]').length,0);
 }finally{h.close()}
});

test('the vehicle detail edit button opens and saves the current vehicle',async()=>{
 const h=await page('/cars/2'),w=h.w,d=w.document,state=fixture();
 try{
  const button=d.querySelector('.vehicle-profile button');
  assert.ok(button,'the vehicle profile has an edit button');
  assert.equal(button.textContent,'编辑');
  button.click();

  const modal=d.querySelector('#modal'),form=d.querySelector('#form');
  assert.equal(modal.open,true);
  assert.equal(d.querySelector('#title').textContent,'编辑车辆');
  assert.equal(form.elements.plate.value,'测试002');
  assert.equal(form.elements.note.value,'');
  assert.deepEqual([...form.querySelectorAll('[name=driver_ids]:checked')].map(box=>box.value),['1']);

  w.service.request=async(path,options)=>{
   if(path==='/api/cars'){
    const record=JSON.parse(options.body);
    Object.assign(state.cars.find(car=>car.id===record.id),record);
   }
   return {ok:true,json:async()=>structuredClone(state)};
  };
  form.elements.plate.value='测试009';
  form.elements.note.value='新备注';
  await form.onsubmit({preventDefault(){}});
  assert.equal(modal.open,false);
  assert.equal(d.querySelector('#pageTitle').textContent,'测试009');
  assert.match(d.querySelector('.vehicle-profile').textContent,/新备注/);
 }finally{h.close()}
});

test('the vehicle detail edit button is unavailable to guests',async()=>{
 const h=await page('/cars/2',{admin:false});
 try{
  assert.equal(h.w.document.querySelector('.vehicle-profile button'),null);
 }finally{h.close()}
});


test('driver actions are displayed after vehicles in the final column',async()=>{
 const h=await page('/drivers'),d=h.w.document;
 try{
  assert.deepEqual([...d.querySelectorAll('table th')].map(th=>th.textContent),['司机姓名','手机','车辆','备注','操作']);
  assert.equal(d.querySelector('#driverRows tr td:last-child button').textContent,'编辑');
  assert.match(d.querySelector('#driverRows tr td:nth-child(3)').textContent,/测试001.*测试002/);
 }finally{h.close()}
});

test('car driver selection saves and clears while search totals and export agree',async()=>{
 const h=await page('/cars'),w=h.w,d=w.document;
 try{
  const state=fixture();state.drivers[0].car_ids=[1];
  w.service.request=async(path,options)=>{
   if(path==='/api/cars'){
    const record=JSON.parse(options.body);assert.equal(record.id,2);
    assert.deepEqual(Array.from(record.driver_ids),[1,2]);
    state.drivers.forEach(driver=>driver.car_ids=[...driver.car_ids.filter(id=>id!==2),2]);
   }
   return {ok:true,json:async()=>structuredClone(state)};
  };
  w.carForm(2);const form=d.querySelector('#form');form.querySelectorAll('[name=driver_ids]').forEach(box=>box.checked=true);
  await form.onsubmit({preventDefault(){}});assert.match(d.querySelector('#cars').textContent,/李师傅/);
  w.service.request=async()=>({ok:true,json:async()=>({...fixture(),drivers:[]})});await w.load();
  assert.ok([...d.querySelectorAll('#cars tr')].every(row=>row.cells[1].textContent===''));
  w.service.request=async()=>({ok:true,json:async()=>state});await w.load();
  d.querySelector('#search').value='李师傅';w.render();assert.equal(d.querySelectorAll('#cars tr').length,1);
  assert.equal(d.querySelector('#cars tr a').textContent,'测试002');
  assert.match(d.querySelector('#vehicleOverviewTotals').textContent,/1 辆.*1 笔/);
  await w.exportVehicleOverview();assert.equal(h.calls.at(-1).args.ids.length,1);
 }finally{h.close()}
});

test('address actions use a compact right-aligned desktop column',()=>{
 const css=readFileSync(new URL('../style.css',import.meta.url),'utf8');
 assert.match(css,/table:has\(#addressRows\) th:last-child,table:has\(#addressRows\) td:last-child\{width:1%;white-space:nowrap;text-align:right\}/);
});

test('vehicle and category actions are compact and right aligned',()=>{
 const css=readFileSync(new URL('../style.css',import.meta.url),'utf8');
 assert.ok(css.includes('#cars tr > :nth-child(7), table:has(#cars) thead th:nth-child(7){text-align:right;white-space:nowrap;width:1%}'));
 assert.ok(css.includes('.category-lists th:last-child,.category-lists td:last-child{width:1%;white-space:nowrap;text-align:right}'));
});


test('operation headings stay left aligned within their compact columns',()=>{
 const css=readFileSync(new URL('../style.css',import.meta.url),'utf8');
 assert.ok(css.includes('table:has(#cars) thead th:nth-child(7),table:has(#addressRows) th:last-child,.category-lists th:last-child,.drivers-table th:last-child{text-align:left}'));
});

test('empty counterparties render as blank ledger cells',async()=>{
 for(const route of ['/entries','/cars/1']){
  const h=await page(route),w=h.w,d=w.document;
  try{
   const state=fixture();state.entries.forEach(entry=>entry.party='');
   w.service.request=async()=>({ok:true,json:async()=>state});await w.load();
   assert.ok([...d.querySelectorAll('#vehicleEntries td[data-label="往来方"]')].every(cell=>cell.textContent===''));
  }finally{h.close()}
 }
});

test('driver header filter includes unassigned and updates rows totals export and clear',async()=>{
 const h=await page('/cars'),w=h.w,d=w.document;
 try{
  assert.match(d.querySelector('table:has(#cars) th:nth-child(2)').textContent,/司机.*▾/);
  assert.match(d.querySelector('#vehicleDriverChoices').textContent,/未分配司机/);
  w.toggleAllVehicleDrivers();assert.match(d.querySelector('#vehicleOverviewTotals').textContent,/0 辆/);
  w.toggleVehicleDriver({value:'1',checked:true});assert.equal(d.querySelectorAll('#cars tr').length,2);
  d.querySelector('#vehicleDriverSearch').value='李';w.renderVehicleDriverFilter();assert.doesNotMatch(d.querySelector('#vehicleDriverChoices').textContent,/张师傅/);
  w.toggleAllVehicleDrivers();w.toggleAllVehicleDrivers();w.toggleVehicleDriver({value:'unassigned',checked:true});
  assert.match(d.querySelector('#vehicleOverviewTotals').textContent,/0 辆/);
  w.clearFilters();assert.equal(d.querySelectorAll('#cars tr').length,2);
  const state=fixture();state.drivers[0].car_ids=[1];w.service.request=async()=>({ok:true,json:async()=>state});await w.load();
  w.toggleAllVehicleDrivers();w.toggleVehicleDriver({value:'unassigned',checked:true});
  assert.equal(d.querySelector('#cars tr a').textContent,'测试002');
  await w.exportVehicleOverview();assert.equal(h.calls.at(-1).args.ids.length,1);
 }finally{h.close()}
});

test('address lists switch by tab and keep both searches',async()=>{
 const h=await page('/addresses'),w=h.w,d=w.document;
 try{
  assert.equal(d.querySelector('#commonAddressPanel').hidden,false);
  assert.equal(d.querySelector('#customAddressPanel').hidden,true);
  assert.equal(d.querySelector('#commonAddressTab').getAttribute('aria-selected'),'true');
  d.querySelector('#addressSearch').value='汕尾';
  d.querySelector('#customAddressSearch').value='枣庄';
  const press=selector=>{const button=d.querySelector(selector);w.eval(button.getAttribute('onclick'))};
  press('#customAddressTab');
  assert.equal(d.querySelector('#commonAddressPanel').hidden,true);
  assert.equal(d.querySelector('#customAddressPanel').hidden,false);
  assert.equal(d.querySelector('#customAddressTab').getAttribute('aria-selected'),'true');
  assert.equal(d.querySelector('#addressSearch').value,'汕尾');
  assert.equal(d.querySelector('#customAddressSearch').value,'枣庄');
  press('#commonAddressTab');
  assert.equal(d.querySelector('#commonAddressPanel').hidden,false);
  assert.equal(d.querySelector('#addressSearch').value,'汕尾');
  assert.equal(d.querySelector('#customAddressSearch').value,'枣庄');
 }finally{h.close()}
});

test('custom addresses have a separate searchable CRUD list and editable form',async()=>{
 const h=await page('/addresses'),w=h.w,d=w.document;
 try{
  assert.equal(d.querySelectorAll('#customAddressRows tr').length,2);
  assert.doesNotMatch(d.querySelector('#addressRows').textContent,/上海/);
  d.querySelector('#customAddressSearch').value='杭州';w.renderCustomAddressRows();
  assert.doesNotMatch(d.querySelector('#customAddressRows').textContent,/上海/);
  w.customAddressForm(2);const form=d.querySelector('#form');assert.equal(form.elements.name.value,'杭州');
  form.elements.detail.value='小区602室';let record;
  w.service.request=async(path,options)=>{record=JSON.parse(options.body);throw Error('保存失败')};
  await form.onsubmit({preventDefault(){}});assert.equal(record.id,2);assert.equal(record.detail,'小区602室');assert.equal(form.elements.detail.value,'小区602室');
  w.customAddressForm();assert.equal(form.elements.name.value,'');
 }finally{h.close()}
});

test('custom address search survives data refresh, creation, editing and deletion until cleared',async()=>{
 const h=await page('/addresses'),{w}=h,d=w.document,state=fixture();
 try{
  state.addresses[0].name='嘉兴南站';
  w.service.request=async(path,options)=>{
   if(path==='/api/addresses'){
    const record=JSON.parse(options.body);
    if(record.id)Object.assign(state.addresses.find(row=>row.id===record.id),record);
    else state.addresses.push({...record,id:3,active:1});
   }
   if(path==='/api/addresses/delete-preview')return {ok:true,json:async()=>({count:0})};
   if(path==='/api/addresses/delete')state.addresses.find(row=>row.id===JSON.parse(options.body).id).active=0;
   return {ok:true,json:async()=>structuredClone(state)};
  };
  const setSearch=value=>{
   const input=d.querySelector('#customAddressSearch');
   input.value=value;
   input.dispatchEvent(new w.Event('input',{bubbles:true}));
   w.renderCustomAddressRows();
  };
  const checkList=(query,names)=>{
   assert.equal(d.querySelector('#customAddressSearch').value,query);
   const links=[...d.querySelectorAll('#customAddressRows .address-ledger-link')];
   assert.deepEqual(links.map(link=>link.textContent).sort(),names.slice().sort());
  };
  await w.load();
  setSearch('嘉兴');
  checkList('嘉兴',['嘉兴南站']);

  state.addresses[0].detail='东门';
  await w.load();
  checkList('嘉兴',['嘉兴南站']);
  assert.match(d.querySelector('#customAddressRows').textContent,/东门/);

  w.customAddressForm();
  const form=d.querySelector('#form');
  form.elements.name.value='嘉兴北站';
  await form.onsubmit({preventDefault(){}});
  checkList('嘉兴',['嘉兴南站','嘉兴北站']);

  w.customAddressForm(1);
  form.elements.name.value='湖州南站';
  await form.onsubmit({preventDefault(){}});
  checkList('嘉兴',['嘉兴北站']);

  await w.removeAddress(3);
  await d.querySelector('[data-confirm-address-delete]').onclick();
  checkList('嘉兴',[]);
  assert.match(d.querySelector('#customAddressRows').textContent,/没有匹配/);
  await w.load();
  checkList('嘉兴',[]);

  setSearch('');
  await w.load();
  checkList('',['湖州南站','杭州']);
 }finally{h.close()}
});

test('custom addresses save delete and become route suggestions',async()=>{
 const h=await page('/addresses'),w=h.w,d=w.document,state=fixture();
 try{
  w.service.request=async(path,options={})=>{
   if(path==='/api/addresses'){const record=JSON.parse(options.body);state.addresses.push({id:3,active:1,...record});}
   if(path==='/api/addresses/delete-preview')return {ok:true,json:async()=>({count:0})};
   if(path==='/api/addresses/delete')state.addresses.find(address=>address.id===JSON.parse(options.body).id).active=0;
   return {ok:true,json:async()=>structuredClone(state)};
  };
  w.customAddressForm();let form=d.querySelector('#form');form.elements.name.value='西湖仓库';form.elements.detail.value='8号门';
  await form.onsubmit({preventDefault(){}});assert.match(d.querySelector('#customAddressRows').textContent,/西湖仓库.*8号门/);
  w.entryForm(1);form=d.querySelector('#form');form.elements.start_address.value='xihu';w.suggest('start');
  assert.match(d.querySelector('#start-list').textContent,/西湖仓库/);
  await w.removeAddress(3);
  assert.equal(d.querySelector('#addressDeleteDialog [data-address-replacement]').hidden,true);
  assert.match(d.querySelector('#customAddressRows').textContent,/西湖仓库/);
  await d.querySelector('[data-confirm-address-delete]').onclick();
  assert.doesNotMatch(d.querySelector('#customAddressRows').textContent,/西湖仓库/);
 }finally{h.close()}
});

test('deleting a referenced address requires a selected active custom address and renewed confirmation after a count change',async()=>{
 const h=await page('/addresses'),{w}=h,d=w.document,state=fixture(),deletes=[];
 try{
  state.addresses[1].aliases=['临安仓'];
  state.addresses.push(
   {id:3,name:'旧杭州',active:0},
   {id:4,name:'杭州市',region_code:'330100',active:1}
  );
  w.service.request=async(path,options)=>{
   let result=state;
   if(path==='/api/addresses/delete-preview')result={count:3};
   if(path==='/api/addresses/delete'){
    deletes.push(JSON.parse(options.body));
    if(deletes.length===1)result={status:'references_changed',count:4};
    else {state.addresses[0].active=0;result={ok:true}}
   }
   return {ok:true,json:async()=>structuredClone(result)};
  };
  await w.load();await w.removeAddress(1);
  const dialog=d.querySelector('#addressDeleteDialog');
  const confirm=dialog.querySelector('[data-confirm-address-delete]');
  assert.equal(confirm.disabled,true);
  assert.match(dialog.querySelector('[data-delete-count]').textContent,/上海.*3/);
  const search=dialog.querySelector('[data-replacement-search]');
  for(const term of ['', '杭州', 'hangzhou', 'lac']){
   search.value=term;search.dispatchEvent(new w.Event('input'));
   assert.deepEqual([...dialog.querySelectorAll('input[type=radio]')].map(r=>r.value),['2']);
  }
  dialog.querySelector('input[value="2"]').click();
  assert.match(dialog.querySelector('[data-replacement-summary]').textContent,/上海\s*→\s*杭州/);
  await confirm.onclick();
  assert.equal(dialog.open,true);
  assert.match(dialog.querySelector('[data-delete-count]').textContent,/4/);
  assert.equal(deletes.length,1);
  assert.equal(state.addresses[0].active,1);
  await confirm.onclick();
  assert.deepEqual(deletes,[
   {id:1,expected_count:3,replacement_id:2},
   {id:1,expected_count:4,replacement_id:2}
  ]);
  assert.equal(d.querySelector('#addressDeleteDialog'),null);
 }finally{h.close()}
});

test('deletion with references and no eligible address can be cancelled without a write',async()=>{
 const h=await page('/addresses'),{w}=h,state=fixture(),requests=[];
 try{
  state.addresses=state.addresses.slice(0,1);
  w.service.request=async path=>{
   requests.push(path);
   return {ok:true,json:async()=>path==='/api/addresses/delete-preview'?{count:12}:state};
  };
  await w.load();await w.removeAddress(1);
  const dialog=w.document.querySelector('#addressDeleteDialog');
  assert.equal(dialog.querySelector('[data-confirm-address-delete]').disabled,true);
  assert.match(dialog.querySelector('[data-replacement-empty]').textContent,/先新增/);
  dialog.querySelector('[data-cancel-address-delete]').click();
  assert.equal(w.document.querySelector('#addressDeleteDialog'),null);
  assert.equal(requests.includes('/api/addresses/delete'),false);
 }finally{h.close()}
});

test('an unavailable replacement can be refreshed before trying again',async()=>{
 const h=await page('/addresses'),{w}=h,state=fixture();
 try{
  const writes=[];
  w.service.request=async(path,options)=>{
   if(path==='/api/addresses/delete-preview')return {ok:true,json:async()=>({count:1})};
   if(path==='/api/addresses/delete'){
    writes.push(JSON.parse(options.body));
    state.addresses[1].active=0;
    return {ok:false,json:async()=>({error:'替换地址已停用'})};
   }
   return {ok:true,json:async()=>structuredClone(state)};
  };
  await w.load();await w.removeAddress(1);
  const dialog=w.document.querySelector('#addressDeleteDialog');
  dialog.querySelector('input[value="2"]').click();
  await dialog.querySelector('[data-confirm-address-delete]').onclick();
  assert.match(dialog.querySelector('[role=alert]').textContent,/已停用/);
  await dialog.querySelector('[data-reload-replacements]').onclick();
  assert.equal(dialog.querySelector('[data-confirm-address-delete]').disabled,true);
  assert.equal(dialog.querySelector('input[name=replacement_id]'),null);
  assert.equal(state.addresses[0].active,1);
  assert.deepEqual(writes,[{id:1,expected_count:1,replacement_id:2}]);
 }finally{h.close()}
});

test('entry deletion requires confirmation retains failed input and refreshes after success',async()=>{
 for(const route of ['/entries','/cars/1']){
  const h=await page(route),w=h.w,d=w.document,state=fixture(),requests=[];
  try{
   w.entryForm(1);assert.equal(d.querySelector('#deleteRecord').hidden,true);
   w.editLedgerEntry(2);assert.equal(d.querySelector('#deleteRecord').hidden,false);
   d.querySelector('#form').elements.note.value='尚未保存';
   w.service.request=async(path,options)=>{requests.push(path);return {ok:true,json:async()=>state}};
   w.confirmDialog=async message=>{assert.match(message,/测试001/);assert.match(message,/100\.00/);return false};
   await w.deleteEditedRecord();assert.equal(requests.length,0);assert.equal(d.querySelector('#form').elements.note.value,'尚未保存');
   w.confirmDialog=async()=>true;w.service.request=async()=>{throw Error('删除失败')};
   await w.deleteEditedRecord();assert.equal(d.querySelector('#modal').open,true);assert.equal(d.querySelector('#save').disabled,false);assert.equal(d.querySelector('#form').elements.note.value,'尚未保存');
   let finish;
   w.service.request=async(path,options)=>{
    requests.push(path);
    if(path==='/api/entries/delete'){assert.equal(JSON.parse(options.body).id,2);await new Promise(resolve=>finish=resolve);state.entries=state.entries.filter(entry=>entry.id!==2);}
    return {ok:true,json:async()=>state};
   };
   const deleting=w.deleteEditedRecord();await new Promise(resolve=>setTimeout(resolve,0));assert.equal(w.frontendBusy(),true);await w.deleteEditedRecord();
   finish();await deleting;assert.equal(requests.filter(path=>path==='/api/entries/delete').length,1);assert.equal(d.querySelector('#modal').open,false);assert.equal(w.frontendBusy(),false);
   w.driverForm(1);assert.equal(d.querySelector('#deleteRecord').hidden,true);
  }finally{h.close()}
 }
});


test('vehicle deletion blocks recorded vehicles and confirms empty vehicles',async()=>{
 const h=await page('/cars'),w=h.w,d=w.document,state=fixture();
 try{
  let requests=0,confirmations=0;
  w.service.request=async(path,options)=>{requests++;return {ok:true,json:async()=>state}};
  w.confirmDialog=async()=>{confirmations++;return true};w.carForm(1);
  assert.equal(d.querySelector('#deleteRecord').hidden,false);await w.deleteEditedRecord();
  assert.match(d.querySelector('#error').textContent,/收支记录/);assert.equal(requests,0);assert.equal(confirmations,0);
  state.entries=[];w.service.request=async()=>({ok:true,json:async()=>state});await w.load();w.carForm(1);
  w.confirmDialog=async message=>{assert.match(message,/测试001/);return false};await w.deleteEditedRecord();assert.equal(d.querySelector('#modal').open,true);
  w.confirmDialog=async()=>true;w.service.request=async(path,options)=>{
   if(path==='/api/cars/delete'){assert.equal(JSON.parse(options.body).id,1);state.cars=state.cars.filter(car=>car.id!==1);state.drivers.forEach(driver=>driver.car_ids=driver.car_ids.filter(id=>id!==1));}
   return {ok:true,json:async()=>state};
  };
  await w.deleteEditedRecord();assert.equal(d.querySelector('#modal').open,false);assert.doesNotMatch(d.querySelector('#cars').textContent,/测试001/);
  w.carForm();assert.equal(d.querySelector('#deleteRecord').hidden,true);
 }finally{h.close()}
});

test('entry calendar changes the form date without changing list filters or losing edits',async()=>{
 const h=await page('/entries'),w=h.w,d=w.document;
 try{
  w.editLedgerEntry(1);
  const f=d.querySelector('#form'),date=f.elements.date;
  f.elements.note.value='保留这条备注';
  date.click();
  const panel=d.querySelector('#ledgerCalendar');
  assert.equal(panel.matches(':popover-open'),true);
  assert.equal(panel.closest('dialog'),d.querySelector('#modal'));
  assert.equal(d.querySelector('#calendarMonthTitle').textContent,'2026年10月');
  assert.equal(d.querySelector('.calendar-day.selected').getAttribute('aria-label').startsWith('2026-10-25'),true);
  w.changeCalendarMonth(1);w.chooseCalendarDay('2026-11-03');
  assert.equal(date.value,'2026-11-03');
  assert.equal(f.elements.note.value,'保留这条备注');
  assert.equal(d.querySelector('#start').value,'');
  assert.equal(d.querySelector('#end').value,'');
  assert.match(d.querySelector('#subtotal').textContent,/81 笔/);
  assert.equal(d.activeElement,date);
  date.click();w.chooseCalendarDay('');
  await f.onsubmit({preventDefault(){}});
  assert.match(d.querySelector('#error-date').textContent,/请填写/);
  assert.equal(d.querySelector('#modal').open,true);
  w.entryForm();f.elements.date.click();
  assert.equal(panel.matches(':popover-open'),true);
  await w.requestClose();
  assert.equal(panel.matches(':popover-open'),false);
  d.querySelector('#start').click();w.chooseCalendarDay('2026-10-31');
  assert.equal(panel.parentElement,d.body);
  assert.match(d.querySelector('#subtotal').textContent,/11 笔/);
 }finally{h.close()}
});

test('workspace navigation preserves the sidebar and account node',async()=>{
 const h=await page('/cars');
 try{
  const {w}=h,d=w.document,account=d.querySelector('#accountButton');
  for(const route of ['/entries','/addresses','/drivers','/categories','/cars/1','/cars']){
   w.navigateWorkspace('#'+route);
   assert.equal(d.querySelector('#accountButton'),account);
   assert.ok(d.querySelector('aside nav a[aria-current="page"]'));
  }
  assert.equal(w.accountReads,1);
 }finally{h.close()}
});

test('batch selection is limited to the current page and requires confirmation',async()=>{
 const h=await page('/entries');
 try{
  const {w}=h,d=w.document;
  d.querySelector('#ledgerBatchToggle').click();
  const remove=d.querySelector('#ledgerBatchDelete');
  assert.equal(remove.disabled,true);
  d.querySelector('#ledgerSelectPage').click();
  assert.equal(d.querySelectorAll('#vehicleEntries input:checked').length,20);
  w.goVehiclePage(2);
  assert.equal(remove.disabled,true);
  const box=d.querySelector('#vehicleEntries input');
  box.click();
  w.confirmDialog=async()=>false;
  await remove.onclick();
  assert.equal(box.checked,true);
  w.confirmDialog=async()=>true;
  let ids;
  w.service.request=async(path,options)=>{
   assert.equal(path,'/api/entries/delete-batch');
   ids=JSON.parse(options.body).ids;
   return {ok:true};
  };
  await remove.onclick();
  assert.deepEqual(ids,[Number(box.value)]);
  assert.equal(remove.disabled,true);
  assert.match(d.querySelector('#subtotal').textContent,/80 笔/);
 }finally{h.close()}
});

test('vehicle overview subtotal follows the same filters as the footer',async()=>{
 const h=await page('/cars'),w=h.w,d=w.document;
 try{
  const subtotal=d.querySelector('#vehicleOverviewSubtotal');
  const footer=d.querySelector('#vehicleOverviewTotals');
  assert.match(subtotal.textContent,/81 笔 · 收入 ¥4,100\.00 · 支出 ¥4,000\.00 · 差额 ¥100\.00/);
  assert.match(footer.textContent,/81 笔/);
  d.querySelector('#search').value='测试002';
  d.querySelector('#start').value='2026-10-28';
  d.querySelector('#end').value='2026-10-28';
  w.toggleAllVehicleDrivers();
  w.toggleVehicleDriver({value:'1',checked:true});
  assert.match(subtotal.textContent,/1 笔 · 收入 ¥100\.00 · 支出 ¥0\.00 · 差额 ¥100\.00/);
  assert.match(footer.textContent,/1 笔/);
  assert.match(footer.textContent,/100\.00/);
  d.querySelector('#search').value='不存在的车辆';
  w.render();
  assert.match(subtotal.textContent,/0 笔 · 收入 ¥0\.00 · 支出 ¥0\.00 · 差额 ¥0\.00/);
  assert.match(footer.textContent,/0 笔/);
  d.querySelector('#start').value='2026-10-29';
  w.render();
  assert.match(subtotal.textContent,/开始日期不能晚于结束日期/);
 }finally{h.close()}
});

test('ledger search combines vehicle and entry fields and restores on return',async()=>{
 const h=await page('/entries',{admin:false}),w=h.w,d=w.document;
 try{
  const search=value=>{
   const input=d.querySelector('#ledgerSearch');
   input.value=value;
   input.dispatchEvent(new w.Event('input'));
  };
  search('测试002 张师傅 运费 客户');
  assert.match(d.querySelector('#subtotal').textContent,/1 笔/);
  await w.exportVehicleRows();
  assert.equal(h.calls.at(-1).args.ids.join(','),'81');
  w.navigateWorkspace('#/cars/2');
  w.navigateWorkspace('#/entries');
  assert.equal(d.querySelector('#ledgerSearch').value,'测试002 张师傅 运费 客户');
  d.querySelector('#end').value='2026-10-27';
  w.renderVehicleEntries();
  assert.match(d.querySelector('#subtotal').textContent,/0 笔/);
  w.clearFilters();
  assert.equal(d.querySelector('#ledgerSearch').value,'');
  search('小区602室');
  assert.match(d.querySelector('#subtotal').textContent,/1 笔/);
 }finally{h.close()}
});

test('date filter updates the summary cards and leaves other filters to the list',async()=>{
 for(const route of ['/entries','/cars/1']){
  const h=await page(route),w=h.w,d=w.document;
  try{
   const cards=()=>[...d.querySelectorAll(route==='/entries'?'#stats .stat':'.detail-stats .stat')];
   const text=()=>cards().map(card=>card.textContent).join(' ');
   const balance=()=>cards().at(-1).querySelector('strong');
   assert.match(text(),/累计收入/);
   assert.match(text(),/累计支出/);
   assert.match(text(),route==='/entries'?/¥ 4,100\.00/:/¥ 4,000\.00/);
   assert.match(text(),/¥ 4,000\.00/);
   if(route==='/entries'){
    assert.match(cards()[0].textContent,/2 台/);
    assert.equal(balance().style.color,'rgb(20, 131, 101)');
   }
   d.querySelector('#start').value='2026-10-25';
   d.querySelector('#end').value='2026-10-25';
   w.renderVehicleEntries();
   assert.match(text(),/期间收入/);
   assert.match(text(),/期间支出/);
   assert.match(text(),/¥ 600\.00/);
   assert.equal((text().match(/¥ 600\.00/g)||[]).length,2);
   assert.match(cards().at(-1).textContent,/¥ 0\.00/);
   assert.equal(balance().style.color,'var(--muted)');
   if(route==='/entries'){
    assert.match(cards()[0].textContent,/2 台/);
    d.querySelector('#ledgerSearch').value='不存在的账目';
    d.querySelector('#ledgerSearch').dispatchEvent(new w.Event('input'));
    assert.match(d.querySelector('#subtotal').textContent,/0 笔/);
    assert.match(text(),/¥ 600\.00/);
    assert.equal((text().match(/¥ 600\.00/g)||[]).length,2);
   }
   d.querySelector('#start').value='2026-10-31';
   d.querySelector('#end').value='2026-10-25';
   w.renderVehicleEntries();
   assert.match(text(),/累计收入/);
   assert.match(text(),route==='/entries'?/¥ 4,100\.00/:/¥ 4,000\.00/);
   w.clearFilters();
   assert.match(text(),/累计收入/);
   assert.match(text(),/累计支出/);
   assert.match(text(),route==='/entries'?/¥ 4,100\.00/:/¥ 4,000\.00/);
   if(route==='/entries')assert.equal(balance().style.color,'rgb(20, 131, 101)');
  }finally{h.close()}
 }
});


test('vehicle income and expense counts follow dates and keep amount sorting aligned',async()=>{
 const h=await page('/cars'),w=h.w,d=w.document;
 try{
  const state=fixture();
  state.cars.push({id:3,plate:'测试003'});
  const entry=state.entries[0];
  state.entries=[
   ...[1,2,3].map(id=>({...entry,id})),
   {...entry,id:4,car_id:2,cents:40000},
   {...entry,id:5,car_id:2,kind:'支出',date:'2026-10-26'}
  ];
  w.service.request=async()=>({ok:true,json:async()=>state});
  await w.load();
  const counts=()=>Array.from(d.querySelectorAll('#cars .vehicle-entry-count'),cell=>cell.textContent);
  const plates=()=>Array.from(d.querySelectorAll('#cars .vehicle-link'),link=>link.textContent);
  assert.deepEqual(counts(),['3/0','1/1','0/0']);
  assert.equal(d.querySelector('.vehicle-entry-count').dataset.label,'收支笔数');
  w.toggleOverviewAmountSort(3);
  assert.deepEqual(plates(),['测试002','测试001','测试003']);
  d.querySelector('#start').value='2026-10-26';
  w.render();
  assert.equal(d.querySelector('#cars a[href="#/cars/2"]').closest('tr').cells[2].textContent,'0/1');
  assert.equal(d.querySelector('#cars a[href="#/cars/2"]').closest('tr').cells[4].classList.contains('expense'),true);
 }finally{h.close()}
});

test('both ledger pagers offer 100 entries and show the remaining entries on page two',async()=>{
 for(const route of ['/entries','/cars/1']){
  const h=await page(route),{w}=h,d=w.document,state=fixture();
  try{
   state.entries=Array.from({length:106},(_,i)=>({...state.entries[0],id:i+1,car_id:1}));
   w.service.request=async()=>({ok:true,json:async()=>state});await w.load();
   const selector=()=>d.querySelector('#vehiclePagination select');
   assert.deepEqual([...selector().options].map(option=>option.value),['20','50','80','100']);
   w.goVehiclePage(2);
   selector().value='100';w.changeVehiclePageSize(selector().value);
   assert.equal(selector().value,'100');
   assert.equal(d.querySelectorAll('#vehicleEntries tr').length,100);
   w.goVehiclePage(2);
   assert.equal(d.querySelectorAll('#vehicleEntries tr').length,6);
   assert.match(d.querySelector('#vehiclePagination').textContent,/当前 101–106 条/);
  }finally{h.close()}
 }
});
test('changing an unmatched project keeps page, batch selection and focused option until invoice criteria change',async()=>{
 const h=await page('/entries'),{w}=h,d=w.document,state=fixture();
 try{
  for(const [i,entry] of state.entries.entries()){
   Object.assign(entry,{kind:'支出',category:i<71?'司机工资':'办证费',invoiced:i<71?1:0});
  }
  w.service.request=async()=>({ok:true,json:async()=>state});await w.load();
  w.toggleRoute('invoiced',{value:'否',checked:false});
  w.goVehiclePage(2);
  d.querySelector('#ledgerBatchToggle').click();
  const selected=d.querySelector('#vehicleEntries .ledger-select input');selected.click();
  const pageInfo=d.querySelector('#vehiclePagination').textContent;
  const summary=d.querySelector('#subtotal').textContent;
  const trigger=d.querySelector('th [aria-controls="projectPopover"]');
  w.openProjectFilter(trigger);
  const option=d.querySelector('#projectChoices .no-ledger-matches input');
  option.focus();
  for(const checked of [false,true,false]){
   option.checked=checked;w.toggleVehicleProject(option);
   assert.equal(d.querySelector('#vehiclePagination').textContent,pageInfo);
   assert.equal(d.querySelector('#subtotal').textContent,summary);
   assert.equal(selected.isConnected&&selected.checked,true);
   assert.equal(d.activeElement,option);
   assert.equal(d.querySelector('#projectChoices .project-all').getAttribute('aria-pressed'),String(checked));
   assert.equal(trigger.classList.contains('is-filtered'),!checked);
  }
  w.toggleRoute('invoiced',{value:'否',checked:true});
  assert.match(d.querySelector('#subtotal').textContent,/71 笔/);
  assert.ok([...d.querySelectorAll('#vehicleEntries [data-column="project"]')].every(cell=>cell.textContent==='司机工资'));
 }finally{h.close()}
});
test('ledger options group by other filters across pages and allow checking zero-match projects',async()=>{
 const h=await page('/entries',{admin:false}),{w}=h,d=w.document,state=fixture();
 try{
  const rows=state.entries.slice(0,25);
  for(const entry of rows)Object.assign(entry,{kind:'支出',category:'运费',invoiced:1,date:'2026-10-31',party:'客户'});
  Object.assign(rows[0],{category:'办公费',date:'2026-10-01'});
  Object.assign(rows[1],{category:'充电费',invoiced:0,car_id:2,party:'油站',note:'未结清'});
  Object.assign(rows[2],{category:'保险费',invoiced:0});
  state.entries=rows;
  w.service.request=async()=>({ok:true,json:async()=>state});await w.load();
  const trigger=id=>d.querySelector('th [aria-controls="'+id+'"]');
  const groups=id=>[...d.querySelectorAll('#'+id+' .project-chip')].map(chip=>[
   chip.querySelector('span').firstChild.textContent,chip.classList.contains('no-ledger-matches')
  ]);
  w.toggleAllRoutes('invoiced');w.toggleRoute('invoiced',{value:'是',checked:true});
  w.openProjectFilter(trigger('projectPopover'));
  assert.ok(![...d.querySelectorAll('#vehicleEntries [data-column="project"]')].some(cell=>cell.textContent==='办公费'));
  assert.deepEqual(groups('projectChoices'),[['办公费',false],['运费',false],['保险费',true],['充电费',true]]);
  const projectToggle=d.querySelector('#projectPopover .filter-option-sort');projectToggle.click();
  assert.deepEqual(groups('projectChoices'),[['运费',false],['办公费',false],['充电费',true],['保险费',true]]);
  const search=d.querySelector('#projectSearch');search.value='fei';search.dispatchEvent(new w.Event('input'));
  assert.deepEqual(groups('projectChoices'),[['运费',false],['办公费',false],['充电费',true],['保险费',true]]);
  const project=name=>[...d.querySelectorAll('#projectChoices input')].find(input=>JSON.parse(input.value)[1]===name);
  assert.equal(project('充电费').checked,true);
  w.toggleVehicleProject({value:project('充电费').value,checked:false});
  assert.equal(project('充电费').checked,false);
  assert.equal(project('充电费').disabled,false);
  w.toggleVehicleProject({value:project('充电费').value,checked:true});
  assert.equal(project('充电费').checked,true);
  w.allVehicleProjects();w.toggleVehicleProject({value:project('办公费').value,checked:true});
  assert.equal(project('运费').checked,false);
  assert.deepEqual(groups('projectChoices')[0],['运费',false]);
  w.openLedgerVehicleFilter(trigger('ledgerVehiclePopover'));
  assert.deepEqual(groups('ledgerVehicleChoices'),[['测试001',false],['测试002',true]]);
  w.openKindFilter(trigger('kindPopover'));
  assert.deepEqual(groups('kindChoices'),[['支出',false],['收入',true]]);
  for(const [side,value] of [['party','油站'],['note','未结清'],['invoiced','否']]){
   w.openRouteFilter(trigger(side+'RoutePopover'),side);
   assert.ok(groups(side+'RouteChoices').some(([text,missing])=>text===value&&missing));
  }
  w.clearFilters();
  assert.ok(groups('projectChoices').every(([,missing])=>!missing));
  d.querySelector('#start').value='2026-10-15';d.querySelector('#ledgerSearch').value='油站';w.renderVehicleEntries();
  assert.deepEqual(groups('projectChoices').filter(([,missing])=>!missing),[['充电费',false]]);
  assert.deepEqual(groups('invoicedRouteChoices'),[['否',false],['是',true]]);
 }finally{h.close()}
});
test('single-vehicle start and end options constrain each other independently',async()=>{
 const h=await page('/cars/1'),{w}=h,d=w.document,state=fixture();
 try{
  state.entries=state.entries.slice(0,4);
  for(const [i,[start,end,car]] of [['上海','杭州',1],['上海','宁波',1],['苏州','南京',1],['苏州','杭州',2]].entries()){
   Object.assign(state.entries[i],{start_address:start,end_address:end,car_id:car});
  }
  w.service.request=async()=>({ok:true,json:async()=>state});await w.load();
  const available=side=>[...d.querySelectorAll('#'+side+'RouteChoices .project-chip:not(.no-ledger-matches) input')].map(el=>el.value);
  w.toggleAllRoutes('end');w.toggleRoute('end',{checked:true,value:'杭州'});
  for(const side of ['start','end'])w.openRouteFilter(d.querySelector('th [aria-controls="'+side+'RoutePopover"]'),side);
  assert.deepEqual(available('start'),['上海']);
  assert.deepEqual(available('end').sort(),['杭州','宁波','南京'].sort());
  w.toggleAllRoutes('start');w.toggleRoute('start',{checked:true,value:'苏州'});
  assert.deepEqual(available('end'),['南京']);
  assert.deepEqual(available('start'),['上海']);
 }finally{h.close()}
});
test('filter option order is local and survives search and reopening',async()=>{
 const h=await page('/entries'),w=h.w,d=w.document;
 try{
  for(const id of ['ledgerVehiclePopover','kindPopover','projectPopover','startRoutePopover','endRoutePopover','partyRoutePopover']){
   const panel=d.getElementById(id);
   if(id.endsWith('RoutePopover'))w.renderRouteFilters(id.replace('RoutePopover',''));
   assert.equal(panel.querySelectorAll('.filter-option-sort').length,1,id);
  }
  const panel=d.querySelector('#ledgerVehiclePopover'),toggle=panel.querySelector('.filter-option-sort');
  const values=()=>Array.from(panel.querySelectorAll('.project-chip input'),box=>box.value);
  assert.deepEqual(values(),['1','2']);
  const originalFirst=d.querySelector('#vehicleEntries tr').textContent;
  toggle.click();
  assert.deepEqual(values(),['2','1']);
  assert.notEqual(d.querySelector('#vehicleEntries tr').textContent,originalFirst);
  assert.equal(d.querySelector('#vehicleEntries tr .vehicle-link').textContent,'测试002');
  assert.ok(panel.querySelector('.route-filter-choices').firstElementChild.matches('.project-all'));
  const selected=panel.querySelector('.project-chip input');
  selected.checked=false;
  w.toggleLedgerVehicle(selected);
  const search=d.querySelector('#ledgerVehicleSearch');
  search.value='002';
  w.renderLedgerVehicleFilter();
  assert.deepEqual(values(),['2']);
  assert.equal(panel.querySelector('.project-chip input').checked,false);
  panel.showPopover();
  panel.hidePopover();
  panel.showPopover();
  assert.equal(toggle.getAttribute('aria-label'),'当前倒序，切换为正序');
  assert.ok(toggle.querySelector('svg .filter-sort-arrow'));
  search.value='无结果';
  w.renderLedgerVehicleFilter();
  assert.deepEqual(values(),[]);
  w.navigateWorkspace('#/cars');
  assert.equal(d.querySelector('#ledgerVehiclePopover .filter-option-sort').getAttribute('aria-pressed'),'false');
  assert.equal(d.querySelectorAll('#vehicleDriverPopover .filter-option-sort').length,1);
 }finally{h.close()}
});

test('custom address aliases can be edited and used to find the formal address',async()=>{
 const h=await page('/addresses'),w=h.w,d=w.document;
 try{
  const state=fixture();
  state.addresses[0].aliases=['申城','沪上'];
  let payload;
  w.service.request=async(path,options)=>{
   if(options?.method==='POST'){
    payload=JSON.parse(options.body);
    state.addresses[0].aliases=payload.aliases;
   }
   return {ok:true,json:async()=>state};
  };
  await w.load();
  d.querySelector('#customAddressSearch').value='申城';
  w.renderCustomAddressRows();
  assert.match(d.querySelector('#customAddressRows').textContent,/上海/);
  w.customAddressForm(1);
  const fields=d.querySelector('#fields');
  assert.deepEqual([...fields.querySelectorAll('[name=aliases]')].map(input=>input.value),['申城','沪上']);
  fields.querySelector('[data-remove-alias]').click();
  fields.querySelector('[data-add-alias]').click();
  const aliases=fields.querySelectorAll('[name=aliases]');
  aliases[1].value='上海城';
  await d.querySelector('#form').onsubmit({preventDefault(){}});
  assert.deepEqual(payload.aliases,['沪上','上海城']);
  w.navigateWorkspace('#/entries');
  w.entryForm(1);
  const start=d.querySelector('#start-address');
  start.value='沪上';
  w.suggest('start');
  assert.match(d.querySelector('#start-list').textContent,/上海/);
  w.chooseAddress('start',1);
  assert.equal(start.value,'上海');
 }finally{h.close()}
});

test('address merge shows blocked pairs and keeps selections when confirmation is cancelled',async()=>{
 const h=await page('/addresses'),w=h.w,d=w.document;
 try{
  const requests=[];
  const pairs=[
   {source_id:1,target_id:2,source_name:'莆田',target_name:'莆田市',aliases:['莆田','旧站']},
   {source_id:3,target_id:4,source_name:'苏州',target_name:'苏州市',aliases:['苏州'],blocked:'详细地址不同'}
  ];
  w.service.request=async(path,options)=>{
   requests.push([path,options]);
   return {ok:true,json:async()=>path.endsWith('merge-preview')?{pairs}:path.endsWith('/merge')?{merged:1}:fixture()};
  };
  w.openAddressMerge();
  await new Promise(resolve=>setTimeout(resolve,0));
  const boxes=d.querySelectorAll('#addressMergeCandidates input');
  const save=d.querySelector('#save'),form=d.querySelector('#form');
  assert.equal(save.disabled,true);
  assert.equal(boxes[1].disabled,true);
  const all=d.querySelector('#addressMergeSelectAll');
  const count=d.querySelector('#addressMergeCount');
  assert.match(count.textContent,/发现 2 组重复项 · 已选 0 组 · 1 组不可合并/);
  all.click();
  assert.equal(boxes[0].checked,true);
  assert.equal(boxes[1].checked,false);
  assert.match(count.textContent,/已选 1 组/);
  all.click();
  assert.equal(boxes[0].checked,false);
  assert.equal(save.disabled,true);
  all.click();
  w.confirmDialog=async()=>false;
  await form.onsubmit({preventDefault(){}});
  assert.equal(boxes[0].checked,true);
  assert.equal(requests.length,1);
  w.confirmDialog=async()=>true;
  await form.onsubmit({preventDefault(){}});
  assert.deepEqual(JSON.parse(requests[1][1].body),{pairs:[{source_id:1,target_id:2}]});
  assert.equal(d.querySelector('#modal').open,false);
 }finally{h.close()}
});

test('custom address links filter both route ends and preserve the route on return',async()=>{
 const h=await page('/addresses',{admin:false}),w=h.w,d=w.document;
 try{
  const state=fixture(),entry=state.entries[0];
  state.addresses[0].aliases=['申城'];
  state.entries=[
   {...entry,id:1,start_address_id:1,start_address:'旧名称',end_address_id:2},
   {...entry,id:2,start_address_id:2,end_address_id:1},
   {...entry,id:3,start_address_id:1,end_address_id:1},
   {...entry,id:4,start_address_id:null,start_address:'申城',end_address_id:2,date:'2026-10-26'},
   {...entry,id:5,start_address_id:2,start_address:'上海',end_address_id:2}
  ];
  w.service.request=async()=>({ok:true,json:async()=>state});
  await w.load();
  const hash=d.querySelector('#customAddressRows a[href="#/entries?address=1"]').hash;
  w.navigateWorkspace(hash);
  assert.match(d.querySelector('#ledgerAddressFilter').textContent,/起点或终点：上海/);
  assert.match(d.querySelector('#subtotal').textContent,/4 笔/);
  d.querySelector('#start').value='2026-10-26';
  w.renderVehicleEntries();
  assert.match(d.querySelector('#subtotal').textContent,/1 笔/);
  await w.exportVehicleRows();
  assert.deepEqual([...h.calls.at(-1).args.ids],[4]);
  w.navigateWorkspace('#/cars/1');
  assert.equal(d.querySelector('.vehicle-breadcrumb a').hash,hash);
  w.navigateWorkspace(hash);
  assert.match(d.querySelector('#subtotal').textContent,/1 笔/);
  d.querySelector('#ledgerAddressFilter button').click();
  assert.equal(w.location.hash,'#/entries');
  assert.equal(d.querySelector('#ledgerAddressFilter'),null);
  assert.equal(d.querySelector('#start').value,'2026-10-26');
  w.navigateWorkspace('#/entries?address=999');
  assert.match(d.querySelector('#ledgerAddressFilter').textContent,/不存在或已停用/);
  assert.match(d.querySelector('#subtotal').textContent,/0 笔/);
  w.clearFilters();
  assert.match(d.querySelector('#subtotal').textContent,/5 笔/);
 }finally{h.close()}
});

test('vehicle color applies to both ledger layouts and stays left of selection',async()=>{
 const h=await page('/cars'),w=h.w,d=w.document;
 try{
  const state=fixture();
  state.cars[0].color='purple';
  state.entries=state.entries.slice(0,2);
  w.service.request=async()=>({ok:true,json:async()=>state});
  await w.load();
  w.carForm(1);
  assert.equal(d.querySelector('[name=color]:checked').value,'purple');
  await w.requestClose();
  w.carForm();
  assert.equal(d.querySelector('[name=color]:checked').value,'');
  await w.requestClose();
  w.navigateWorkspace('#/entries');
  assert.equal(d.querySelector('#start').value,'');
  assert.equal(d.querySelector('#end').value,'');
  d.querySelector('#start').value='2026-11-01';
  d.querySelector('#end').value='2026-10-31';
  w.renderVehicleEntries();
  w.navigateWorkspace('#/cars');
  assert.equal(d.querySelector('#start').value,'2026-11-01');
  assert.equal(d.querySelector('#end').value,'2026-10-31');
  assert.match(d.querySelector('#vehicleOverviewSubtotal').textContent,/开始日期不能晚于结束日期/);
  d.querySelector('#end').value='2026-11-30';
  w.render();
  w.navigateWorkspace('#/entries');
  assert.equal(d.querySelector('#start').value,'2026-11-01');
  assert.equal(d.querySelector('#end').value,'2026-11-30');
  assert.match(d.querySelector('#stats').textContent,/期间收入/);
  w.clearFilters();
  w.navigateWorkspace('#/cars');
  assert.equal(d.querySelector('#start').value,'');
  assert.equal(d.querySelector('#end').value,'');
  w.navigateWorkspace('#/entries');
  const markers=()=>[...d.querySelectorAll('#vehicleEntries .vehicle-row-marker')];
  assert.equal(markers().length,2);
  assert.ok(markers().every(marker=>marker.dataset.color==='purple'&&marker.title==='备注'));
  d.querySelector('#ledgerBatchToggle').click();
  assert.ok(markers().every(marker=>marker.parentElement.matches('td.ledger-select')&&marker===marker.parentElement.firstChild));
  w.navigateWorkspace('#/cars/1');
  assert.equal(d.querySelector('.vehicle-profile .vehicle-row-marker').dataset.color,'purple');
  assert.equal(markers().length,2);
  state.cars[0].note='';
  await w.load();
  assert.ok(markers().every(marker=>!marker.hasAttribute('title')));
  state.cars[0].color='';
  await w.load();
  assert.equal(markers().length,0);
 }finally{h.close()}
});
test('category name headers sort each list independently and preserve filtered rows', async () => {
 const h = await page('/categories', {admin:false});
 try {
  const {w} = h, state = fixture();
  state.categories.push(
   {id:3, kind:'支出', name:'保险费', active:1},
   {id:4, kind:'支出', name:'材料费', active:1},
   {id:5, kind:'收入', name:'补贴', active:1}
  );
  w.service.request = async () => ({ok:true, json:async () => state});
  await w.load();
  const group = i => w.document.querySelector('#category-group-' + i);
  const names = i => [...group(i).querySelectorAll('tbody tr:not([hidden])')].map(row => row.cells[0].textContent);
  const sort = i => group(i).querySelector('th button').click();
  assert.deepEqual(names(1), ['油费','保险费','材料费']);
  w.filterCategories('baoxian', 1);
  sort(1);
  assert.deepEqual(names(1), ['保险费']);
  w.filterCategories('', 1);
  assert.deepEqual(names(1), ['保险费','材料费','油费']);
  assert.deepEqual(names(0), ['运费','补贴']);
  sort(0);
  sort(1);
  assert.deepEqual(names(1), ['油费','材料费','保险费']);
  assert.deepEqual(names(0), ['补贴','运费']);
  await w.load();
  assert.equal(group(1).querySelector('th').getAttribute('aria-sort'), 'descending');
  assert.deepEqual(names(1), ['油费','材料费','保险费']);
  assert.equal(group(0).querySelector('th').getAttribute('aria-sort'), 'ascending');
 } finally { h.close(); }
});

test('restore confirmation uses the page dialog and skips the backup picker when cancelled',async()=>{
 const h=await page('/cars');
 try{
  const {w}=h;
  let message='';
  w.confirmDialog=async text=>{message=text;return false};
  await w.restoreLedgerBackup();
  assert.match(message,/还原将替换当前车辆、账目、类型和常用地区/);
  assert.equal(h.calls.some(call=>call.cmd==='restore_ledger'),false);
  const alerts=[];
  w.alertDialog=async text=>{alerts.push(text)};
  w.confirmDialog=async()=>true;
  w.service.call=async cmd=>{h.calls.push({cmd});return {cancelled:true}};
  await w.restoreLedgerBackup();
  assert.equal(h.calls.filter(call=>call.cmd==='restore_ledger').length,1);
  assert.deepEqual(alerts,[]);
  w.service.call=async cmd=>{h.calls.push({cmd});return {cancelled:false,path:'D:\\backup.db',safety_backup:'D:\\safety.db'}};
  await w.restoreLedgerBackup();
  assert.match(alerts.at(-1),/还原成功：D:\\backup\.db · 原账本备份：D:\\safety\.db/);
  w.service.call=async cmd=>{h.calls.push({cmd});throw Error('备份文件无法读取')};
  await w.restoreLedgerBackup();
  assert.match(alerts.at(-1),/还原失败：Error: 备份文件无法读取/);
 }finally{h.close()}
});
