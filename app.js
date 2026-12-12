import { sortFilterOptions, compareFilterLabels } from './filter-option-sort.js';
import { openExcelImport } from './excel-import.js';
import { installLedgerColumnSettings, ledgerHeaders } from './ledger-columns.js';
import { createTextMatcher } from './text-search.js';
import { service, confirmDialog, alertDialog, refreshAccount, onAccountChange, isDesktop } from './desktop.js';
import { createLanSettings } from './lan-settings.js';

let data={cars:[],entries:[],categories:[],addresses:[],drivers:[]};const $=id=>document.getElementById(id),esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),money=n=>(n/100).toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2}),sum=(rows,k)=>rows.filter(e=>e.kind===k).reduce((s,e)=>s+e.cents,0);
let isAdmin=false;
onAccountChange((value,{expired}={})=>{
 isAdmin=value;
 if(!value)$('addressDeleteDialog')?.close();
 if(expired){
  renderLoadedRoute();
  openAccount('登录已失效，请重新登录后再试。');
 }
});
function routeShort(value){return String(value||'').split('/').map(s=>s.trim()).filter(Boolean).at(-1)||'无'}
function openAccount(notice=''){
 const modal=$('accountModal'),form=$('accountForm'),message=$('accountMessage');
 message.textContent=notice;
 if(modal.open)return;
 if(isAdmin&&isDesktop){
  form.innerHTML='<p>当前以管理员身份登录。</p><form id="passwordForm"><label>当前密码<input name="current" type="password" required autocomplete="current-password"></label><label>新密码（至少 6 位）<input name="next" type="password" minlength="6" required autocomplete="new-password"></label><label>确认新密码<input name="confirm" type="password" minlength="6" required autocomplete="new-password"></label><div class="row"><button type="submit">修改密码</button><button type="button" class="secondary" onclick="accountLogout()">退出登录</button></div></form>';
  form.querySelector('form').onsubmit=async e=>{
   e.preventDefault();const f=e.currentTarget;
   if(f.elements.next.value!==f.elements.confirm.value){message.textContent='两次输入的新密码不一致';return}
   try{await service.call('change_password',{currentPassword:f.elements.current.value,newPassword:f.elements.next.value});message.textContent='密码已修改'}catch(err){message.textContent=String(err)}
  };
 }else if(isAdmin){
  form.innerHTML='<p>当前以管理员身份登录。</p><button type="button" class="secondary" onclick="accountLogout()">退出登录</button>';
 }else if(!isDesktop&&location.protocol!=='https:'){
  form.textContent='游客可以查看和筛选账本。请打开侧栏的 HTTPS 管理员入口登录。';
 }else{
  const hint=isDesktop?'游客模式下只能查看、筛选、导出和下载备份。':'请使用运管家桌面端的管理员账号登录。';
  form.innerHTML=`<p>${hint}</p><form id="loginForm"><label>账号<input name="username" value="root" required autocomplete="username"></label><label>密码<input name="password" type="password" required autocomplete="current-password"></label><button type="submit">登录管理员</button></form>`;
  form.querySelector('form').onsubmit=async e=>{
   e.preventDefault();
   const f=e.currentTarget,submit=f.querySelector('button');
   if(submit.disabled)return;
   submit.disabled=true;
   try{
    await service.call('login',{username:f.elements.username.value,password:f.elements.password.value});
    await refreshAccount();
    if($('modal').open)clearErrors();
    closeAccount();
    await load();
   }catch(err){message.textContent=String(err)}
   finally{submit.disabled=false}
  };
 }
 modal.showModal();
}
async function accountLogout(){
 try{await service.call('logout');await refreshAccount();closeAccount();await load()}
 catch(error){$('accountMessage').textContent=String(error)}
}
function routeDisplay(value,detail){return `<span title="${esc([value,detail].filter(Boolean).join(' / ')||'无')}">${esc(routeShort(value))}</span>`}
function vehicleLabel(c){return c?.plate||c?.name||'未填写车牌'}
let vehicleDriverSelection=null;
function carDrivers(car){return (data.drivers||[]).filter(driver=>(driver.car_ids||[]).includes(car.id))}
function carMatches(car,matchText){const drivers=carDrivers(car);const matchesDriver=vehicleDriverSelection===null||(drivers.length?drivers.some(driver=>vehicleDriverSelection.has(String(driver.id))):vehicleDriverSelection.has('unassigned'));const names=drivers.map(driver=>driver.name);return matchesDriver&&matchText([car.plate,car.note,...names].join(' '),names)}
function options(){return data.cars.map(c=>`<option value="${c.id}">${esc(vehicleLabel(c))}</option>`).join('')}
function render(){const overviewEntries=vehicleOverviewEntries();let income=sum(overviewEntries,'收入'),expense=sum(overviewEntries,'支出');$('stats').innerHTML=[['车辆总数',data.cars.length+' 台'],['累计收入','¥ '+money(income)],['累计支出','¥ '+money(expense)],['收支差额','¥ '+money(income-expense)]].map(([k,v])=>`<div class="stat"><span class="muted">${k}</span><strong>${v}</strong></div>`).join('');const matchText=createTextMatcher($('search').value);$('cars').innerHTML=data.cars.filter(c=>(ledgerVehicleSelection===null||ledgerVehicleSelection.has(String(c.id)))&&carMatches(c,matchText)).map(c=>{const rows=overviewEntries.filter(e=>e.car_id===c.id);const incomeRows=rows.filter(e=>e.kind==='收入'),expenseRows=rows.filter(e=>e.kind==='支出');const i=sum(incomeRows,'收入'),o=sum(expenseRows,'支出');return `<tr class="${hasVehicleColor(c)?'has-vehicle-marker':''}"><td>${vehicleColorMarker(c)}<a class="vehicle-link" href="#/cars/${c.id}"><b>${esc(vehicleLabel(c))}</b></a></td><td>${esc(carDrivers(c).map(driver=>driver.name).join('、'))}</td><td class="vehicle-entry-count">${incomeRows.length}/${expenseRows.length}</td><td>+${money(i)}</td><td>−${money(o)}</td><td>${money(i-o)}</td><td>${isAdmin?`<button onclick="carForm(${c.id})">编辑</button> <button onclick="entryForm(${c.id})">记账</button>`:'只读'}</td></tr>`}).join('')||'<tr><td colspan="7" class="muted">还没有车辆，点击「新增车辆」开始。</td></tr>';let rows=data.entries.filter(e=>(!$('filter').value||e.car_id==$('filter').value)&&(!$('start').value||e.date>=$('start').value)&&(!$('end').value||e.date<=$('end').value)).sort((a,b)=>b.date.localeCompare(a.date)||b.id-a.id);$('subtotal').textContent=`当前筛选 ${rows.length} 笔 · 收入 ¥${money(sum(rows,'收入'))} · 支出 ¥${money(sum(rows,'支出'))}`;$('entries').innerHTML=rows.map(e=>`<tr><td>${esc(e.date)}</td><td>${esc(vehicleLabel(data.cars.find(c=>c.id===e.car_id)))}</td><td>${esc(e.kind)}</td><td>${esc(e.category)}</td><td>${money(e.cents)}</td><td>${routeDisplay(e.start_address,e.start_address_detail)} → ${routeDisplay(e.end_address,e.end_address_detail)}</td><td>${esc(e.party)}<br><small>${esc(e.note)}</small></td></tr>`).join('')||'<tr><td colspan="7" class="muted">暂无账目。</td></tr>'}
function field(label,name,value='',required=false,type='text'){return `<label>${label}<input name="${name}" type="${type}" value="${esc(value)}" ${required?'required':''} ${type==='number'?'min="0.01" step="0.01" max="999999999"':''}></label>`}
const vehicleColors={red:'红',orange:'橙',yellow:'黄',green:'绿',blue:'蓝',purple:'紫'};
function vehicleColorField(color){
 const options=[['','无'],...Object.entries(vehicleColors)];
 return `<fieldset class="vehicle-color-picker"><legend>颜色</legend><div class="vehicle-color-options">${options.map(([value,label])=>
  `<label title="${label}"><input type="radio" name="color" aria-label="${label}" value="${value}" ${value===(color||'')?'checked':''}><span class="vehicle-color-swatch" data-color="${value}" aria-hidden="true">${value?'':'无'}</span></label>`).join('')}</div></fieldset>`;
}
function carForm(id){
 const car=data.cars.find(car=>car.id===id)||{};
 const selected=new Set(carDrivers(car).map(driver=>driver.id));
 const drivers=(data.drivers||[]).map(driver=>`<label><input type="checkbox" name="driver_ids" value="${driver.id}" ${selected.has(driver.id)?'checked':''}><span>${esc(driver.name)}${driver.phone?' · '+esc(driver.phone):''}</span></label>`).join('')||'<p class="help">暂无司机，请先到司机管理新增。</p>';
 const search=(data.drivers||[]).length?'<input id="carDriverSearch" type="search" aria-label="搜索司机" placeholder="搜索姓名或手机号">':'';
 openForm(id?'编辑车辆':'录入汽车',field('车牌 *','plate',car.plate,true)+'<fieldset class="car-driver-picker" aria-labelledby="carDriverLabel"><div class="car-driver-heading"><span id="carDriverLabel">司机（可多选）</span>'+search+'</div><div class="driver-choices">'+drivers+'</div><p id="carDriverNoResults" class="help" role="status" hidden>没有匹配的司机</p></fieldset>'+'<div class="vehicle-note-color">'+field('备注','note',car.note)+vehicleColorField(car.color)+'</div>','/api/cars',id);
 $('carDriverSearch')?.addEventListener('input',event=>{
  const matchText=createTextMatcher(event.currentTarget.value);
  let hasMatch=false;
  for(const option of $('fields').querySelectorAll('.driver-choices label')){
   const matches=matchText(option.textContent,[option.textContent]);
   option.hidden=!matches;
   hasMatch||=matches;
  }
  $('carDriverNoResults').hidden=hasMatch;
 });
 if(id){deletionContext={resource:'cars',id:car.id,message:`确定删除车辆 ${vehicleLabel(car)}？\n确认后删除车辆资料及其司机关联。`};$('deleteRecord').hidden=false;}

}
function syncCategories(){let kind=$('form').elements.kind.value;$('form').elements.category.innerHTML=data.categories.filter(c=>c.active&&c.kind===kind).map(c=>`<option>${esc(c.name)}</option>`).join('')||'<option value="">请先到类型管理添加类型</option>';syncRoute()}
function renderCategories(){document.querySelector('main').innerHTML=`<section><div class="toolbar"><h2>收支类型管理</h2><button onclick="categoryForm()" ${isAdmin?"":"hidden"}>＋ 新增类型</button></div><p class="muted">修改和删除仅影响后续记账，历史账目保留原名称。新增同名类型可恢复使用。</p><table><thead><tr><th>收支</th><th>类型名称</th><th>路线要求</th><th>操作</th></tr></thead><tbody>`+data.categories.filter(c=>c.active).map(c=>`<tr><td>${esc(c.kind)}</td><td>${esc(c.name)}</td><td>${c.requires_route?'必填':'选填'}</td><td>${isAdmin?`<button onclick="categoryForm(${c.id})">修改</button> <button onclick="removeCategory(${c.id})">删除</button>`:"只读"}</td></tr>`).join('')+'</tbody></table></section>'}
function categoryForm(id,kind='支出'){let c=data.categories.find(c=>c.id===id)||{};kind=c.kind||kind;openForm((id?'修改':'新增')+kind+'类型',`<input type="hidden" name="kind" value="${kind}"><p class="help">所属方向：${kind}</p>`+field('类型名称 *','name',c.name,true)+`<label><input style="width:auto" type="checkbox" name="requires_route" ${c.requires_route?'checked':''}> 路线必填</label>`,'/api/categories',id)}
async function removeCategory(id){if(!await confirmDialog('删除此类型？历史账目会保留。'))return;try{let r=await service.request('/api/categories/delete',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id})});if(!r.ok)throw Error();await load()}catch{if(!$('accountModal').open)await alertDialog('删除失败，请重试')}}
function addressLabel(a){return a.name+(a.detail?' / '+a.detail:'')}
function renderAddresses(){document.querySelector('main').innerHTML=`<p id="message" role="status"></p><section><div class="toolbar"><h2>地址管理</h2><input id="addressSearch" placeholder="搜索名称或详细地址" oninput="renderAddressRows()"><button onclick="addressForm()" ${isAdmin?"":"hidden"}>＋ 新增地址</button></div><p class="muted">地址可用于起点和终点。修改或删除不影响历史账目。</p><table><thead><tr><th>名称</th><th>详细地址</th><th>操作</th></tr></thead><tbody id="addressRows"></tbody></table></section>`;renderAddressRows()}
function renderAddressRows(){const matchText=createTextMatcher($('addressSearch').value);$('addressRows').innerHTML=data.addresses.filter(a=>a.active&&matchesAddress(a,matchText)).map(a=>`<tr><td>${esc(a.name)}</td><td>${esc(a.detail)}</td><td>${isAdmin?`<button onclick="addressForm(${a.id})">修改</button> <button onclick="removeAddress(${a.id})">删除</button>`:'只读'}</td></tr>`).join('')||`<tr><td colspan="3">${isAdmin?'暂无地址，请新增地址。':'暂无地址'}</td></tr>`}
function matchesAddress(address,matchText){
 return matchText([addressLabel(address),...(address.aliases||[])].join(' '));
}
function addressAliasRow(alias=''){
 return `<div class="address-alias-row"><input name="aliases" aria-label="地址别名" value="${esc(alias)}"><button type="button" class="secondary" data-remove-alias>移除</button></div>`;
}
function addressFields(address={}){
 return field('地址名称 *','name',address.name,true)
  +`<fieldset class="address-aliases"><legend>别名</legend><div data-alias-rows>${(address.aliases||[]).map(addressAliasRow).join('')}</div><button type="button" class="secondary" data-add-alias>＋ 添加别名</button></fieldset>`
  +field('详细地址','detail',address.detail);
}
function bindAddressAliases(){
 const panel=$('fields').querySelector('.address-aliases');
 if(!panel)return;
 panel.addEventListener('click',event=>{
  if(event.target.matches('[data-add-alias]')){
   const rows=panel.querySelector('[data-alias-rows]');
   rows.insertAdjacentHTML('beforeend',addressAliasRow());
   rows.lastElementChild.querySelector('input').focus();
  }else if(event.target.matches('[data-remove-alias]')){
   event.target.closest('.address-alias-row').remove();
   panel.querySelector('[data-add-alias]').focus();
  }
 });
}
function markAddressAliasConflict(message){
 const match=/^别名「(.*?)」与地址/u.exec(message);
 if(!match)return false;
 const input=[...$('fields').querySelectorAll('[name="aliases"]')]
  .find(field=>field.value.trim()===match[1]);
 if(!input)return false;
 input.setAttribute('aria-invalid','true');
 input.setAttribute('aria-describedby','error');
 input.focus();
 return true;
}
function addressForm(id){let a=data.addresses.find(a=>a.id===id)||{};openForm(id?'修改地址':'新增地址',addressFields(a),'/api/addresses',id)}
async function removeAddress(id){
 const address=data.addresses.find(row=>row.id===id&&row.active);
 if(!isAdmin||!address)return;
 if(!address.region_code)return openCustomAddressDelete(address);
 if(!await confirmDialog('移除此常用地区？历史账目保留原地址。'))return;
 try{
  await requestAddressAction('delete',{id});
  await load();
 }catch(error){$('message').textContent=error.message||String(error)}
}

function renderDrivers(){
 document.querySelector('header small')?.remove();
 document.querySelector('main').innerHTML=`<p id="message" role="status"></p><section><div class="toolbar"><h2>司机管理</h2><input id="driverSearch" aria-label="搜索司机" placeholder="搜索司机、手机、车牌或备注" oninput="renderDriverRows()">${isAdmin?`<button onclick="driverForm()">＋ 新增司机</button>`:""}</div><div class="scroll"><table class="drivers-table"><thead><tr><th>司机姓名</th><th>手机</th><th>车辆</th><th>备注</th><th>操作</th></tr></thead><tbody id="driverRows"></tbody></table></div></section>`;
 renderDriverRows();
}
function renderDriverRows(){
 const q=$('driverSearch').value.trim(),matchText=createTextMatcher(q);
 const drivers=(data.drivers||[]).map(driver=>({driver,cars:data.cars.filter(car=>(driver.car_ids||[]).includes(car.id))}));
 const rows=drivers.filter(({driver,cars})=>matchText([driver.name,driver.phone,driver.note,...cars.map(vehicleLabel)].join(' '),[driver.name])).map(({driver,cars})=>`<tr><td>${esc(driver.name)}</td><td>${esc(driver.phone)||'—'}</td><td>${cars.map(car=>`<a class="vehicle-link" href="#/cars/${car.id}">${esc(vehicleLabel(car))}</a>`).join('、')||'—'}</td><td>${esc(driver.note)}</td><td>${isAdmin?`<button onclick="driverForm(${driver.id})">编辑</button><button class="danger" onclick="removeDriver(${driver.id})">删除</button>`:'只读'}</td></tr>`).join('');
 $('driverRows').innerHTML=rows||(q?'<tr><td colspan="5" class="empty">没有匹配的司机</td></tr>':'');
 refreshTables();
}
function driverForm(id){
 const driver=(data.drivers||[]).find(driver=>driver.id===id)||{};
 openForm(id?'编辑司机':'新增司机',sectionFields('司机信息',field('司机姓名 *','name',driver.name,true)+field('手机','phone',driver.phone,false,'tel')+'<label class="span-all">备注<textarea name="note" rows="3">'+esc(driver.note)+'</textarea></label>'),'/api/drivers',id);
}
async function removeDriver(id){
 if(!await confirmDialog('删除此司机及其车辆关联？'))return;
 try{
  const response=await service.request('/api/drivers/delete',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id})});
  const result=await response.json();if(!response.ok)throw Error(result.error||'删除失败');await load();notify('司机已删除');
 }catch(error){$('message').textContent=error.message||'删除失败，请重试';}
}

// Shared page state and accessible feedback.
let deletionContext=null;
let initialForm='',subview=null,toastTimer,returnFocus=null;
const workspaceTemplate=document.querySelector('.workspace').innerHTML;
let page,detailId,vehicleReturn;
let workspaceHash,routeAddressId=null;
const workspacePage=hash=>hash.slice(1).split("?")[0]||"/cars";
const vehicleSources={'/':'车辆管理','/cars':'车辆管理','/entries':'收支账目','/drivers':'司机管理'};
function captureVehicleSource(){
 const inputs=['search','start','end','filter','driverSearch','ledgerSearch'].map(id=>[id,$(id)?.value]);
 const scrollTop=document.scrollingElement?.scrollTop??0;
 const filters=[vehicleProjectSelection,vehicleKindSelection,ledgerVehicleSelection,vehicleDriverSelection];
 const routes={...vehicleRouteSelection};
 const sort=[vehicleDateAscending,vehicleSortColumn,vehicleAmountAscending,overviewAmountSort,overviewAmountAscending,filterTableSort];
 const pagination=[vehiclePage,vehiclePageSize];
 return {page,hash:workspaceHash,restore(){
  [vehicleProjectSelection,vehicleKindSelection,ledgerVehicleSelection,vehicleDriverSelection]=filters;
  Object.assign(vehicleRouteSelection,routes);
  [vehicleDateAscending,vehicleSortColumn,vehicleAmountAscending,overviewAmountSort,overviewAmountAscending,filterTableSort]=sort;
  for(const [id,value] of inputs)if(value!==undefined&&$(id))$(id).value=value;
  if(page==='/entries'){
   [vehiclePage,vehiclePageSize]=pagination;
   renderLedgerVehicleFilter();
   renderKindFilters();
   renderProjectFilters();
   for(const side of allLedgerFilterKeys)renderRouteFilters(side);
   renderVehicleEntries(true);
  }else if(page==='/drivers')renderDriverRows();
  else{renderLedgerVehicleFilter();render()}
  if(document.scrollingElement)document.scrollingElement.scrollTop=scrollTop;
 }};
}
function mountRoute(hash){
 workspaceHash=hash||'#/cars';
 page=workspacePage(workspaceHash);
 const id=new URLSearchParams(workspaceHash.split('?')[1]).get('address');
 routeAddressId=page==='/entries'&&id!==null?id:null;
 const detailMatch=page.match(/^\/cars\/(\d+)$/);
 detailId=detailMatch?Number(detailMatch[1]):null;
 document.querySelectorAll('aside nav a').forEach(link=>{
  const active=link.hash==='#'+page||((detailId!==null||page==='/')&&link.hash==='#/cars');
  link.classList.toggle('active',active);
  if(active)link.setAttribute('aria-current','page');
  else link.removeAttribute('aria-current');
 });
 $('pageTitle').textContent=page==='/drivers'?'司机管理':page==='/addresses'?'地址管理':page==='/categories'?'收支类型':page==='/entries'?'收支账目':'车辆管理';
 $('cars').closest('section').id='vehicle-list';
 arrangeWorkspace();
 installVehicleOverviewDates();
 if(page==='/'||page==='/cars'){installLedgerVehicleFilter();installVehicleDriverFilter()}
}
let ledgerDateStart='',ledgerDateEnd='';
function navigateWorkspace(hash){
 if($('start'))ledgerDateStart=$('start').value;
 if($('end'))ledgerDateEnd=$('end').value;
 applyLedgerColumnLayout=null;
 filterTableSort=null;
 ledgerBatchMode=false;
 const next=workspacePage(hash);
 const enteringDetail=/^\/cars\/\d+$/.test(next);
 const source=!enteringDetail&&vehicleReturn?.hash===(hash||'#/cars')?vehicleReturn:null;
 if(enteringDetail&&detailId===null)vehicleReturn=Object.hasOwn(vehicleSources,page)?captureVehicleSource():null;
 else if(!enteringDetail)vehicleReturn=null;
 if($('modal').open)$('modal').close();
 subview=null;
 deletionContext=null;
 returnFocus=null;
 $('ledgerCalendar')?.remove();
 calendarTarget=null;
 vehicleProjectSelection=vehicleKindSelection=ledgerVehicleSelection=vehicleDriverSelection=null;
 for(const side of allLedgerFilterKeys)vehicleRouteSelection[side]=null;
 vehicleDateAscending=false;
 vehicleSortColumn='date';
 vehicleAmountAscending=false;
 vehiclePage=1;
 vehiclePageSize=20;
 overviewAmountSort=null;
 overviewAmountAscending=false;
 document.querySelector('.workspace').innerHTML=workspaceTemplate;
 mountRoute(hash);
 renderLoadedRoute();
 if($('start')&&$('end')&&($('start').value!==ledgerDateStart||$('end').value!==ledgerDateEnd)){
  $('start').value=ledgerDateStart;
  $('end').value=ledgerDateEnd;
  if(detailId===null&&page!=='/entries')render();
  else renderVehicleEntries();
 }
 if(source)source.restore();
 else if(document.scrollingElement)document.scrollingElement.scrollTop=0;
}
function notify(message){const toast=$('toast');clearTimeout(toastTimer);toast.textContent=message;if(toast.matches(':popover-open'))toast.hidePopover();toast.showPopover();toastTimer=setTimeout(()=>{toast.hidePopover();toast.textContent=''},3500)}
function formState(){return JSON.stringify([...new FormData($('form')).entries()])}
async function requestClose(){if($('save').disabled){const refresh=$('refreshAddressMerge');if(!refresh||refresh.disabled)return;}if(formState()!==initialForm&&!await confirmDialog('还有未保存的内容，确定放弃修改？'))return;if(subview){restoreEntry();return}$('modal').close();returnFocus?.focus()}
$('modal').addEventListener('cancel',e=>{e.preventDefault();requestClose()});
$('modal').addEventListener('close',()=>{if($('refreshAddressMerge'))$('save').disabled=false;if($('ledgerCalendar')?.closest('dialog')===$('modal'))$('ledgerCalendar').hidePopover()});
function refreshTables(){document.querySelectorAll('table').forEach(t=>{let headers=[...t.querySelectorAll('th')].map(x=>x.dataset.label||x.textContent);t.querySelectorAll('tbody tr').forEach(row=>[...row.cells].forEach((cell,i)=>{if(!cell.hasAttribute('colspan'))cell.dataset.label=headers[i]||''}));});document.querySelectorAll('td button').forEach(b=>{if(['编辑','记账','修改'].includes(b.textContent.trim()))b.classList.add('row-action');if(['删除','移除常用'].includes(b.textContent.trim()))b.classList.add('danger')});document.querySelectorAll('#entries tr').forEach(tr=>{let cells=tr.cells;if(cells.length<5)return;let income=cells[2].textContent==='收入';cells[2].innerHTML=`<span class="badge ${income?'income':'expense'}">${income?'收入':'支出'}</span>`;cells[4].classList.add('amount',income?'income':'expense');cells[4].textContent=(income?'+':'−')+cells[4].textContent});document.querySelectorAll('#cars tr').forEach(tr=>{if(tr.cells.length<7)return;[3,4,5].forEach(i=>tr.cells[i].classList.add('amount'));tr.cells[3].classList.add('income');tr.cells[4].classList.add('expense')})}
const originalRender=render;render=function(){originalRender();if(!$('cars').querySelector('.vehicle-link')&&$('search').value)$('cars').innerHTML='<tr><td colspan="7" class="empty">没有匹配的车辆，请调整搜索关键词。</td></tr>';if(!data.entries.length)$('entries').innerHTML='<tr><td colspan="7" class="empty">暂无账目，点击「记一笔账」开始记录。</td></tr>';else if(!$('entries').querySelector('td:nth-child(2)'))$('entries').innerHTML='<tr><td colspan="7" class="empty">没有符合筛选条件的账目，请调整条件或清空筛选。</td></tr>';refreshTables()};
const categorySortDirections = new Map();
const categoryNameOrder = new Intl.Collator('zh-CN', {numeric:true});
function bindCategoryNameSort(button) {
  const header = button.closest('th');
  const body = header.closest('table').tBodies[0];
  const group = button.closest('section').id;
  function applySort(direction) {
    header.setAttribute('aria-sort', direction);
    const sign = direction === 'ascending' ? 1 : -1;
    const rows = [...body.rows].sort((a, b) =>
      sign * categoryNameOrder.compare(a.cells[0].textContent, b.cells[0].textContent)
    );
    body.append(...rows);
  }
  if (categorySortDirections.has(group)) applySort(categorySortDirections.get(group));
  button.onclick = () => {
    const direction = categorySortDirections.get(group) === 'ascending' ? 'descending' : 'ascending';
    categorySortDirections.set(group, direction);
    applySort(direction);
  };
}
renderCategories=function(){document.querySelector('main').innerHTML='<p id="message" role="status"></p><p class="help">收入与支出类型分别维护。修改或删除不影响历史账目。</p><div class="category-lists">'+['收入','支出'].map((kind,i)=>`<section id="category-group-${i}"><div class="toolbar"><h2 class="${i?'expense':'income'}">${kind}类型</h2>${isAdmin?`<button onclick="categoryForm(null,'${kind}')">＋ 新增${kind}类型</button>`:''}<input aria-label="搜索${kind}类型" placeholder="搜索${kind}类型" oninput="filterCategories(this.value,${i})"></div><table><thead><tr><th scope="col" aria-sort="none"><button type="button" class="project-header-button category-name-sort" aria-label="按类型名称排序">类型名称</button></th><th>路线要求</th><th>操作</th></tr></thead><tbody>${data.categories.filter(c=>c.active&&c.kind===kind).map(c=>`<tr><td>${esc(c.name)}</td><td>${c.requires_route?'必填':'选填'}</td><td>${isAdmin?`<button onclick="categoryForm(${c.id})">修改</button> <button onclick="removeCategory(${c.id})">删除</button>`:'只读'}</td></tr>`).join('')}</tbody></table><p class="category-empty help" ${data.categories.some(c=>c.active&&c.kind===kind)?'hidden':''}>暂无${kind}类型，可点击上方新增。</p></section>`).join('')+'</div>';refreshTables();
  document.querySelectorAll('.category-name-sort').forEach(bindCategoryNameSort);
};
function filterCategories(q,group){const section=$('category-group-'+group),matchText=createTextMatcher(q);let shown=0;section.querySelectorAll('tbody tr').forEach(r=>{r.hidden=!matchText(r.cells[0].textContent);if(!r.hidden)shown++});const empty=section.querySelector('.category-empty');empty.hidden=shown>0;empty.textContent=q?'没有匹配的类型，请调整搜索关键词。':'暂无类型，可点击上方新增。'}

const originalAddresses=renderAddresses;renderAddresses=function(){originalAddresses();refreshTables()};
const originalAddressRows=renderAddressRows;renderAddressRows=function(){originalAddressRows();refreshTables()};
let vehicleProjectSelection=null;
let vehicleKindSelection=null;
const ledgerFilterTitles={start:'起点',end:'终点',party:'往来方',invoiced:'已开票',note:'备注'};
const allLedgerFilterKeys=Object.keys(ledgerFilterTitles);
const singleVehicleFilterKeys=['start','end','party'];
const vehicleRouteSelection=Object.fromEntries(allLedgerFilterKeys.map(key=>[key,null]));
let ledgerVehicleSelection=null;
const projectKey=e=>JSON.stringify([e.kind,e.category]);
function clearLedgerAddressFilter(){
 if(routeAddressId===null)return;
 routeAddressId=null;
 $('ledgerAddressFilter')?.remove();
 workspaceHash='#/entries';
 if(window.replaceWorkspaceHash)window.replaceWorkspaceHash(workspaceHash);
 else history.replaceState(null,'',workspaceHash);
}
function ledgerAddressMatcher(){
 if(page!=='/entries'||routeAddressId===null)return ()=>true;
 const address=data.addresses.find(row=>String(row.id)===routeAddressId&&row.active&&!row.region_code);
 let banner=$('ledgerAddressFilter');
 if(!banner){
  $('subtotal').insertAdjacentHTML('beforebegin','<div id="ledgerAddressFilter" class="ledger-address-filter"><span role="status"></span><button type="button" class="text-button">移除地址筛选</button></div>');
  banner=$('ledgerAddressFilter');
  banner.querySelector('button').onclick=()=>{
   clearLedgerAddressFilter();
   renderVehicleEntries();
   $('ledgerSearch').focus();
  };
 }
 banner.querySelector('span').textContent=address?'起点或终点：'+address.name:'该自定义地址不存在或已停用';
 if(!address)return ()=>false;
 const normalize=value=>String(value??'').trim().replace(/[A-Z]/g,letter=>letter.toLowerCase());
 const names=new Set([address.name,addressLabel(address),...(address.aliases||[])].map(normalize));
 return entry=>['start','end'].some(side=>{
  const id=entry[side+'_address_id'];
  return id==null?names.has(normalize(entry[side+'_address'])):String(id)===routeAddressId;
 });
}
function clearLedgerColumnFilters(){
 for(const side of allLedgerFilterKeys){
  vehicleRouteSelection[side]=null;
  const search=$(side+'RouteSearch');
  if(search)search.value='';
  renderRouteFilters(side);
 }
}
function clearFilters(){
 ledgerVehicleSelection=null;
 renderLedgerVehicleFilter();
 if($('filter'))$('filter').value='';
 $('start').value='';
 $('end').value='';
 if(detailId===null&&page!=='/entries'){
  vehicleDriverSelection=null;
  render();
  return;
 }
 clearLedgerAddressFilter();
 if($('ledgerSearch'))$('ledgerSearch').value='';
 vehicleProjectSelection=null;
 vehicleKindSelection=null;
 clearLedgerColumnFilters();
 renderKindFilters();
 renderProjectFilters();
 renderVehicleEntries();
}
function renderLoadedRoute(){arrangeWorkspace();if(page==='/drivers'){renderDrivers();return}if(page==='/entries'){renderAllLedger();return}if(detailId!==null){renderVehicleDetail();return}if(page==='/addresses'){renderAddresses();return}if(page==='/categories'){renderCategories();return}let prev=$('filter').value;$('filter').innerHTML='<option value="">全部车辆</option>'+options();$('filter').value=prev;render()}
async function load(){try{let r=await service.request('/api/data');if(!r.ok)throw Error('读取失败');data=await r.json();renderLoadedRoute()}catch{let m=$('message');if(!m){document.querySelector('main').insertAdjacentHTML('afterbegin','<p id="message" role="alert"></p>');m=$('message')}m.innerHTML='读取失败，请检查服务。 <button class="secondary" onclick="load()">重试</button>'}}
function showFieldError(name,message){let input=$('form').elements[name];if(!input)return false;input.setAttribute('aria-invalid','true');let label=input.closest('label')||input.parentElement;let error=document.createElement('p');error.className='field-error';error.id='error-'+name;error.textContent=message;label.append(error);input.setAttribute('aria-describedby',error.id);return true}
function clearErrors(){$('form').querySelectorAll('.field-error').forEach(e=>e.remove());$('form').querySelectorAll('[aria-invalid]').forEach(e=>{e.removeAttribute('aria-invalid');e.removeAttribute('aria-describedby')});$('error').textContent=''}
function openForm(title,html,path,id){$('ledgerCalendar')?.hidePopover();deletionContext=null;$('deleteRecord').hidden=true;returnFocus=document.activeElement;$('title').textContent=title;$('fields').innerHTML=html;bindEntryCalendar();bindAddressAliases();clearErrors();if(!$('modal').open)$('modal').showModal();initialForm=formState();$('fields').querySelector('input:not([type=hidden]),select,textarea')?.focus();$('save').textContent='保存';$('form').onsubmit=async e=>{e.preventDefault();if($('save').disabled)return;clearErrors();let f=$('form');let invalid=[...f.elements].find(x=>(x.name==='date'&&x.required&&!x.value)||(x.willValidate&&!x.checkValidity()));if(invalid){showFieldError(invalid.name,!invalid.value?'请填写此项':invalid.validationMessage);invalid.focus();return}let d=Object.fromEntries(new FormData(f));if(id)d.id=id;if(path==='/api/addresses'&&f.querySelector('.address-aliases'))d.aliases=new FormData(f).getAll('aliases');if(path==='/api/cars')d.driver_ids=new FormData(f).getAll('driver_ids').map(Number);if(path==='/api/categories')d.requires_route=f.elements.requires_route.checked;
if(path==='/api/entries'){
 d.invoiced=d.invoiced==='1';
 const edit=f.elements.id?data.entries.find(e=>e.id===Number(f.elements.id.value)):null;
 if(f.elements.party.disabled) d.party=edit?.kind===d.kind&&edit.category===d.category?edit.party||'':'';
 for(let side of ['start','end']){let input=f.elements[side+'_address'];let a=data.addresses.find(a=>(a.active||(edit&&edit[side+'_address_id']===a.id))&&addressLabel(a)===input.value);if(input.value&&!a){showFieldError(input.name,'请从候选列表选择有效地址');input.focus();return}if(f.elements[side+'_address_detail'].value.trim()&&!a){showFieldError(input.name,'填写详细地址前请选择地区');input.focus();return}d[side+'_address_id']=a?.id||null}if(Boolean(d.start_address_id)!==Boolean(d.end_address_id)){let name=d.start_address_id?'end_address':'start_address';showFieldError(name,'请补齐起点和终点');f.elements[name].focus();return}}
$('save').disabled=true;$('save').textContent='保存中…';try{let r=await service.request(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(d)});let result=await r.json();if(!r.ok)throw Error(result.error||'保存失败');if(subview){let res=await service.request('/api/data');if(!res.ok)throw Error('地址已保存，列表刷新失败，请重试刷新');data=await res.json();let a=data.addresses.find(a=>a.active&&a.name===d.name.trim());let side=subview.side;restoreEntry();if(a){$('form').elements[side+'_address'].value=addressLabel(a)}notify('地址已新增，可继续记账');return}$('modal').close();await load();notify('保存成功');returnFocus?.focus()}catch(error){let message=error instanceof TypeError?'网络连接失败，请检查服务后重试':error.message||(typeof error==='string'?error:'保存失败，请重试');$('error').textContent=message;if(path==='/api/addresses'&&markAddressAliasConflict(message))return;let name=path==='/api/drivers'&&message.includes('姓名')?'name':message.includes('车牌')?'plate':message.includes('名称')?'name':message.includes('金额')?'amount':message.includes('地址')||message.includes('起点')?'start_address':message.includes('类型')?'category':null;if(name&&showFieldError(name,message))f.elements[name]?.focus();else $('error').setAttribute('tabindex','-1'),$('error').focus()}finally{$('save').disabled=false;$('save').textContent='保存'}}}
function sectionFields(title,html){if(title==='运输路线')return `<fieldset><div class="route-section-heading"><span>运输路线</span><p id="routeHint" class="help"></p><button class="text-button" type="button" onclick="refreshAddresses()">刷新地址列表</button></div><div class="form-grid">${html}</div></fieldset>`;return `<fieldset><legend>${title}</legend><div class="form-grid">${html}</div></fieldset>`}
function entryForm(id){if(detailId!==null)id=detailId;if(!data.cars.length){carForm();notify('先新增一台车辆，即可开始记账');return}subview=null;let now=new Date(),today=[now.getFullYear(),String(now.getMonth()+1).padStart(2,'0'),String(now.getDate()).padStart(2,'0')].join('-');openForm('记一笔账',sectionFields('基本信息',`<label>车辆 *<select name="car_id" required>${options()}</select></label>`+field('记账日期 *','date',today,true,'date'))+sectionFields('金额与类型','<div><label>收支方向</label><input type="hidden" name="kind" value="支出"><div class="segmented" role="group" aria-label="收支方向"><button type="button" data-kind="支出" onclick="setKind(\'支出\')">支出</button><button type="button" data-kind="收入" onclick="setKind(\'收入\')">收入</button></div></div><label>收支项目 *<select name="category" onchange="syncRoute()" required></select></label><label class="span-all">金额 *<div class="money-input"><input name="amount" type="number" required min="0.01" max="999999999" step="0.01" inputmode="decimal" placeholder="0.00"><span>元</span></div></label>')+sectionFields('运输路线',routeFields())+sectionFields('补充信息',field('往来方','party')+field('品牌','brand')+'<label>已开票<select name="invoiced"><option value="0">否</option><option value="1">是</option></select></label>'+field('备注','note')),'/api/entries');if(id)$('form').elements.car_id.value=id;setKind('支出');initialForm=formState()}
function setKind(kind){$('form').elements.kind.value=kind;document.querySelectorAll('[data-kind]').forEach(b=>{let selected=b.dataset.kind===kind;b.classList.toggle('selected',selected);b.setAttribute('aria-pressed',selected)});syncCategories()}
function routeFields(){return '<div class="route-pair span-all">'+['start','end'].map((side,i)=>`<div class="address-picker"><div class="route-endpoint-heading"><label for="${side}-address">${i?'终点':'起点'}</label><button class="text-button" type="button" onclick="openRegion('${side}')">选择省 / 市 / 区县 / 乡镇</button></div><div class="route-search"><input id="${side}-address" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="${side}-list" name="${side}_address" placeholder="搜索地区名称或拼音" autocomplete="off" oninput="suggest('${side}')" onfocus="suggest('${side}')" onkeydown="addressKey(event,'${side}')" onblur="hideSuggestions('${side}')"><div class="suggestions" id="${side}-list" role="listbox" hidden></div></div><label class="route-detail-label">详细地址（选填）<input name="${side}_address_detail" placeholder="如某某小区3栋2单元602室"></label></div>${i===0?'<button type="button" class="route-swap-icon" onclick="swapRoute()" title="交换起终点" aria-label="交换起终点"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M4 8h15m-4-4 4 4-4 4M20 16H5m4-4-4 4 4 4"/></svg></button>':''}`).join('')+'</div>'}
function syncRoute(){
 const f=$('form').elements;
 const salary=f.kind.value==='支出'&&f.category.value==='司机工资';
 f.party.closest('label').hidden=salary;
 f.party.disabled=salary;
 let required=!!data.categories.find(c=>c.active&&c.kind===f.kind.value&&c.name===f.category.value)?.requires_route;for(let side of ['start','end']){let input=f[side+'_address'];const edit=f.id?data.entries.find(e=>e.id===Number(f.id.value)):null;const legacy=edit&&!edit.start_address_id&&!edit.end_address_id&&edit.kind===f.kind.value&&edit.category===f.category.value;input.required=required&&!legacy;input.setAttribute('aria-required',String(required))}$('routeHint').textContent=(required?'此项目路线必填':'路线选填，填写时须补齐起终点')+(data.addresses.some(a=>a.active)?'':' · 可从全国基础库选择地区')}
const routeSearch = {start:{token:0,timer:null},end:{token:0,timer:null}};
function suggest(side){
 const state=routeSearch[side];clearTimeout(state.timer);const token=++state.token;
 const input=$('form').elements[side+'_address'],box=$(side+'-list'),q=input.value.trim().toLowerCase();
 const matchText=createTextMatcher(q);
 const matches=data.addresses.filter(a=>a.active&&matchesAddress(a,matchText));
 const render=(regions=[],message='')=>{
  box.innerHTML=matches.map(a=>`<button type="button" role="option" id="${side}-option-${a.id}" aria-selected="false" data-id="${a.id}" onmousedown="event.preventDefault()" onclick="chooseAddress('${side}',${a.id})">${esc(a.name)}<small>${esc(a.detail)||'常用地区'}</small></button>`).join('');
  const codes=new Set(matches.map(a=>a.region_code).filter(Boolean));
  for(const region of regions){
   if(codes.has(region.code))continue;codes.add(region.code);
   const button=document.createElement('button');button.type='button';button.role='option';button.id=`${side}-region-${region.code}`;button.setAttribute('aria-selected','false');
   button.innerHTML=`${esc(region.name)}<small>${esc(region.path)}</small>`;
   button.onmousedown=event=>event.preventDefault();button.onclick=()=>chooseRouteRegion(side,region,input,box);box.append(button);
  }
  if(message){const status=document.createElement('p');status.className='help';status.setAttribute('role','status');status.textContent=message;box.append(status);}
  if(!box.children.length)box.innerHTML='<p class="help">没有匹配地区，请调整关键词。</p>';
 };
 box.hidden=false;input.setAttribute('aria-expanded','true');input.removeAttribute('aria-activedescendant');
 render([],q?'正在搜索…':'');if(!q)return;
 state.timer=setTimeout(async()=>{
  const current=()=>state.token===token&&input.isConnected&&$('modal').open&&!box.hidden&&input.value.trim().toLowerCase()===q;
  try{const response=await service.request('/api/regions?'+new URLSearchParams({q,all:'true'}));if(!response.ok)throw Error();const result=await response.json();if(current())render(result.items);}
  catch{if(current())render([],'搜索失败，请重新输入关键词重试。');}
 },180);
}
async function chooseRouteRegion(side,region,input,box){
 if(box.dataset.saving||routeSearch.start.saving||routeSearch.end.saving)return;box.dataset.saving='true';routeSearch[side].saving=true;const save=$('save');save.disabled=true;
 box.querySelectorAll('button').forEach(button=>button.disabled=true);
 try{
  let target=data.addresses.find(a=>a.active&&a.region_code===region.code);
  if(!target){
   const response=await service.request('/api/addresses',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({region_code:region.code})});
   const result=await response.json();if(!response.ok)throw Error(result.error||'地区保存失败');
   const fresh=await service.request('/api/data');if(!fresh.ok)throw Error('地区已保存，刷新失败，请重试');data=await fresh.json();
   target=data.addresses.find(a=>a.active&&a.region_code===region.code);
  }
  if(!target)throw Error('地区未找到，请重试');
  if(input.isConnected&&$('modal').open){input.value=addressLabel(target);hideSuggestions(side);syncRoute();}
 }catch(error){if(input.isConnected&&!box.hidden){const status=document.createElement('p');status.className='help';status.setAttribute('role','status');status.textContent=error.message||'选择失败，请重试';box.append(status);}}
 finally{routeSearch[side].saving=false;save.disabled=false;delete box.dataset.saving;box.querySelectorAll('button').forEach(button=>button.disabled=false);}
}
function chooseAddress(side,id){hideSuggestions(side);let a=data.addresses.find(a=>a.id===id);$('form').elements[side+'_address'].value=addressLabel(a);$(side+'-list').hidden=true;$('form').elements[side+'_address'].setAttribute('aria-expanded','false');$('form').elements[side+'_address'].removeAttribute('aria-activedescendant')}
function hideSuggestions(side){clearTimeout(routeSearch[side].timer);routeSearch[side].token++;$(side+'-list').hidden=true;$('form').elements[side+'_address'].setAttribute('aria-expanded','false')}
function addressKey(e,side){let input=e.target,box=$(side+'-list');if(e.key==='Escape'&&!box.hidden){e.preventDefault();e.stopPropagation();hideSuggestions(side);return}if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();if(box.hidden)suggest(side);let opts=[...box.querySelectorAll('[role=option]')];if(!opts.length)return;let i=opts.findIndex(o=>o.getAttribute('aria-selected')==='true');i=e.key==='ArrowDown'?(i+1)%opts.length:(i<=0?opts.length-1:i-1);opts.forEach((o,j)=>o.setAttribute('aria-selected',String(i===j)));input.setAttribute('aria-activedescendant',opts[i].id);opts[i].scrollIntoView({block:'nearest'})}if(e.key==='Enter'&&!box.hidden){let selected=box.querySelector('[aria-selected=true]');if(selected){e.preventDefault();selected.click()}}}
function swapRoute(){let f=$('form').elements;for(const suffix of ['_address','_address_detail']){[f['start'+suffix].value,f['end'+suffix].value]=[f['end'+suffix].value,f['start'+suffix].value];}hideSuggestions('start');hideSuggestions('end')}
async function refreshAddresses(){try{let r=await service.request('/api/data');if(!r.ok)throw Error();data.addresses=(await r.json()).addresses;syncRoute();notify('地址列表已更新')}catch{$('error').textContent='地址刷新失败，请检查连接后重试'}}
function inlineAddress(side){let f=$('form');subview={side,html:$('fields').innerHTML,values:[...new FormData(f)].map(([k,v])=>[k,v]),submit:f.onsubmit,initial:initialForm,title:$('title').textContent};openForm('新增地址 · 返回后继续记账',addressFields(),'/api/addresses')}
function restoreEntry(){let saved=subview;subview=null;$('fields').innerHTML=saved.html;bindEntryCalendar();for(let [k,v] of saved.values){if($('form').elements[k])$('form').elements[k].value=v}$('title').textContent=saved.title;$('form').onsubmit=saved.submit;initialForm=saved.initial;clearErrors();document.querySelectorAll('.suggestions').forEach(e=>e.hidden=true);document.querySelectorAll('[role=combobox]').forEach(e=>e.setAttribute('aria-expanded','false'));syncRoute()}

function renderVehicleDetail(){
 const car=data.cars.find(c=>c.id===detailId);
 $('pageTitle').textContent=car?vehicleLabel(car):'车辆不存在';
 const source=vehicleReturn?.page||'/cars';
 const sourceLink=`<a href="${esc(vehicleReturn?.hash||'#'+source)}">${vehicleSources[source]}</a>`;
 let breadcrumb=document.querySelector('.vehicle-breadcrumb');
 if(!breadcrumb){
  $('pageTitle').insertAdjacentHTML('beforebegin','<nav class="vehicle-breadcrumb" aria-label="面包屑"></nav>');
  breadcrumb=document.querySelector('.vehicle-breadcrumb');
 }
 breadcrumb.innerHTML=`${sourceLink}<span aria-hidden="true">›</span><span aria-current="page">${esc($('pageTitle').textContent)}</span>`;
 document.querySelector('.header-actions').innerHTML=car&&isAdmin?'<button onclick="entryForm()">＋ 记一笔账</button>':'';
 if(!car){document.querySelector('main').innerHTML='<section class="empty"><h2>车辆不存在</h2><p>这台车辆不存在，请返回车辆列表选择。</p><a href="#/cars">返回车辆列表</a></section>';return}
 let all=ledgerScope(),income=sum(all,'收入'),expense=sum(all,'支出');
 const from=$('start')?.value||'',to=$('end')?.value||'';
 const profile=`<section class="vehicle-profile">${vehicleColorMarker(car)}
  <div class="profile-grid">
   <div><small>车牌</small><strong>${esc(car.plate||'未填写')}</strong></div>
   <div><small>司机</small><strong>${esc(carDrivers(car).map(driver=>driver.name).join('、'))}</strong></div>
   <div><small>备注</small><strong>${esc(car.note||'无备注')}</strong></div>
  </div>
  ${isAdmin?'<button id="editVehicleProfile" class="secondary" type="button">编辑</button>':''}
 </section>`;
 document.querySelector('main').innerHTML='<p id="message" role="status"></p>'+profile+'<div class="stats detail-stats">'+[['累计收入',income],['累计支出',expense],['收支差额',income-expense]].map(([label,value])=>'<div class="stat"><span class="muted">'+label+'</span><strong>¥ '+money(value)+'</strong></div>').join('')+'</div><section><div class="toolbar"><h2>单车收支明细</h2><span class="section-note">仅显示当前车辆</span><input id="start" type="date" aria-label="开始日期" onchange="renderVehicleEntries()"><span>至</span><input id="end" type="date" aria-label="结束日期" onchange="renderVehicleEntries()"><button class="text-button" onclick="clearFilters()">清空筛选</button></div><p id="subtotal"></p><div class="scroll"><table class="vehicle-entries"><thead><tr>'+ledgerHeaders(false)+'</tr></thead><tbody id="vehicleEntries"></tbody></table></div><p class="help">收支差额为已录入收入减支出，不代表会计利润。</p></section>';
 $('editVehicleProfile')?.addEventListener('click',()=>carForm(car.id));
 $('start').value=from;$('end').value=to;installLedgerCalendar();installProjectHeaderFilter();installKindHeaderFilter();installRouteHeaderFilters();renderProjectFilters();renderVehicleEntries();
}
let filterTableSort=null;
function sortTableByFilter(panel,descending){
 filterTableSort={panel,descending};
 if(page==='/'||page==='/cars'){
  overviewAmountSort=null;
  render();
 }else{
  vehicleSortColumn='filter';
  renderVehicleEntries();
 }
}
function updateLedgerFilterAvailability(choices){
 const key=choices.dataset.ledgerFilter;
 const matches=ledgerEntryMatcher($('start').value,$('end').value,key);
 const available=new Set();
 for(const entry of ledgerScope()){
  if(matches(entry))available.add(ledgerOptionValue(entry,key));
 }
 for(const option of choices.querySelectorAll('.project-chip')){
  const missing=!available.has(option.querySelector('input').value);
  option.classList.toggle('no-ledger-matches',missing);
  if(missing)option.title='当前筛选条件下没有匹配账目';
  else option.removeAttribute('title');
 }
}
function installFilterSort(choices,key){
 const panel=choices.closest('[popover]').id;
 if(key){
  choices.dataset.ledgerFilter=key;
  if(choices.closest('[popover]').matches(':popover-open'))updateLedgerFilterAvailability(choices);
 }
 sortFilterOptions(choices,descending=>sortTableByFilter(panel,descending));
}
function updateLedgerFilterControls(choices,title,selected,total){
 const all=selected===null, allButton=choices.querySelector('.project-all');
 allButton.classList.toggle('selected',all);
 allButton.setAttribute('aria-pressed',String(all));
 const panel=choices.closest('[popover]').id;
 const label=panel==='kindPopover'&&selected?.size===1?[...selected][0]:title;
 const digits=String(total).length;
 for(const button of document.querySelectorAll(`[aria-controls="${panel}"]`)){
  button.classList.toggle('is-filtered',!all);
  let count=button.querySelector('.ledger-filter-count');
  if(!count){
   count=document.createElement('span');
   count.className='ledger-filter-count';
   button.replaceChildren(document.createTextNode(label),count,document.createTextNode(' ▾'));
  }
  button.firstChild.textContent=label;
  count.style.inlineSize=digits+'ch';
  count.textContent=all?'':String(selected.size);
  button.setAttribute('aria-label',all?title+'筛选':`${title}筛选，已选 ${selected.size} 项`);
 }
}
function updateUnmatchedOption(input,title,selected,total){
 const choices=input.closest?.('.no-ledger-matches')?.closest('[data-ledger-filter]');
 if(!choices)return false;
 // No row with this value passes the other filters, so the current page is still valid.
 updateLedgerFilterControls(choices,title,selected,total);
 return true;
}
function showFilterTableSort(){
 const table=page==='/'||page==='/cars'?$('cars')?.closest('table'):document.querySelector('.vehicle-entries');
 if(!table)return;
 for(const button of document.querySelectorAll('[data-filter-table-sort]')){
  button.removeAttribute('data-filter-table-sort');
  button.closest('th')?.removeAttribute('aria-sort');
 }
 if(!filterTableSort)return;
 const {panel,descending}=filterTableSort;
 for(const button of document.querySelectorAll(`[aria-controls="${panel}"]`)){
  button.dataset.filterTableSort=descending?'↓':'↑';
  if(table.contains(button))button.closest('th')?.setAttribute('aria-sort',descending?'descending':'ascending');
 }
}
function ledgerFilterSortValue(entry,plates){
 switch(filterTableSort.panel){
  case 'ledgerVehiclePopover':return plates.get(entry.car_id)||'';
  case 'kindPopover':return entry.kind;
  case 'projectPopover':return entry.category;
  case 'startRoutePopover':return routeValue(entry,'start')||'无';
  case 'endRoutePopover':return routeValue(entry,'end')||'无';
  case 'partyRoutePopover':return routeValue(entry,'party')||'无';
  case 'invoicedRoutePopover':return routeValue(entry,'invoiced');
  case 'noteRoutePopover':return routeValue(entry,'note')||'（空白）';
 }
 return '';
}
let currentVehicleRows=[];
let applyLedgerColumnLayout;
let ledgerBatchMode=false;
let ledgerBatchBusy=false;
function updateLedgerBatchSelection(){
 const boxes=[...document.querySelectorAll('#vehicleEntries .ledger-select input')];
 const count=boxes.filter(box=>box.checked).length;
 const all=$('ledgerSelectPage');
 if(!all)return;
 all.checked=count>0&&count===boxes.length;
 all.indeterminate=count>0&&count<boxes.length;
 all.disabled=ledgerBatchBusy||!boxes.length;
 $('ledgerBatchCount').textContent='已选 '+count+' 笔';
 $('ledgerBatchDelete').disabled=ledgerBatchBusy||count===0;
 $('ledgerBatchToggle').disabled=ledgerBatchBusy;
 boxes.forEach(box=>{box.disabled=ledgerBatchBusy});
}
function renderLedgerBatchControls(header,pageRows){
 const section=$('ledger-section');
 let toggle=$('ledgerBatchToggle'),actions=$('ledgerBatchActions');
 if(!isAdmin){
  ledgerBatchMode=false;
  toggle?.remove();
  actions?.remove();
  return;
 }
 if(!toggle){
  section.querySelector('.toolbar h2').insertAdjacentHTML('beforebegin','<button id="ledgerBatchToggle" type="button" class="text-button" aria-label="批量选择" title="批量选择" aria-pressed="false"><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><rect x="2" y="2" width="20" height="20" rx="5" fill="#e9ddff"/><rect x="6" y="5" width="12" height="14.5" rx="2" fill="#fff" stroke="#b69add"/><rect x="9" y="3.5" width="6" height="3.5" rx="1.4" fill="#8056c7"/><path d="m8.5 11 1 1 1.8-2m-2.8 5 1 1 1.8-2" fill="none" stroke="#208664" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/><path d="M13 11h2.5M13 15h2.5" stroke="#a995c4" stroke-linecap="round"/></svg></button>');
  $('subtotal').insertAdjacentHTML('beforebegin','<div id="ledgerBatchActions" hidden><button id="ledgerBatchDelete" type="button" class="danger" disabled>批量删除</button> <span id="ledgerBatchCount" role="status"></span></div>');
  toggle=$('ledgerBatchToggle');
  actions=$('ledgerBatchActions');
  toggle.onclick=()=>{
   if(ledgerBatchBusy)return;
   ledgerBatchMode=!ledgerBatchMode;
   renderVehicleEntries(true);
   toggle.focus();
  };
  $('ledgerBatchDelete').onclick=deleteLedgerSelection;
 }
 toggle.setAttribute('aria-pressed',String(ledgerBatchMode));
 actions.hidden=!ledgerBatchMode;
 if(!ledgerBatchMode)return;
 header.insertAdjacentHTML('afterbegin','<th class="ledger-select" scope="col"><input id="ledgerSelectPage" type="checkbox" aria-label="全选当前页"></th>');
 const rows=[...$('vehicleEntries').rows];
 if(!pageRows.length)rows[0].cells[0].colSpan++;
 pageRows.forEach((entry,index)=>{
  const cell=rows[index].insertCell(0);
  cell.className='ledger-select';
  const box=document.createElement('input');
  box.type='checkbox';
  box.value=String(entry.id);
  box.setAttribute('aria-label','选择收支记录 '+entry.id);
  box.onchange=updateLedgerBatchSelection;
  cell.append(box);
 });
 $('ledgerSelectPage').onchange=event=>{
  document.querySelectorAll('#vehicleEntries .ledger-select input').forEach(box=>{box.checked=event.target.checked});
  updateLedgerBatchSelection();
 };
 updateLedgerBatchSelection();
}
async function deleteLedgerSelection(){
 if(ledgerBatchBusy||!isAdmin||page!=='/entries'||!ledgerBatchMode)return;
 const checked=[...document.querySelectorAll('#vehicleEntries .ledger-select input:checked')];
 if(!checked.length)return;
 const ids=checked.map(box=>Number(box.value));
 ledgerBatchBusy=true;
 updateLedgerBatchSelection();
 try{
  if(!await confirmDialog('确定删除选中的 '+ids.length+' 笔收支账目？删除后无法撤销。'))return;
  if(!isAdmin||checked.some(box=>!box.isConnected||!box.checked))return;
  const response=await service.request('/api/entries/delete-batch',{
   method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ids})
  });
  if(!response.ok)throw Error((await response.json()).error||'批量删除失败');
  const removed=new Set(ids);
  data.entries=data.entries.filter(entry=>!removed.has(entry.id));
  renderAllLedger(true);
  notify('已删除 '+ids.length+' 笔收支账目');
 }catch(error){
  if(!$('accountModal').open)await alertDialog(error.message||String(error));
 }finally{
  ledgerBatchBusy=false;
  updateLedgerBatchSelection();
 }
}
let vehicleDateAscending=false,vehicleSortColumn='date',vehicleAmountAscending=false;
const ledgerPageSizes=[20,50,80,100];
let vehiclePage=1,vehiclePageSize=20;
function hasVehicleColor(car){
 return Boolean(car&&Object.hasOwn(vehicleColors,car.color));
}
function vehicleColorMarker(car){
 if(!hasVehicleColor(car))return '';
 const note=car.note?.trim();
 return `<span class="vehicle-row-marker" data-color="${car.color}"${note?` title="${esc(note)}"`:''}></span>`;
}
function renderVehicleColorMarkers(entries){
 const cars=new Map(data.cars.map(car=>[car.id,car]));
 const rows=$('vehicleEntries').rows;
 entries.forEach((entry,index)=>{
  const marker=vehicleColorMarker(cars.get(entry.car_id));
  if(!marker)return;
  rows[index].classList.add('has-vehicle-marker');
  rows[index].cells[0].insertAdjacentHTML('afterbegin',marker);
 });
}
function ledgerOptionValue(entry,key){
 if(key==='vehicle')return String(entry.car_id);
 if(key==='project')return projectKey(entry);
 if(key==='kind')return entry.kind;
 return routeValue(entry,key);
}
function ledgerEntryMatcher(from,to,ignoredKey){
 const query=$('ledgerSearch')?.value.trim();
 const matchText=createTextMatcher(query||'');
 const vehicles=query?new Map(data.cars.map(car=>[car.id,{car,names:carDrivers(car).map(driver=>driver.name)}])):null;
 const matchesSearch=entry=>{
  if(!vehicles)return true;
  const {car,names=[]}=vehicles.get(entry.car_id)||{};
  return matchText([
   car?.plate,car?.name,car?.note,...names,entry.category,entry.party,entry.brand,
   entry.start_address,entry.start_address_detail,entry.end_address,entry.end_address_detail,entry.note
  ].join(' '),names);
 };
 const matchesAddressRoute=ledgerAddressMatcher();
 const filters=[['kind',vehicleKindSelection],['project',vehicleProjectSelection]];
 if(page==='/entries')filters.push(['vehicle',ledgerVehicleSelection]);
 const active=filters.filter(([key,selected])=>key!==ignoredKey&&selected!==null);
 return entry=>(!from||entry.date>=from)&&(!to||entry.date<=to)
  &&active.every(([key,selected])=>selected.has(ledgerOptionValue(entry,key)))
  &&routeMatches(entry,ignoredKey)&&matchesAddressRoute(entry)&&matchesSearch(entry);
}
function summaryDateRows(){
 const from=$('start')?.value||'',to=$('end')?.value||'';
 const rows=ledgerScope();
 if((!from&&!to)||(from&&to&&from>to))return rows;
 return rows.filter(entry=>(!from||entry.date>=from)&&(!to||entry.date<=to));
}
function syncDatedSummary(){
 const from=$('start')?.value||'',to=$('end')?.value||'';
 const active=Boolean(from||to)&&!(from&&to&&from>to);
 const rows=summaryDateRows();
 const income=sum(rows,'收入'),expense=sum(rows,'支出');
 const labels=[active?'期间收入':'累计收入',active?'期间支出':'累计支出','收支差额'];
 const values=[income,expense,income-expense].map(value=>'¥ '+money(value));
 const cards=page==='/entries'?[...document.querySelectorAll('#stats .stat')].slice(1):(detailId!==null?[...document.querySelectorAll('.detail-stats .stat')]:[]);
 if(cards.length<3)return;
 cards.forEach((card,index)=>{card.querySelector('.muted').textContent=labels[index];card.querySelector('strong').textContent=values[index]});
}
function renderVehicleEntries(keepPage=false){
 if(!keepPage)vehiclePage=1;
 const all=ledgerScope(),from=$('start').value,to=$('end').value;
 const plates=filterTableSort?.panel==='ledgerVehiclePopover'?new Map(data.cars.map(car=>[car.id,vehicleLabel(car)])):null;
 const rows=all.filter(ledgerEntryMatcher(from,to)).sort((a,b)=>{
  if(vehicleSortColumn==='filter'&&filterTableSort){
   const difference=compareFilterLabels(ledgerFilterSortValue(a,plates),ledgerFilterSortValue(b,plates));
   return (filterTableSort.descending?-difference:difference)||b.date.localeCompare(a.date)||b.id-a.id;
  }
  if(vehicleSortColumn==='amount'){
   const amountDifference=a.cents-b.cents;
   if(amountDifference)return vehicleAmountAscending?amountDifference:-amountDifference;
   return b.date.localeCompare(a.date)||b.id-a.id;
  }
  return vehicleDateAscending?(a.date.localeCompare(b.date)||a.id-b.id):(b.date.localeCompare(a.date)||b.id-a.id);
 });
 document.querySelector('.vehicle-entries th.ledger-select')?.remove();
 updateVehicleDateHeader();
 currentVehicleRows=rows;
 const pageCount=Math.max(1,Math.ceil(rows.length/vehiclePageSize));vehiclePage=Math.min(vehiclePage,pageCount);
 const pageRows=rows.slice((vehiclePage-1)*vehiclePageSize,vehiclePage*vehiclePageSize);
 const income=sum(rows,'收入'),expense=sum(rows,'支出');
 $('subtotal').textContent=from&&to&&from>to?'开始日期不能晚于结束日期':`当前筛选 ${rows.length} 笔 · 收入 ¥${money(income)} · 支出 ¥${money(expense)} · 差额 ¥${money(income-expense)}`;
 const isAllLedger=page==='/entries';
 const table=$('vehicleEntries').closest('table');
 const header=table.tHead.rows[0];
 $('vehicleEntries').innerHTML=pageRows.map(e=>{
  const vehicleCell=isAllLedger?`<td data-column="vehicle"><a class="vehicle-link" href="#/cars/${e.car_id}" title="查看车辆资料与收支明细">${esc(vehicleLabel(data.cars.find(c=>c.id===e.car_id)))}</a></td>`:'';
  const invoiceAndNote=isAllLedger?`<td data-column="invoiced">${routeValue(e,'invoiced')}</td><td data-column="note" class="ledger-note">${esc(e.note)}</td>`:'';
  return `<tr><td data-column="date">${esc(e.date)}</td>${vehicleCell}<td data-column="kind"><span class="badge ${e.kind==='收入'?'income':'expense'}">${esc(e.kind)}</span></td><td data-column="project">${esc(e.category)}</td><td data-column="amount" class="amount ${e.kind==='收入'?'income':'expense'}">${e.kind==='收入'?'+':'−'}${money(e.cents)}</td><td data-column="route">${routeDisplay(e.start_address,e.start_address_detail)} → ${routeDisplay(e.end_address,e.end_address_detail)}</td><td data-column="party">${esc(e.party)}</td><td data-column="brand">${esc(e.brand)}</td>${invoiceAndNote}<td data-column="actions">${isAdmin?`<button type="button" class="secondary" onclick="editLedgerEntry(${e.id})">编辑</button>`:'只读'}</td></tr>`;
 }).join('')||`<tr><td colspan="${header.cells.length}" class="empty">${all.length?'没有符合筛选条件的账目。 <button class="text-button" onclick="clearFilters()">清空筛选</button>':(isAdmin?'该车辆暂无收支记录。 <button onclick="entryForm()">记一笔账</button>':'该车辆暂无收支记录。')}</td></tr>`;
 renderVehiclePagination(rows.length,pageCount);
 renderVehicleTotals(income,expense);
 if(isAllLedger){
  renderLedgerBatchControls(header,pageRows);
 }
 renderVehicleColorMarkers(pageRows);
 if(isAllLedger)applyLedgerColumnLayout();
 for(const choices of document.querySelectorAll('[data-ledger-filter]')){
  if(choices.closest('[popover]').matches(':popover-open')){
   updateLedgerFilterAvailability(choices);
   sortFilterOptions(choices);
  }
 }
 showFilterTableSort();
 refreshTables();
 syncDatedSummary();
 colorBalances();
}

let regionSelection=null,regionContext=null,regionRequest=0;
function closeRegion(){regionRequest++;$('regionModal').close()}
function openRegion(side=null,id=null){regionContext={side,id};regionSelection=null;$('regionSearch').value='';$('regionTrail').textContent='';$('regionError').textContent='';$('regionConfirm').disabled=true;$('regionConfirm').textContent=side?'使用此地区':'保存到常用地区';$('regionModal').showModal();openRegionTree()}
async function regionFetch(params){let token=++regionRequest;$('regionItems').textContent='正在加载…';try{let r=await service.request('/api/regions?'+new URLSearchParams(params));if(!r.ok)throw Error();let result=await r.json();if(token!==regionRequest)return;regionRows(result.items)}catch{if(token===regionRequest)$('regionItems').innerHTML='<p>加载失败，请重试。</p><button onclick="regionChildren(\'\')">重新加载</button>'}}
const regionCache=new Map(),regionNodes=new Map();
let regionTreeGeneration=0,regionSearchTimer;
async function regionChildData(parent){if(regionCache.has(parent))return regionCache.get(parent);let r=await service.request('/api/regions?'+new URLSearchParams({parent}));if(!r.ok)throw Error('地区加载失败');let {items}=await r.json();items.forEach(n=>regionNodes.set(n.code,n));regionCache.set(parent,items);return items}
function regionNodeMarkup(r){let selected=regionSelection?.code===r.code;return r.has_children?`<li><details data-code="${r.code}" ontoggle="expandRegionNode(this)"><summary><button type="button" class="region-name ${selected?'is-selected':''}" data-select-code="${r.code}" onclick="event.preventDefault();selectRegion('${r.code}')">${esc(r.name)}<span>${['','省级','城市','区县','乡镇/街道'][r.level]}</span></button></summary><ul class="region-children"><li class="help">展开后加载…</li></ul></details></li>`:`<li><button type="button" class="region-name region-leaf ${selected?'is-selected':''}" data-select-code="${r.code}" onclick="selectRegion('${r.code}')">${esc(r.name)}<span>乡镇/街道</span></button></li>`}
async function openRegionTree(){let generation=++regionTreeGeneration;$('regionItems').innerHTML='<p class="help">正在加载地区树…</p>';$('regionItems').classList.add('tree-container');try{let items=await regionChildData('');if(generation!==regionTreeGeneration)return;$('regionItems').innerHTML='<div id="regionSearchResults" hidden></div><ul id="regionTree" class="region-tree" aria-label="行政区划层级列表">'+items.map(regionNodeMarkup).join('')+'</ul>';$('regionTrail').innerHTML='<span class="help">点击箭头展开，点击名称选中；可在城市、区县或乡镇停止。</span><button class="text-button" onclick="collapseRegionTree()">收起全部</button>'}catch{$('regionItems').innerHTML='<p>地区树加载失败。</p><button onclick="openRegionTree()">重试</button>'}}
async function expandRegionNode(el){if(!el.open||el.dataset.loaded)return;let box=el.querySelector(':scope > ul');box.innerHTML='<li class="help">正在加载…</li>';try{let items=await regionChildData(el.dataset.code);box.innerHTML=items.map(regionNodeMarkup).join('');el.dataset.loaded='1'}catch{box.innerHTML='<li><button class="text-button" onclick="expandRegionNode(this.closest(\'details\'))">加载失败，点击重试</button></li>'}}
function selectRegion(code){let r=regionNodes.get(code);if(!r)return;regionSelection=r;document.querySelectorAll('[data-select-code]').forEach(b=>{let chosen=b.dataset.selectCode===code;b.classList.toggle('is-selected',chosen);b.setAttribute('aria-pressed',String(chosen))});$('regionTrail').innerHTML='<div><small>已选择</small><br><strong>'+esc(r.path)+'</strong></div><button class="text-button" onclick="collapseRegionTree()">收起全部</button>';$('regionConfirm').disabled=r.level<2;$('regionError').textContent=r.level<2?'省级地区仅用于展开，请选择城市、区县或乡镇/街道。':''}
function collapseRegionTree(){document.querySelectorAll('#regionTree details[open]').forEach(d=>d.open=false)}
function regionChildren(){openRegionTree()}
function searchRegions(){clearTimeout(regionSearchTimer);let q=$('regionSearch').value.trim();let token=++regionRequest;let results=$('regionSearchResults'),tree=$('regionTree');if(!results||!tree)return;if(!q){results.hidden=true;tree.hidden=false;return}results.hidden=false;tree.hidden=true;results.innerHTML='<p class="help">正在搜索…</p>';regionSearchTimer=setTimeout(async()=>{try{let r=await service.request('/api/regions?'+new URLSearchParams({q}));if(!r.ok)throw Error();let {items}=await r.json();if(token!==regionRequest)return;items.forEach(n=>regionNodes.set(n.code,n));results.innerHTML=items.map(r=>`<div class="region-option"><button class="text-button" onclick="locateRegion('${r.code}')">${esc(r.name)}<small>${esc(r.path)}</small><small>定位到地区树 ›</small></button></div>`).join('')||'<p class="help">没有匹配地区，试试省、市和区县组合搜索。</p>';if(items.length===100)results.insertAdjacentHTML('beforeend','<p class="help">显示前100项，请补充上级地区关键词。</p>')}catch{if(token===regionRequest)results.textContent='搜索失败，请重新输入关键词重试。'}},180)}
async function locateRegion(code){try{let r=regionNodes.get(code),chain=[];while(r){chain.unshift(r.code);if(!r.parent)break;if(!regionNodes.has(r.parent)){let parentCode=r.parent;let length=parentCode.length;await regionChildData(length===2?'':parentCode.slice(0,length===4?2:4))}r=regionNodes.get(r.parent)}$('regionSearch').value='';$('regionSearchResults').hidden=true;$('regionTree').hidden=false;for(let parent of chain.slice(0,-1)){let el=document.querySelector(`#regionTree details[data-code="${parent}"]`);if(el){await expandRegionNodeData(el);el.open=true}}selectRegion(code);let btn=document.querySelector(`#regionTree [data-select-code="${code}"]`);btn?.scrollIntoView({block:'center'});btn?.focus()}catch{$('regionError').textContent='定位失败，请重新搜索或展开地区树。'}}
async function expandRegionNodeData(el){if(el.dataset.loaded)return;let items=await regionChildData(el.dataset.code);el.querySelector(':scope > ul').innerHTML=items.map(regionNodeMarkup).join('');el.dataset.loaded='1'}
async function confirmRegion(){if(!isAdmin){document.getElementById("regionError").textContent="游客模式为只读，请登录管理员账号";return}if(!regionSelection||regionSelection.level<2)return;let {side,id}=regionContext;$('regionConfirm').disabled=true;$('regionError').textContent='';try{let existing=data.addresses.find(a=>a.active&&a.region_code===regionSelection.code);let target=existing;if(!existing||id){let r=await service.request('/api/addresses',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({region_code:regionSelection.code,...(id?{id}:{})})});let result=await r.json();if(!r.ok)throw Error(result.error);let fresh=await service.request('/api/data');if(!fresh.ok)throw Error('已保存，刷新失败，请重试');data=await fresh.json();target=data.addresses.find(a=>a.active&&a.region_code===regionSelection.code)}if(side){$('form').elements[side+'_address'].value=addressLabel(target);syncRoute()}else renderAddresses();closeRegion();notify(side?'地区已选择并加入常用':'常用地区已保存')}catch(e){$('regionError').textContent=e.message||'保存失败，请重试'}finally{$('regionConfirm').disabled=false}}
const customAddressForm=addressForm;
addressForm=function(id){const address=data.addresses.find(address=>address.id===id);if(address&&!address.region_code){customAddressForm(id);return}openRegion(null,id)};
function showAddressTab(name){
 const custom=name==='custom';
 if(!$('commonAddressPanel')||!$('customAddressPanel'))return;
 $('commonAddressPanel').hidden=custom;
 $('customAddressPanel').hidden=!custom;
 $('commonAddressTab').setAttribute('aria-selected',String(!custom));
 $('customAddressTab').setAttribute('aria-selected',String(custom));
}
renderAddresses=function(){
 const main=document.querySelector('main');
 const access=isAdmin?'admin':'guest';
 if(main.dataset.addressAccess!==access||!$('customAddressSearch')){
  const customQuery=$('customAddressSearch')?.value??'';
  const regionQuery=$('addressSearch')?.value??'';
  const activeTab=$('customAddressPanel')&&!$('customAddressPanel').hidden?'custom':'common';
  main.innerHTML=`<p id="message" role="status"></p><section><div class="toolbar"><h2>全国行政区划</h2><button onclick="openRegion()">浏览省 / 市 / 区县 / 乡镇</button></div><p class="help">基础库只读，选择地区可加入常用。数据版本：2023-06-30，覆盖大陆31个省级地区，不含港澳台；不代表最新区划。</p></section><section class="address-switch"><div class="address-tablist" role="tablist" aria-label="地址列表"><button type="button" role="tab" id="commonAddressTab" aria-controls="commonAddressPanel" aria-selected="true" onclick="showAddressTab('common')">常用地区</button><button type="button" role="tab" id="customAddressTab" aria-controls="customAddressPanel" aria-selected="false" onclick="showAddressTab('custom')">自定义地址</button></div><div id="commonAddressPanel" class="address-tab-panel" role="tabpanel" aria-labelledby="commonAddressTab"><div class="toolbar"><input id="addressSearch" placeholder="搜索常用地区" oninput="renderAddressRows()">${isAdmin?'<button onclick="openRegion()">＋ 添加常用地区</button>':''}</div><table><thead><tr><th>地区</th><th>说明</th><th>操作</th></tr></thead><tbody id="addressRows"></tbody></table></div><div id="customAddressPanel" class="address-tab-panel" role="tabpanel" aria-labelledby="customAddressTab" hidden><div class="toolbar"><input id="customAddressSearch" aria-label="搜索自定义地址" placeholder="搜索名称或详细地址" oninput="renderCustomAddressRows()">${isAdmin?'<button onclick="customAddressForm()">＋ 新增自定义地址</button><button type="button" class="secondary address-merge-trigger" onclick="openAddressMerge()">合并重复项</button>':''}</div><table class="custom-address-table"><thead><tr><th>地址名称</th><th>详细地址</th><th>操作</th><th class="custom-address-repeat" aria-hidden="true">地址名称</th><th class="custom-address-repeat" aria-hidden="true">详细地址</th><th class="custom-address-repeat" aria-hidden="true">操作</th></tr></thead><tbody id="customAddressRows"></tbody></table></div></section>`;
  main.dataset.addressAccess=access;
  $('customAddressSearch').value=customQuery;
  $('addressSearch').value=regionQuery;
  showAddressTab(activeTab);
 }
 $('message').replaceChildren();
 renderAddressRows();
 renderCustomAddressRows();
};
renderAddressRows=function(){const matchText=createTextMatcher($('addressSearch').value);$('addressRows').innerHTML=data.addresses.filter(a=>a.active&&a.region_code&&matchesAddress(a,matchText)).map(a=>`<tr><td>${esc(a.name)}</td><td>行政区划常用地区</td><td>${isAdmin?`<button onclick="openRegion(null,${a.id})">修改</button><button class="danger" onclick="removeAddress(${a.id})">移除常用</button>`:'只读'}</td></tr>`).join('')||'<tr><td colspan="3" class="empty">暂无常用地区。</td></tr>';refreshTables()};
async function requestAddressAction(action,payload={}){
 const response=await service.request('/api/addresses/'+action,{
  method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)
 });
 const result=await response.json();
 if(!response.ok)throw Error(result.error||'地址操作失败，请重试');
 return result;
}
function openAddressMerge(){
 if(!isAdmin)return;
 subview=null;
 openForm('合并重复项',`<div class="address-merge-tools">
  <button type="button" class="text-button" id="addressMergeSelectAll" aria-label="全选可合并项" title="全选可合并项" disabled>
   <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
    <rect x="2" y="2" width="20" height="20" rx="5" fill="#e9ddff"/>
    <rect x="6" y="6" width="12" height="12" rx="3" fill="#fff" stroke="#8056c7"/>
    <path class="merge-select-check" d="m8.5 12 2.3 2.3 4.7-4.7" fill="none" stroke="#8056c7" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
    <path class="merge-select-clear" d="M9 12h6" fill="none" stroke="#8056c7" stroke-width="1.6" stroke-linecap="round"/>
   </svg>
  </button>
  <span id="addressMergeCount" role="status"></span>
 </div><div id="addressMergeCandidates"></div><button type="button" class="secondary" id="refreshAddressMerge">刷新候选</button>`,'');
 const list=$('addressMergeCandidates'),save=$('save'),refresh=$('refreshAddressMerge');
 const selectAll=$('addressMergeSelectAll'),count=$('addressMergeCount');
 save.textContent='确认合并';
 const eligible=()=>[...list.querySelectorAll('input:not(:disabled)')];
 const selected=()=>eligible().filter(box=>box.checked).map(box=>JSON.parse(box.value));
 const updateButton=()=>{
  const total=list.querySelectorAll('input').length;
  const available=eligible().length,checked=selected().length;
  const all=available>0&&checked===available;
  save.disabled=refresh.disabled||checked===0;
  selectAll.disabled=refresh.disabled||available===0;
  selectAll.setAttribute('aria-pressed',String(all));
  selectAll.title=all?'取消全选':'全选可合并项';
  selectAll.setAttribute('aria-label',selectAll.title);
  count.textContent=`发现 ${total} 组重复项 · 已选 ${checked} 组`+(total>available?` · ${total-available} 组不可合并`:'');
 };
 selectAll.onclick=()=>{
  const boxes=eligible(),check=boxes.some(box=>!box.checked);
  boxes.forEach(box=>{box.checked=check});
  updateButton();
 };
 async function refreshCandidates(){
  save.disabled=refresh.disabled=selectAll.disabled=true;
  $('error').textContent='';
  count.textContent='';
  list.textContent='正在检查自定义地址…';
  try{
   const {pairs}=await requestAddressAction('merge-preview');
   list.innerHTML=pairs.length?pairs.map(pair=>`<label class="address-merge-pair"><input type="checkbox" value="${esc(JSON.stringify({source_id:pair.source_id,target_id:pair.target_id}))}" ${pair.blocked?'disabled':''}><span><strong>${esc(pair.source_name)} → ${esc(pair.target_name)}</strong><small>合并后别名：${esc(pair.aliases.join('、'))}</small>${pair.blocked?`<small class="field-error">${esc(pair.blocked)}</small>`:''}</span></label>`).join(''):'<p class="help">未发现仅相差「市」的自定义地址。</p>';
  }catch(error){
   list.textContent='';
   $('error').textContent=error.message||String(error);
  }finally{
   refresh.disabled=false;
   updateButton();
  }
 }
 list.onchange=updateButton;
 refresh.onclick=refreshCandidates;
 $('form').onsubmit=async event=>{
  event.preventDefault();
  if(save.disabled)return;
  const pairs=selected();
  save.disabled=refresh.disabled=selectAll.disabled=true;
  try{
   if(!await confirmDialog('确定合并所选的 '+pairs.length+' 组地址？'))return;
   const result=await requestAddressAction('merge',{pairs});
   $('modal').close();
   await load();
   notify('已合并 '+result.merged+' 组地址');
  }catch(error){
   if($('modal').open)$('error').textContent=(error.message||String(error))+'。请刷新候选后重试。';
  }finally{
   refresh.disabled=false;
   updateButton();
   if(!$('modal').open)save.disabled=false;
  }
 };
 refreshCandidates();
}
async function openCustomAddressDelete(address){
 if($('addressDeleteDialog'))return;
 const dialog=document.createElement('dialog');
 dialog.id='addressDeleteDialog';
 dialog.setAttribute('aria-labelledby','addressDeleteTitle');
 dialog.innerHTML=`
  <div class="modal-head"><h2 id="addressDeleteTitle">删除自定义地址</h2></div>
  <div class="modal-body">
   <p data-delete-count role="status">正在检查「${esc(address.name)}」的账目引用…</p>
   <fieldset data-address-replacement hidden>
    <legend>替换地址</legend>
    <input type="search" data-replacement-search aria-label="搜索替换地址" placeholder="搜索名称、别名或详细地址" autocomplete="off">
    <div data-replacement-options></div><p class="help" data-replacement-empty hidden></p>
    <p data-replacement-summary aria-live="polite" hidden></p>
   </fieldset>
   <p data-delete-error class="field-error" role="alert"></p>
   <button type="button" class="text-button" data-reload-replacements hidden>刷新候选与账目笔数</button>
  </div>
  <div class="modal-footer row">
   <button type="button" class="secondary" data-cancel-address-delete autofocus>取消</button>
   <button type="button" class="danger" data-confirm-address-delete disabled>确认删除</button>
  </div>`;
 const field=key=>dialog.querySelector('[data-'+key+']');
 const countLabel=field('delete-count'),pick=field('address-replacement');
 const search=field('replacement-search'),list=field('replacement-options'),empty=field('replacement-empty');
 const summary=field('replacement-summary'),error=field('delete-error'),refresh=field('reload-replacements');
 const confirm=field('confirm-address-delete'),cancel=field('cancel-address-delete');
 let count=null,selected=null,addresses=data.addresses,checking=false,saving=false;
 const candidates=()=>addresses.filter(row=>row.active&&!row.region_code&&row.id!==address.id);

 function updateControls(){
  const busy=checking||saving;
  pick.hidden=!(count>0);
  pick.disabled=busy;
  refresh.disabled=busy;
  refresh.hidden=(count===0&&!error.textContent)||(checking&&count===null);
  cancel.disabled=saving;
  confirm.disabled=busy||count===null||(count>0&&!selected);
  confirm.textContent=count>0?'确认替换并删除':'确认删除';
  summary.hidden=!selected;
  summary.textContent=selected?address.name+' → '+selected.name:'';
 }
 function renderCandidates(){
  const all=candidates(),match=createTextMatcher(search.value);
  const visible=all.filter(row=>matchesAddress(row,match));
  list.innerHTML=visible.map(row=>`<label><input type="radio" name="replacement_id" value="${row.id}" ${selected?.id===row.id?'checked':''}><span>${esc(row.name)}${row.detail?'<small>'+esc(row.detail)+'</small>':''}</span></label>`).join('');
  empty.hidden=!!visible.length;
  empty.textContent=all.length?'没有匹配的自定义地址。':'没有其他可用的自定义地址。请取消后先新增地址。';
 }
 function showCount(next,changed=false){
  if(!Number.isSafeInteger(next)||next<0)throw Error('无法读取账目笔数，请重新检查。');
  count=next;
  if(count===0)selected=null;
  const prefix=changed?'引用笔数已变化，请重新确认。':'';
  countLabel.textContent=prefix+'「'+address.name+'」关联 '+count+' 笔账目。'
   +(count?'删除前请选择替换地址，关联账目的起点或终点将同步更新。':'可以直接删除。');
 }
 async function check(refreshList){
  checking=true;
  error.textContent='';
  updateControls();
  try{
   if(refreshList){
    const response=await service.request('/api/data');
    if(!response.ok)throw Error('读取地址失败，请重试。');
    addresses=(await response.json()).addresses;
    selected=candidates().find(row=>row.id===selected?.id)||null;
   }
   const result=await requestAddressAction('delete-preview',{id:address.id});
   if(!dialog.open)return;
   showCount(result.count,count!==null&&result.count!==count);
   renderCandidates();
  }catch(e){
   count=null;
   countLabel.textContent='尚未取得「'+address.name+'」的账目笔数。';
   error.textContent=e.message||String(e);
  }finally{checking=false;updateControls()}
 }
 search.oninput=renderCandidates;
 list.onchange=event=>{
  selected=candidates().find(row=>row.id===Number(event.target.value))||null;
  updateControls();
 };
 refresh.onclick=()=>check(true);
 cancel.onclick=()=>dialog.close();
 dialog.addEventListener('cancel',event=>{if(saving)event.preventDefault()});
 dialog.addEventListener('close',()=>dialog.remove(),{once:true});
 confirm.onclick=async()=>{
  if(confirm.disabled||!isAdmin)return;
  saving=true;
  error.textContent='';
  updateControls();
  try{
   const payload={id:address.id,expected_count:count};
   if(count>0)payload.replacement_id=selected.id;
   const result=await requestAddressAction('delete',payload);
   if(result?.status==='references_changed'){
    showCount(result.count,true);
    renderCandidates();
    return;
   }
   dialog.close();
   try{await load()}catch{
    notify('地址已删除，列表刷新失败，请重新打开地址管理。');
    return;
   }
   notify('已删除「'+address.name+'」'+(count?'，已替换 '+count+' 笔账目的地址':''));
  }catch(e){error.textContent=e.message||String(e)}
  finally{saving=false;updateControls()}
 };
 document.body.append(dialog);
 dialog.showModal();
 await check(false);
}
function renderCustomAddressRows(){
 const query=$('customAddressSearch').value.trim(),matchText=createTextMatcher(query);
 const addresses=data.addresses.filter(address=>address.active&&!address.region_code&&matchesAddress(address,matchText));
 $('customAddressRows').innerHTML=addresses.map(address=>`<tr><td><a class="address-ledger-link" href="#/entries?address=${encodeURIComponent(address.id)}">${esc(address.name)}</a></td><td>${esc(address.detail)}</td><td>${isAdmin?`<button onclick="customAddressForm(${address.id})">修改</button><button class="danger" onclick="removeAddress(${address.id})">删除</button>`:'只读'}</td></tr>`).join('')||'<tr><td colspan="3" class="empty">'+(query?'没有匹配的自定义地址':(isAdmin?'暂无自定义地址，请新增':'暂无自定义地址'))+'</td></tr>';
 refreshTables();
}
function colorBalances(){
 const apply=(el,value)=>{if(!el)return;el.style.color=value>0?'#148365':value<0?'#bf6630':'var(--muted)'};
 const car=data.cars.find(c=>c.id===detailId);
 if(detailId!==null&&car){const rows=summaryDateRows();apply(document.querySelector('.detail-stats .stat:last-child strong'),sum(rows,'收入')-sum(rows,'支出'))}
 else if(page==='/'||page==='/cars'){apply(document.querySelector('#stats .stat:last-child strong'),sum(vehicleOverviewEntries(),'收入')-sum(vehicleOverviewEntries(),'支出'));document.querySelectorAll('#cars tr').forEach(tr=>{if(tr.cells.length<7)return;const value=Number(tr.cells[5].textContent.replace(/,/g,''));apply(tr.cells[5],value)})}
 else if(page==='/entries'){const rows=summaryDateRows();apply(document.querySelector('#stats .stat:last-child strong'),sum(rows,'收入')-sum(rows,'支出'))}
}
const balanceRender=render;render=function(){balanceRender();colorBalances()};
const balanceDetailRender=renderVehicleDetail;renderVehicleDetail=function(){balanceDetailRender();colorBalances()};
function arrangeWorkspace(){
 if(detailId!==null||!['/','/cars','/entries'].includes(page))return;
 const ledger=page==='/entries';
 $('ledger-section').hidden=!ledger;
 $('vehicle-list').hidden=ledger;
 const batchButton=isDesktop?'<button type="button" class="secondary" onclick="batchImport()">批量导入</button>':'';
 document.querySelector('.header-actions').innerHTML=isAdmin?(ledger?batchButton+'<button onclick="entryForm()">＋ 记一笔账</button>':'<button onclick="carForm()">＋ 新增车辆</button>'):'';
 document.querySelector('header small').textContent=ledger?'查询收支明细，核对每一笔账目':'管理车辆资料，查看单车经营收支';
}


function vehicleProjects(){const projects=new Map();ledgerScope().forEach(e=>projects.set(projectKey(e),e));return [...projects.entries()].sort((a,b)=>a[1].kind.localeCompare(b[1].kind)||a[1].category.localeCompare(b[1].category,'zh-CN'))}
function renderProjectFilters(){
 const choices=$('projectChoices');
 if(!choices)return;
 const projects=vehicleProjects(),matchesText=createTextMatcher($('projectSearch').value);
 const matches=projects.filter(([,entry])=>matchesText(`${entry.category} ${entry.kind}`));
 const all=vehicleProjectSelection===null;
 choices.innerHTML=`<button type="button" class="project-all ${all?'selected':''}" aria-pressed="${all}" onclick="allVehicleProjects()">全部项目</button>`+
  matches.map(([key,e])=>`<label class="project-chip"><input type="checkbox" value="${esc(key)}" ${all||vehicleProjectSelection.has(key)?'checked':''} onchange="toggleVehicleProject(this)"><span>${esc(e.category)}<small>${esc(e.kind)}</small></span></label>`).join('');
 installFilterSort(choices,'project');
 updateProjectHeader(projects.length);
 if(!matches.length)choices.insertAdjacentHTML('beforeend',`<span class="help">${projects.length?'没有匹配的项目':'暂无可筛选项目'}</span>`);
}
function allVehicleProjects(){vehicleProjectSelection=vehicleProjectSelection===null?new Set():null;renderProjectFilters();renderVehicleEntries()}
function toggleVehicleProject(input){
 const projects=vehicleProjects();
 if(vehicleProjectSelection===null)vehicleProjectSelection=new Set(projects.map(([key])=>key));
 if(input.checked)vehicleProjectSelection.add(input.value);
 else vehicleProjectSelection.delete(input.value);
 if(vehicleProjectSelection.size===projects.length)vehicleProjectSelection=null;
 if(updateUnmatchedOption(input,'项目',vehicleProjectSelection,projects.length))return;
 renderProjectFilters();
 renderVehicleEntries();
}

function installProjectHeaderFilter(){
 const header=document.querySelector('.vehicle-entries th[data-column="project"]');
 header.innerHTML='<button type="button" class="project-header-button" onclick="openProjectFilter(this)" aria-haspopup="dialog" aria-expanded="false" aria-controls="projectPopover">项目 ▾</button>';
 $('subtotal').insertAdjacentHTML('beforebegin','<div id="projectPopover" popover aria-label="项目筛选" role="dialog"><div class="filter-popover-head"><strong>筛选项目</strong><button type="button" class="text-button" onclick="document.getElementById(\'projectPopover\').hidePopover()" aria-label="关闭项目筛选">×</button></div><label class="help">搜索项目<input id="projectSearch" type="search" placeholder="输入项目名称或拼音"></label><div id="projectChoices" class="route-filter-choices"></div></div>');
 $('projectSearch').addEventListener('input',renderProjectFilters);
 const toolbar=document.querySelector('.vehicle-entries').closest('section').querySelector('.toolbar');
 toolbar.insertAdjacentHTML('beforeend','<button class="project-header-button mobile-project-filter" onclick="openProjectFilter(this)" aria-haspopup="dialog" aria-expanded="false" aria-controls="projectPopover">项目 ▾</button>');
 $('projectPopover').addEventListener('toggle',e=>document.querySelectorAll('[aria-controls="projectPopover"]').forEach(b=>b.setAttribute('aria-expanded',String(e.newState==='open'))));
}
function updateProjectHeader(total=vehicleProjects().length){
 const choices=$('projectChoices');
 if(choices)updateLedgerFilterControls(choices,'项目',vehicleProjectSelection,total);
}
function openProjectFilter(button){const panel=$('projectPopover');if(panel.matches(':popover-open')){panel.hidePopover();return}$('projectSearch').value='';panel.showPopover();renderProjectFilters();const rect=button.getBoundingClientRect();const width=panel.getBoundingClientRect().width;panel.style.left=Math.max(12,Math.min(rect.left,innerWidth-width-12))+'px';panel.style.top=Math.max(12,Math.min(rect.bottom+8,innerHeight-panel.getBoundingClientRect().height-12))+'px';$('projectSearch').focus()}

function renderVehicleTotals(income,expense){
 let footer=$('vehicleTotals');if(!footer){document.querySelector('.vehicle-entries').closest('.scroll').insertAdjacentHTML('afterend','<div id="vehicleTotals" class="ledger-totals" aria-live="polite"></div>');footer=$('vehicleTotals')}
 let balance=income-expense;
 footer.innerHTML=`<div class="totals-label">当前明细合计 <small>${currentVehicleRows.length} 笔</small></div><div><span>收入</span><strong class="income">+¥${money(income)}</strong></div><div><span>支出</span><strong class="expense">−¥${money(expense)}</strong></div><div><span>差额</span><strong class="${balance>0?'income':balance<0?'expense':'muted'}">${balance>0?'+':balance<0?'−':''}¥${money(Math.abs(balance))}</strong></div>${isDesktop?'<button type="button" onclick="exportVehicleRows()">导出当前明细</button>':''}`;
}
async function exportVehicleRows(){
 if(!currentVehicleRows.length){await alertDialog('当前没有可导出的收支明细，请先记账或调整筛选条件。');return}
 try{
  const car=data.cars.find(c=>c.id===detailId);
  const scope=detailId===null?'':vehicleLabel(car);
  const from=$('start')?.value;
  const filename=[scope,from,'收支明细.xlsx'].filter(Boolean).join('-');
  const result=await service.call('export_ledger',{ids:currentVehicleRows.map(e=>e.id),filename});
  if(!result.cancelled)notify('Excel明细已导出：'+result.path);
 }catch(e){notify('导出失败：'+String(e))}
}

function updateVehicleDateHeader(){
 for(const [column,title,ascending] of [['date','日期',vehicleDateAscending],['amount','金额',vehicleAmountAscending]]){
  const header=document.querySelector(`.vehicle-entries th[data-column="${column}"]`);
  if(!header)continue;
  const active=vehicleSortColumn===column;
  if(active)header.setAttribute('aria-sort',ascending?'ascending':'descending');
  else header.removeAttribute('aria-sort');
  header.innerHTML=`<button type="button" class="project-header-button" onclick="toggleVehicleLedgerSort('${column}')" aria-label="${title}排序${active?(ascending?'，当前升序':'，当前降序'):''}">${title} ${active?(ascending?'↑':'↓'):'↕'}</button>`;
 }
}
function toggleVehicleLedgerSort(column){
 if(column==='date')return toggleVehicleDateSort();
 filterTableSort=null;
 vehicleAmountAscending=vehicleSortColumn==='amount'&&!vehicleAmountAscending;
 vehicleSortColumn='amount';
 renderVehicleEntries();
}
function toggleVehicleDateSort(){
 filterTableSort=null;
 vehicleDateAscending=vehicleSortColumn==='date'&&!vehicleDateAscending;
 vehicleSortColumn='date';
 renderVehicleEntries();
}

function installKindHeaderFilter(){
 document.querySelector('.vehicle-entries th[data-column="kind"]').innerHTML='<button type="button" class="project-header-button" onclick="openKindFilter(this)" aria-haspopup="dialog" aria-expanded="false" aria-controls="kindPopover">收支 ▾</button>';
 $('subtotal').insertAdjacentHTML('beforebegin','<div id="kindPopover" popover role="dialog" aria-label="收支筛选"><div class="filter-popover-head"><strong>筛选收支</strong><button class="text-button" onclick="document.getElementById(\'kindPopover\').hidePopover()" aria-label="关闭收支筛选">×</button></div><div id="kindChoices"></div></div>');
 document.querySelector('.vehicle-entries').closest('section').querySelector('.toolbar').insertAdjacentHTML('beforeend','<button class="project-header-button mobile-project-filter" onclick="openKindFilter(this)" aria-haspopup="dialog" aria-expanded="false" aria-controls="kindPopover">收支 ▾</button>');
 $('kindPopover').addEventListener('toggle',e=>document.querySelectorAll('[aria-controls="kindPopover"]').forEach(b=>b.setAttribute('aria-expanded',String(e.newState==='open'))));renderKindFilters();
}
function renderKindFilters(){if(!$('kindChoices'))return;const all=vehicleKindSelection===null;$('kindChoices').innerHTML=`<button class="project-all ${all?'selected':''}" aria-pressed="${all}" onclick="toggleAllKinds()">全部收支</button>`+['收入','支出'].map(kind=>`<label class="project-chip"><input type="checkbox" value="${kind}" ${all||vehicleKindSelection.has(kind)?'checked':''} onchange="toggleKind(this)"><span class="${kind==='收入'?'income':'expense'}">${kind}</span></label>`).join('');installFilterSort($('kindChoices'),'kind');updateLedgerFilterControls($('kindChoices'),'收支',vehicleKindSelection,2)}
function toggleAllKinds(){vehicleKindSelection=vehicleKindSelection===null?new Set():null;renderKindFilters();renderVehicleEntries()}
function toggleKind(input){if(vehicleKindSelection===null)vehicleKindSelection=new Set(['收入','支出']);if(input.checked)vehicleKindSelection.add(input.value);else vehicleKindSelection.delete(input.value);if(vehicleKindSelection.size===2)vehicleKindSelection=null;
 if(updateUnmatchedOption(input,'收支',vehicleKindSelection,2))return;
 renderKindFilters();renderVehicleEntries()}
function openKindFilter(button){const panel=$('kindPopover');if(panel.matches(':popover-open')){panel.hidePopover();return}panel.showPopover();renderKindFilters();const r=button.getBoundingClientRect();panel.style.left=Math.max(12,Math.min(r.left,innerWidth-panel.offsetWidth-12))+'px';panel.style.top=Math.max(12,Math.min(r.bottom+8,innerHeight-panel.offsetHeight-12))+'px'}

let calendarTarget=null,calendarYear=0,calendarMonth=0;
function installLedgerCalendar(){
 document.getElementById('ledgerCalendar')?.remove();
 document.body.insertAdjacentHTML('beforeend','<div id="ledgerCalendar" popover role="dialog" aria-label="选择日期"><div class="calendar-head"><div class="calendar-nav"><button type="button" class="text-button" onclick="changeCalendarMonth(-12)" aria-label="上一年" title="上一年">«</button><button type="button" class="text-button" onclick="changeCalendarMonth(-1)" aria-label="上个月" title="上个月">‹</button></div><strong id="calendarMonthTitle"></strong><div class="calendar-nav"><button type="button" class="text-button" onclick="changeCalendarMonth(1)" aria-label="下个月" title="下个月">›</button><button type="button" class="text-button" onclick="changeCalendarMonth(12)" aria-label="下一年" title="下一年">»</button></div></div><div class="calendar-week">'+['日','一','二','三','四','五','六'].map(d=>'<span>'+d+'</span>').join('')+'</div><div id="calendarDays" class="calendar-days"></div><div class="calendar-legend"><span><i class="ledger-dot income-dot"></i>收入</span><span><i class="ledger-dot expense-dot"></i>支出</span></div><div class="calendar-footer"><button class="text-button" onclick="chooseCalendarDay(\'\')">清除</button><button class="text-button" onclick="calendarToday()">今天</button></div></div>');
 for(let id of ['start','end'])bindCalendarInput($(id));
 $('ledgerCalendar').addEventListener('toggle',e=>{if(calendarTarget)$(calendarTarget)?.setAttribute('aria-expanded',String(e.newState==='open'))});
}
function bindCalendarInput(input){
 if(!input)return;
 input.type='text';input.readOnly=true;input.placeholder='年 / 月 / 日';input.setAttribute('aria-haspopup','dialog');input.setAttribute('aria-controls','ledgerCalendar');input.setAttribute('aria-expanded','false');
 input.onclick=()=>openLedgerCalendar(input.id);
 input.onkeydown=e=>{if(e.key==='Enter'||e.key===' '||e.key==='ArrowDown'){e.preventDefault();openLedgerCalendar(input.id)}};
}
function bindEntryCalendar(){const input=$('form').elements.date;if(input){input.id='entryDate';bindCalendarInput(input)}}
function openLedgerCalendar(id){
 const panel=$('ledgerCalendar'),input=$(id);
 panel.hidePopover();if(calendarTarget)$(calendarTarget)?.setAttribute('aria-expanded','false');
 // Popovers must belong to the modal dialog to remain interactive above its backdrop.
 (input.closest('dialog')||document.body).append(panel);
 calendarTarget=id;let records=ledgerScope().sort((a,b)=>b.date.localeCompare(a.date));let date=input.value||records[0]?.date;let today=new Date();calendarYear=date?Number(date.slice(0,4)):today.getFullYear();calendarMonth=date?Number(date.slice(5,7))-1:today.getMonth();renderLedgerCalendar();panel.showPopover();let r=input.getBoundingClientRect();panel.style.left=Math.max(12,Math.min(r.left,innerWidth-panel.offsetWidth-12))+'px';panel.style.top=Math.max(12,Math.min(r.bottom+6,innerHeight-panel.offsetHeight-12))+'px';input.setAttribute('aria-expanded','true');
}
function renderLedgerCalendar(){
 $('calendarMonthTitle').textContent=`${calendarYear}年${calendarMonth+1}月`;
 const first=new Date(calendarYear,calendarMonth,1),offset=first.getDay();const count=new Date(calendarYear,calendarMonth+1,0).getDate();const cells=Math.ceil((offset+count)/7)*7;
 const marks=new Map();ledgerScope().forEach(e=>{if(!marks.has(e.date))marks.set(e.date,new Set());marks.get(e.date).add(e.kind)});
 const today=new Date(),todayStr=[today.getFullYear(),String(today.getMonth()+1).padStart(2,'0'),String(today.getDate()).padStart(2,'0')].join('-');
 $('calendarDays').innerHTML=Array.from({length:cells},(_,i)=>{let d=new Date(calendarYear,calendarMonth,i-offset+1);let date=[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');let kinds=marks.get(date)||new Set(),selected=$(calendarTarget).value===date;return `<button type="button" class="calendar-day ${d.getMonth()!==calendarMonth?'outside':''} ${selected?'selected':''} ${date===todayStr?'today':''}" aria-label="${date}${kinds.has('收入')?'，有收入':''}${kinds.has('支出')?'，有支出':''}" aria-pressed="${selected}" onclick="chooseCalendarDay('${date}')"><span>${d.getDate()}</span><span class="day-dots">${kinds.has('收入')?'<i class="ledger-dot income-dot"></i>':''}${kinds.has('支出')?'<i class="ledger-dot expense-dot"></i>':''}</span></button>`}).join('');
}
function changeCalendarMonth(delta){const date=new Date(calendarYear,calendarMonth+delta,1);calendarYear=date.getFullYear();calendarMonth=date.getMonth();renderLedgerCalendar()}
function chooseCalendarDay(date){const input=$(calendarTarget);input.value=date;$('ledgerCalendar').hidePopover();input.setAttribute('aria-expanded','false');if(input.form){input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}))}else if(page==='/'||page==='/cars')render();else renderVehicleEntries();input.focus()}
function calendarToday(){let d=new Date();chooseCalendarDay([d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-'))}

function isInvoiced(entry){return Number(entry.invoiced)===1}
function routeValue(entry,side){
 if(side==='invoiced')return isInvoiced(entry)?'是':'否';
 if(side==='note'||side==='party')return entry[side]||'';
 return entry[side+'_address']||'';
}
function activeLedgerFilterKeys(){return page==='/entries'?allLedgerFilterKeys:singleVehicleFilterKeys}
function routeMatches(entry,ignoredKey){
 return activeLedgerFilterKeys().every(key=>key===ignoredKey||vehicleRouteSelection[key]===null||vehicleRouteSelection[key].has(routeValue(entry,key)));
}
function vehicleRouteChoices(side){
 if(side==='invoiced')return ['是','否'];
 return [...new Set(ledgerScope().map(e=>routeValue(e,side)))].sort((a,b)=>a.localeCompare(b,'zh-CN'));
}
function installRouteHeaderFilters(){
 const button=(side,mobile=false)=>`<button type="button" class="project-header-button ${mobile?'mobile-project-filter':''}" onclick="openRouteFilter(this,'${side}')" aria-haspopup="dialog" aria-expanded="false" aria-controls="${side}RoutePopover">${ledgerFilterTitles[side]} ▾</button>`;
 const table=document.querySelector('.vehicle-entries');
 const routeHeader=table.querySelector('th[data-column="route"]');
 routeHeader.innerHTML=button('start')+' <span aria-hidden="true">→</span> '+button('end');
 for(const side of activeLedgerFilterKeys()){
  const title=ledgerFilterTitles[side];
  if(side!=='start'&&side!=='end'){
   const header=table.querySelector(`th[data-column="${side}"]`);
   if(side==='invoiced'||side==='note')header.dataset.label=title;
   header.innerHTML=button(side);
  }
  const search=side==='invoiced'?'':`<label class="help">搜索已记录的${title}<input id="${side}RouteSearch" placeholder="输入${title}关键词" oninput="renderRouteFilters('${side}')"></label>`;
  $('subtotal').insertAdjacentHTML('beforebegin',`<div id="${side}RoutePopover" popover role="dialog" aria-label="${title}筛选" class="route-filter-popover"><div class="filter-popover-head"><strong>筛选${title}</strong><button class="text-button" onclick="document.getElementById('${side}RoutePopover').hidePopover()" aria-label="关闭${title}筛选">×</button></div>${search}<div id="${side}RouteChoices" class="route-filter-choices"></div></div>`);
  table.closest('section').querySelector('.toolbar').insertAdjacentHTML('beforeend',button(side,true));
  $(side+'RoutePopover').addEventListener('toggle',e=>document.querySelectorAll(`[aria-controls="${side}RoutePopover"]`).forEach(b=>b.setAttribute('aria-expanded',String(e.newState==='open'))));
  renderRouteFilters(side);
 }
}
function renderRouteFilters(side){
 const box=$(side+'RouteChoices');
 if(!box)return;
 const selected=vehicleRouteSelection[side],all=selected===null,title=ledgerFilterTitles[side];
 const blank=side==='note'?'（空白）':'无';
 const matchText=createTextMatcher($(side+'RouteSearch')?.value||'');
 const values=vehicleRouteChoices(side);
 const choices=values.filter(value=>matchText(value||blank));
 box.innerHTML=`<button class="project-all ${all?'selected':''}" aria-pressed="${all}" onclick="toggleAllRoutes('${side}')">全部${title}</button>`+
  choices.map(value=>`<label class="project-chip"><input type="checkbox" value="${esc(value)}" ${all||selected.has(value)?'checked':''} onchange="toggleRoute('${side}',this)"><span>${esc(value||blank)}</span></label>`).join('')+
  (!choices.length?`<p class="help">没有匹配的${title}</p>`:'');
 installFilterSort(box,side);
 updateLedgerFilterControls(box,title,selected,values.length);
}
function toggleAllRoutes(side){vehicleRouteSelection[side]=vehicleRouteSelection[side]===null?new Set():null;renderRouteFilters(side);renderVehicleEntries()}
function toggleRoute(side,input){
 const choices=vehicleRouteChoices(side);
 const previous=vehicleRouteSelection[side];
 const selected=new Set(previous===null?choices:choices.filter(value=>previous.has(value)));
 if(input.checked)selected.add(input.value);
 else selected.delete(input.value);
 vehicleRouteSelection[side]=selected.size===choices.length?null:selected;
 if(updateUnmatchedOption(input,ledgerFilterTitles[side],vehicleRouteSelection[side],choices.length))return;
 renderRouteFilters(side);
 renderVehicleEntries();
}
function openRouteFilter(button,side){const panel=$(side+'RoutePopover');if(panel.matches(':popover-open')){panel.hidePopover();return}panel.showPopover();renderRouteFilters(side);const r=button.getBoundingClientRect();panel.style.left=Math.max(12,Math.min(r.left,innerWidth-panel.offsetWidth-12))+'px';panel.style.top=Math.max(12,Math.min(r.bottom+8,innerHeight-panel.offsetHeight-12))+'px'}

function renderVehiclePagination(total,pages){
 let panel=$('vehiclePagination');if(!panel){document.querySelector('.vehicle-entries').closest('.scroll').insertAdjacentHTML('afterend','<nav id="vehiclePagination" class="ledger-pagination" aria-label="收支明细分页"></nav>');panel=$('vehiclePagination')}
 const start=total?(vehiclePage-1)*vehiclePageSize+1:0,end=Math.min(total,vehiclePage*vehiclePageSize);
 panel.innerHTML=`<span class="muted">共 ${total} 条 · 当前 ${start}–${end} 条</span><label>每页 <select aria-label="每页条数" onchange="changeVehiclePageSize(this.value)">${ledgerPageSizes.map(n=>`<option value="${n}" ${n===vehiclePageSize?'selected':''}>${n} 条</option>`).join('')}</select></label><div class="pagination-buttons"><button class="secondary" onclick="goVehiclePage(1)" ${vehiclePage===1?'disabled':''}>首页</button><button class="secondary" onclick="goVehiclePage(${vehiclePage-1})" ${vehiclePage===1?'disabled':''}>上一页</button><span aria-live="polite">${vehiclePage} / ${pages}</span><button class="secondary" onclick="goVehiclePage(${vehiclePage+1})" ${vehiclePage===pages?'disabled':''}>下一页</button><button class="secondary" onclick="goVehiclePage(${pages})" ${vehiclePage===pages?'disabled':''}>末页</button></div>`;
}
function goVehiclePage(page){vehiclePage=Math.max(1,Math.min(page,Math.max(1,Math.ceil(currentVehicleRows.length/vehiclePageSize))));renderVehicleEntries(true)}
function changeVehiclePageSize(size){vehiclePageSize=ledgerPageSizes.includes(Number(size))?Number(size):20;renderVehicleEntries()}
function ledgerScope(){return detailId===null?data.entries:data.entries.filter(e=>e.car_id===detailId)}
function renderAllLedger(keepPage=false){
 const from=$('start')?.value||'',to=$('end')?.value||'',carId=$('filter')?.value||'';
 const main=document.querySelector('main');
 if(!document.querySelector('.vehicle-entries')){
 const title=$('ledger-section').querySelector('.toolbar h2');
 title.insertAdjacentHTML('afterend','<input id="ledgerSearch" type="search" aria-label="搜索收支明细" placeholder="搜索车牌、司机或账目">');
 $('ledgerSearch').addEventListener('input',()=>renderVehicleEntries());
 const table=$('entries').closest('table');table.classList.add('vehicle-entries','all-ledger-table');
 table.querySelector('thead tr').innerHTML=ledgerHeaders(true);
 $('entries').id='vehicleEntries';
 $('filter').hidden=true;
 $('start').setAttribute('onchange','renderVehicleEntries()');$('end').setAttribute('onchange','renderVehicleEntries()');
 document.querySelector('a[href="/api/export"]')?.remove();
 installLedgerCalendar();installProjectHeaderFilter();installKindHeaderFilter();installRouteHeaderFilters();renderProjectFilters();
 installLedgerVehicleFilter();
 applyLedgerColumnLayout=installLedgerColumnSettings(table);
 }
 $('filter').innerHTML='<option value="">全部车辆</option>'+options();$('filter').value=carId;$('start').value=from;$('end').value=to;
 const income=sum(data.entries,'收入'),expense=sum(data.entries,'支出');
 $('stats').innerHTML=[['车辆总数',data.cars.length+' 台'],['累计收入','¥ '+money(income)],['累计支出','¥ '+money(expense)],['收支差额','¥ '+money(income-expense)]].map(([title,value])=>`<div class="stat"><span class="muted">${title}</span><strong>${value}</strong></div>`).join('');
 renderVehicleEntries(keepPage);colorBalances();
}

function ledgerVehicleChoices(){if(page==='/'||page==='/cars')return data.cars;const ids=new Set(data.entries.map(e=>e.car_id));return data.cars.filter(c=>ids.has(c.id))}
function installLedgerVehicleFilter(){
 if($('ledgerVehiclePopover'))return;
 document.querySelector(page==='/entries'?'.all-ledger-table th[data-column="vehicle"]':'table:has(#cars) th:first-child').innerHTML='<button class="project-header-button" onclick="openLedgerVehicleFilter(this)" aria-haspopup="dialog" aria-expanded="false" aria-controls="ledgerVehiclePopover">车辆 ▾</button>';
 (page==='/entries'?$('subtotal'):$('vehicle-list')).insertAdjacentHTML(page==='/entries'?'beforebegin':'beforeend','<div id="ledgerVehiclePopover" class="route-filter-popover" popover role="dialog" aria-label="车辆筛选"><div class="filter-popover-head"><strong>筛选车辆</strong><button class="text-button" onclick="document.getElementById(\'ledgerVehiclePopover\').hidePopover()" aria-label="关闭车辆筛选">×</button></div><label class="help">搜索车牌<input id="ledgerVehicleSearch" placeholder="输入车牌关键词" oninput="renderLedgerVehicleFilter()"></label><div id="ledgerVehicleChoices" class="route-filter-choices"></div></div>');
 document.querySelector(page==='/entries'?'#ledger-section .toolbar':'#vehicle-list .toolbar').insertAdjacentHTML('beforeend','<button class="project-header-button mobile-project-filter" onclick="openLedgerVehicleFilter(this)" aria-haspopup="dialog" aria-expanded="false" aria-controls="ledgerVehiclePopover">车辆 ▾</button>');
 $('ledgerVehiclePopover').addEventListener('toggle',e=>document.querySelectorAll('[aria-controls="ledgerVehiclePopover"]').forEach(b=>b.setAttribute('aria-expanded',String(e.newState==='open'))));renderLedgerVehicleFilter();
}
function renderLedgerVehicleFilter(){if(!$('ledgerVehicleChoices'))return;const all=ledgerVehicleSelection===null,matchText=createTextMatcher($('ledgerVehicleSearch').value);const vehicles=ledgerVehicleChoices(),cars=vehicles.filter(c=>matchText(vehicleLabel(c)));$('ledgerVehicleChoices').innerHTML=`<button class="project-all ${all?'selected':''}" aria-pressed="${all}" onclick="toggleAllLedgerVehicles()">全部车辆</button>`+cars.map(c=>`<label class="project-chip"><input type="checkbox" value="${c.id}" ${all||ledgerVehicleSelection.has(String(c.id))?'checked':''} onchange="toggleLedgerVehicle(this)"><span>${esc(vehicleLabel(c))}</span></label>`).join('')+(!cars.length?'<p class="help">没有匹配车辆</p>':'');installFilterSort($('ledgerVehicleChoices'),page==='/entries'?'vehicle':null);if(page==='/entries'){
  updateLedgerFilterControls($('ledgerVehicleChoices'),'车辆',ledgerVehicleSelection,vehicles.length);
  return;
 }
 document.querySelectorAll('[aria-controls="ledgerVehiclePopover"]').forEach(b=>{const title='车牌';b.textContent=all?title+' ▾':`${title}（${ledgerVehicleSelection.size}） ▾`;b.classList.toggle('is-filtered',!all)})}
function toggleAllLedgerVehicles(){ledgerVehicleSelection=ledgerVehicleSelection===null?new Set():null;renderLedgerVehicleFilter();if(page==='/entries')renderVehicleEntries();else render()}
function toggleLedgerVehicle(input){
 const vehicles=ledgerVehicleChoices();
 const selected=ledgerVehicleSelection??new Set(vehicles.map(car=>String(car.id)));
 if(input.checked)selected.add(input.value);
 else selected.delete(input.value);
 ledgerVehicleSelection=selected.size===vehicles.length?null:selected;
 if(updateUnmatchedOption(input,'车辆',ledgerVehicleSelection,vehicles.length))return;
 renderLedgerVehicleFilter();
 if(page==='/entries')renderVehicleEntries();else render();
}
function openLedgerVehicleFilter(button){const panel=$('ledgerVehiclePopover');if(panel.matches(':popover-open')){panel.hidePopover();return}panel.showPopover();renderLedgerVehicleFilter();let r=button.getBoundingClientRect();panel.style.left=Math.max(12,Math.min(r.left,innerWidth-panel.offsetWidth-12))+'px';panel.style.top=Math.max(12,Math.min(r.bottom+8,innerHeight-panel.offsetHeight-12))+'px'}

function vehicleDriverChoices(){return [{id:'unassigned',name:'未分配司机'},...(data.drivers||[]).map(driver=>({id:String(driver.id),name:driver.name,phone:driver.phone}))]}
function installVehicleDriverFilter(){
 document.querySelector('table:has(#cars) th:nth-child(2)').innerHTML='<button class="project-header-button" onclick="openVehicleDriverFilter(this)" aria-haspopup="dialog" aria-expanded="false" aria-controls="vehicleDriverPopover">司机 ▾</button>';
 $('vehicle-list').insertAdjacentHTML('beforeend','<div id="vehicleDriverPopover" class="route-filter-popover" popover role="dialog" aria-label="司机筛选"><div class="filter-popover-head"><strong>筛选司机</strong><button class="text-button" onclick="document.getElementById(\'vehicleDriverPopover\').hidePopover()" aria-label="关闭司机筛选">×</button></div><label class="help">搜索司机<input id="vehicleDriverSearch" placeholder="输入姓名或手机" oninput="renderVehicleDriverFilter()"></label><div id="vehicleDriverChoices" class="route-filter-choices"></div></div>');
 $('vehicle-list').querySelector('.toolbar').insertAdjacentHTML('beforeend','<button class="project-header-button mobile-project-filter" onclick="openVehicleDriverFilter(this)" aria-haspopup="dialog" aria-expanded="false" aria-controls="vehicleDriverPopover">司机 ▾</button>');
 $('vehicleDriverPopover').addEventListener('toggle',event=>document.querySelectorAll('[aria-controls="vehicleDriverPopover"]').forEach(button=>button.setAttribute('aria-expanded',String(event.newState==='open'))));
}
function renderVehicleDriverFilter(){
 if(!$('vehicleDriverChoices'))return;
 const all=vehicleDriverSelection===null,matchText=createTextMatcher($('vehicleDriverSearch').value);
 const choices=vehicleDriverChoices().filter(driver=>matchText([driver.name,driver.phone].join(' '),[driver.name]));
 $('vehicleDriverChoices').innerHTML=`<button class="project-all ${all?'selected':''}" aria-pressed="${all}" onclick="toggleAllVehicleDrivers()">全部司机</button>`+choices.map(driver=>`<label class="project-chip"><input type="checkbox" value="${driver.id}" ${all||vehicleDriverSelection.has(driver.id)?'checked':''} onchange="toggleVehicleDriver(this)"><span>${esc(driver.name)}${driver.phone?'<small>'+esc(driver.phone)+'</small>':''}</span></label>`).join('')+(!choices.length?'<p class="help">没有匹配司机</p>':'');
 installFilterSort($('vehicleDriverChoices'));
 document.querySelectorAll('[aria-controls="vehicleDriverPopover"]').forEach(button=>{button.textContent=all?'司机 ▾':`司机（${vehicleDriverSelection.size}） ▾`;button.classList.toggle('is-filtered',!all)});
}
function toggleAllVehicleDrivers(){vehicleDriverSelection=vehicleDriverSelection===null?new Set():null;render()}
function toggleVehicleDriver(input){
 const selected=vehicleDriverSelection===null?new Set(vehicleDriverChoices().map(driver=>driver.id)):vehicleDriverSelection;
 if(input.checked)selected.add(input.value);else selected.delete(input.value);
 vehicleDriverSelection=selected.size===vehicleDriverChoices().length?null:selected;render();
}
function openVehicleDriverFilter(button){
 const panel=$('vehicleDriverPopover');if(panel.matches(':popover-open')){panel.hidePopover();return}panel.showPopover();
 const rect=button.getBoundingClientRect();panel.style.left=Math.max(12,Math.min(rect.left,innerWidth-panel.offsetWidth-12))+'px';panel.style.top=Math.max(12,Math.min(rect.bottom+8,innerHeight-panel.offsetHeight-12))+'px';
}

function vehicleOverviewEntries(){if(page!=='/'&&page!=='/cars')return data.entries;const from=$('start')?.value||'',to=$('end')?.value||'';return data.entries.filter(e=>(!from||e.date>=from)&&(!to||e.date<=to))}
function installVehicleOverviewDates(){if(page!=='/'&&page!=='/cars')return;let toolbar=$('vehicle-list').querySelector('.toolbar');let controls=document.createElement('div');controls.className='vehicle-date-controls';toolbar.append(controls);for(const id of ['start','end']){const input=$(id);input.setAttribute('onchange','render()');controls.append(input);if(id==='start'){let separator=document.createElement('span');separator.textContent='至';controls.append(separator)}}controls.insertAdjacentHTML('beforeend','<button type="button" class="text-button" onclick="clearFilters()">清空筛选</button>');installLedgerCalendar();toolbar.insertAdjacentHTML('afterend','<p id="vehicleOverviewSubtotal" role="status"></p>')}
const overviewDateRender=render;render=function(){overviewDateRender();if(page==='/'||page==='/cars'){const from=$('start').value,to=$('end').value;const active=!!(from||to);const cards=document.querySelectorAll('#stats .stat .muted');if(active){cards[1].textContent='期间收入';cards[2].textContent='期间支出'}}}

function vehicleOverviewFilteredRows(){const matchText=createTextMatcher($('search').value),ids=new Set(data.cars.filter(c=>(ledgerVehicleSelection===null||ledgerVehicleSelection.has(String(c.id)))&&carMatches(c,matchText)).map(c=>c.id));return {cars:ids.size,rows:vehicleOverviewEntries().filter(e=>ids.has(e.car_id))}}
function renderVehicleOverviewTotals(){if(page!=='/'&&page!=='/cars')return;const {cars,rows}=vehicleOverviewFilteredRows(),income=sum(rows,'收入'),expense=sum(rows,'支出'),balance=income-expense;const from=$('start').value,to=$('end').value;
 $('vehicleOverviewSubtotal').textContent=from&&to&&from>to
  ?'开始日期不能晚于结束日期，请调整日期。'
  :`当前筛选 ${rows.length} 笔 · 收入 ¥${money(income)} · 支出 ¥${money(expense)} · 差额 ¥${money(balance)}`;
 let footer=$('vehicleOverviewTotals');if(!footer){$('vehicle-list').insertAdjacentHTML('beforeend','<div id="vehicleOverviewTotals" class="ledger-totals" aria-live="polite"></div>');footer=$('vehicleOverviewTotals')}footer.innerHTML=`<div class="totals-label">当前车辆合计<small>${cars} 辆 · ${rows.length} 笔</small></div><div><span>收入</span><strong class="income">+¥${money(income)}</strong></div><div><span>支出</span><strong class="expense">−¥${money(expense)}</strong></div><div><span>差额</span><strong class="${balance>0?'income':balance<0?'expense':'muted'}">${balance>0?'+':balance<0?'−':''}¥${money(Math.abs(balance))}</strong></div>${isDesktop?'<button type="button" onclick="exportVehicleOverview()">导出当前明细</button>':''}`}
async function exportVehicleOverview(){currentVehicleRows=vehicleOverviewFilteredRows().rows;await exportVehicleRows()}
const renderWithOverviewTotals=render;render=function(){renderWithOverviewTotals();renderVehicleOverviewTotals();renderVehicleDriverFilter()};


let overviewAmountSort=null,overviewAmountAscending=false;
function toggleOverviewAmountSort(column){filterTableSort=null;if(overviewAmountSort===column)overviewAmountAscending=!overviewAmountAscending;else{overviewAmountSort=column;overviewAmountAscending=false}render()}
function sortVehicleOverview(){if(page!=='/'&&page!=='/cars')return;const headers=document.querySelectorAll('table:has(#cars) th');for(const [column,title] of [[3,'收入'],[4,'支出'],[5,'收支差额']]){const active=overviewAmountSort===column;headers[column].setAttribute('aria-sort',active?(overviewAmountAscending?'ascending':'descending'):'none');headers[column].innerHTML=`<button type="button" class="project-header-button ${active?'is-filtered':''}" onclick="toggleOverviewAmountSort(${column})" aria-label="${title}排序${active?(overviewAmountAscending?'，当前从低到高':'，当前从高到低'):''}">${title} ${active?(overviewAmountAscending?'↑':'↓'):'↕'}</button>`}showFilterTableSort();
 const rows=[...$('cars').rows].filter(row=>row.cells.length===7);
 if(filterTableSort){
  const column=filterTableSort.panel==='vehicleDriverPopover'?1:0;
  const direction=filterTableSort.descending?-1:1;
  rows.sort((a,b)=>direction*compareFilterLabels(a.cells[column].textContent,b.cells[column].textContent));
  $('cars').append(...rows);
  return;
 }
 if(overviewAmountSort===null)return;const value=row=>{let number=Number(row.cells[overviewAmountSort].textContent.replace(/,/g,'').replace('−','-'));return overviewAmountSort===4?Math.abs(number):number};rows.sort((a,b)=>(overviewAmountAscending?value(a)-value(b):value(b)-value(a))||a.cells[0].textContent.localeCompare(b.cells[0].textContent,'zh-CN'));rows.forEach(row=>$('cars').append(row))}
const overviewSortedRender=render;render=function(){overviewSortedRender();sortVehicleOverview()};


async function deleteEditedRecord(){
 const context=deletionContext,button=$('deleteRecord'),save=$('save');
 if(!context||save.disabled||!$('modal').open)return;
 if(context.resource==='cars'&&data.entries.some(entry=>entry.car_id===context.id)){$('error').textContent='该车辆有收支记录，请先逐笔删除收支记录后再删除车辆。';return}
 save.disabled=true;button.disabled=true;
 try{
  if(!await confirmDialog(context.message))return;
  clearErrors();button.textContent='删除中…';
  const response=await service.request('/api/'+context.resource+'/delete',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:context.id})});
  const result=await response.json();if(!response.ok)throw Error(result.error||'删除失败，请重试');
  $('modal').close();deletionContext=null;await load();notify('已删除');
  const focus=returnFocus?.isConnected?returnFocus:document.querySelector('main button,main input');focus?.focus();
 }catch(error){$('error').textContent=error.message||'删除失败，请重试';}
 finally{save.disabled=false;button.disabled=false;button.textContent='删除';}
}
function editLedgerEntry(id){const entry=data.entries.find(e=>e.id===id);if(!entry)return;entryForm(entry.car_id);deletionContext={resource:'entries',id:entry.id,message:`确定删除这笔收支记录？\n${vehicleLabel(data.cars.find(car=>car.id===entry.car_id))} · ${entry.date} · ${entry.kind} · ${entry.category} · ¥${money(entry.cents)}\n确认后删除此记录。`};$('deleteRecord').hidden=false;$('title').textContent='编辑收支记录';const f=$('form').elements;$('fields').insertAdjacentHTML('beforeend',`<input type="hidden" name="id" value="${entry.id}">`);f.car_id.value=entry.car_id;f.date.value=entry.date;setKind(entry.kind);if(![...f.category.options].some(o=>o.value===entry.category)){const option=document.createElement('option');option.value=entry.category;option.textContent=entry.category+'（历史项目）';f.category.append(option)}f.category.value=entry.category;f.amount.value=(entry.cents/100).toFixed(2);f.party.value=entry.party||'';f.brand.value=entry.brand||'';f.invoiced.value=isInvoiced(entry)?'1':'0';f.note.value=entry.note||'';for(const side of ['start','end']){const addressId=entry[side+'_address_id'];let address=data.addresses.find(a=>a.id===addressId);f[side+'_address'].value=address?addressLabel(address):'';f[side+'_address_detail'].value=entry[side+'_address_detail']||''}syncRoute();initialForm=formState()}
let storageBusy=false,refreshLanSettings,lanTimer;
function closeSiteSettings(){if(!storageBusy)$('settingsModal').close()}
function closeAccount(){const modal=$('accountModal');if(modal.open)modal.close()}
$('accountModal').addEventListener('close',()=>{
 $('accountForm').replaceChildren();
 if(!$('modal').open&&!$('regionModal').open)$('accountButton').focus();
});
async function openSiteSettings(){
 if(!isDesktop)return;
 $('settingsMessage').textContent='正在读取设置…';
 $('settingsModal').showModal();
 refreshLanSettings??=createLanSettings($('settingsModal').querySelector('.modal-body'),service);
 const lanReady=refreshLanSettings(isAdmin);
 lanTimer??=setInterval(()=>{
  if($('settingsModal').open)return refreshLanSettings(isAdmin,{quiet:true});
 },5000);
 try{
  const r=await service.request('/api/settings');if(!r.ok)throw Error();
  const settings=await r.json();
  $('settingsDbPath').value=settings.database_path;
  $('settingsBackupPath').value=settings.backup_path;
  $('settingsDefaultPath').textContent='默认路径：'+settings.default_path;
  $('settingsMessage').textContent='';
 }catch{$('settingsMessage').textContent='读取设置失败，请关闭后重试。'}
 await lanReady;
}
function setStorageBusy(busy){storageBusy=busy;$('downloadBackup').disabled=busy;$('restoreBackup').disabled=busy}
async function downloadLedgerBackup(){await nativeStorage('backup_ledger')}
async function restoreLedgerBackup(){if(!await confirmDialog('还原将替换当前车辆、账目、类型和常用地区。系统会先校验文件，并备份当前账本。确定继续？'))return;await nativeStorage('restore_ledger')}
async function nativeStorage(command){if(storageBusy)return;const action=command==='restore_ledger'?'还原':'备份';setStorageBusy(true);try{const result=await service.call(command);if(result.cancelled){$('settingsMessage').textContent='已取消';return}const detail=result.path+(result.safety_backup?' · 原账本备份：'+result.safety_backup:'');$('settingsMessage').textContent=action+'成功：'+detail;if(command==='restore_ledger'){vehicleProjectSelection=null;vehicleKindSelection=null;ledgerVehicleSelection=null;vehicleDriverSelection=null;clearLedgerColumnFilters();await load()}await alertDialog(action+'成功：'+detail)}catch(e){const message=String(e);$('settingsMessage').textContent=message;await alertDialog(action+'失败：'+message)}finally{setStorageBusy(false)}}
$('settingsModal').addEventListener('cancel',e=>{if(storageBusy)e.preventDefault()});
$('settingsModal').addEventListener('close',()=>{
 clearInterval(lanTimer);
 lanTimer=undefined;
});

Object.assign(window,{openAddressMerge,openAccount,closeAccount,accountLogout,batchImport:()=>openExcelImport({service,esc,money,notify,load,bindCalendarInput,categories:data.categories}),deleteEditedRecord,customAddressForm,renderCustomAddressRows,renderVehicleDriverFilter,toggleAllVehicleDrivers,toggleVehicleDriver,openVehicleDriverFilter,driverForm,renderDrivers,renderDriverRows,removeDriver,addressForm,addressKey,addressLabel,allVehicleProjects,arrangeWorkspace,calendarToday,carForm,categoryForm,changeCalendarMonth,changeVehiclePageSize,chooseAddress,chooseCalendarDay,clearErrors,clearFilters,closeRegion,closeSiteSettings,collapseRegionTree,colorBalances,confirmRegion,downloadLedgerBackup,editLedgerEntry,entryForm,expandRegionNode,expandRegionNodeData,exportVehicleOverview,exportVehicleRows,field,filterCategories,formState,goVehiclePage,hideSuggestions,inlineAddress,installKindHeaderFilter,installLedgerCalendar,installLedgerVehicleFilter,installProjectHeaderFilter,installRouteHeaderFilters,installVehicleOverviewDates,ledgerScope,ledgerVehicleChoices,load,locateRegion,nativeStorage,notify,openForm,openKindFilter,openLedgerCalendar,openLedgerVehicleFilter,openProjectFilter,openRegion,openRegionTree,openRouteFilter,openSiteSettings,options,refreshAddresses,refreshTables,regionChildData,regionChildren,regionFetch,regionNodeMarkup,removeAddress,removeCategory,render,renderAddressRows,renderAddresses,renderAllLedger,renderCategories,renderKindFilters,renderLedgerCalendar,renderLedgerVehicleFilter,renderProjectFilters,renderRouteFilters,renderVehicleDetail,renderVehicleEntries,renderVehicleOverviewTotals,renderVehiclePagination,renderVehicleTotals,requestClose,restoreEntry,restoreLedgerBackup,routeFields,routeMatches,routeValue,searchRegions,sectionFields,selectRegion,setKind,setStorageBusy,showAddressTab,showFieldError,sortVehicleOverview,suggest,swapRoute,syncCategories,syncRoute,toggleAllKinds,toggleAllLedgerVehicles,toggleAllRoutes,toggleKind,toggleLedgerVehicle,toggleOverviewAmountSort,toggleRoute,toggleVehicleDateSort,toggleVehicleLedgerSort,toggleVehicleProject,updateProjectHeader,updateVehicleDateHeader,vehicleLabel,vehicleOverviewEntries,vehicleOverviewFilteredRows,vehicleProjects,vehicleRouteChoices});
window.frontendDirty=()=>$("modal").open&&(formState()!==initialForm||Boolean(subview));
window.frontendBusy=()=>ledgerBatchBusy||storageBusy||($("refreshAddressMerge")&&$("modal").open?$("refreshAddressMerge").disabled:$("save").disabled);
mountRoute(location.hash);
window.navigateWorkspace=navigateWorkspace;
try{await refreshAccount()}catch(error){console.error('读取账号状态失败',error)}
await load();
