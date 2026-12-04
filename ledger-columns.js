const titles = {
 date: '日期', vehicle: '车辆', kind: '收支', project: '项目', amount: '金额',
 route: '起点 → 终点', party: '往来方', brand: '品牌', invoiced: '已开票', note: '备注'
};
const storageKey = 'ledger.columnLayout.v1';
const defaultLayout = () => Object.keys(titles).map(key => ({key, visible: true}));

export function ledgerHeaders(allVehicles) {
 const keys = allVehicles ? Object.keys(titles) : ['date','kind','project','amount','route','party','brand'];
 return keys.map(key => `<th scope="col" data-column="${key}">${titles[key]}</th>`).join('') +
  '<th scope="col" data-column="actions">操作</th>';
}

function readLayout(view) {
 const defaults = defaultLayout();
 try {
  const stored = JSON.parse(view.localStorage.getItem(storageKey));
  if (!Array.isArray(stored)) return defaults;
  const remaining = new Set(Object.keys(titles));
  const layout = [];
  for (const item of stored) {
   if (typeof item?.visible === 'boolean' && remaining.delete(item.key)) {
    layout.push({key: item.key, visible: item.visible});
   }
  }
  return layout.concat(defaults.filter(item => remaining.has(item.key)));
 } catch {
  return defaults;
 }
}

export function installLedgerColumnSettings(table) {
 const doc = table.ownerDocument, view = doc.defaultView;
 const section = table.closest('section');
 const toolbar = section.querySelector('.toolbar');
 let layout = readLayout(view);

 function applyLayout() {
  const visibleCount = layout.filter(item => item.visible).length + 1;
  for (const row of table.rows) {
   const cells = new Map([...row.cells].map(cell => [cell.dataset.column, cell]));
   const actions = cells.get('actions');
   if (!actions) {
    row.cells[0].colSpan = visibleCount + Number(Boolean(table.tHead.querySelector('.ledger-select')));
    continue;
   }
   let next = actions;
   for (let i = layout.length - 1; i >= 0; i--) {
    const {key, visible} = layout[i], cell = cells.get(key);
    cell.hidden = !visible;
    if (cell.nextElementSibling !== next) row.insertBefore(cell, next);
    next = cell;
   }
   const marker = row.querySelector('.vehicle-row-marker');
   const first = row.querySelector('td:not([hidden])');
   if (marker && marker.parentElement !== first) first.prepend(marker);
  }
 }

 const trigger = 'type="button" aria-haspopup="dialog" aria-controls="ledgerColumnSettings" aria-expanded="false"';
 table.querySelector('th[data-column="actions"]').innerHTML =
  `<button ${trigger} class="project-header-button" title="列设置">操作</button>`;
 toolbar.insertAdjacentHTML('beforeend', `<button ${trigger} class="project-header-button mobile-project-filter">列设置</button>`);
 section.insertAdjacentHTML('beforeend', `<div id="ledgerColumnSettings" popover role="dialog" aria-label="列设置" class="route-filter-popover">
  <div class="filter-popover-head"><strong>列设置</strong><button type="button" class="text-button" aria-label="关闭列设置">×</button></div>
  <div class="column-choices"></div><button type="button" class="text-button column-reset">恢复默认</button></div>`);
 const panel = section.querySelector('#ledgerColumnSettings'), list = panel.querySelector('.column-choices');
 const triggers = [...section.querySelectorAll('[aria-controls="ledgerColumnSettings"]')];
 let opener;

 function drawChoices() {
  list.innerHTML = layout.map(({key, visible}) => `<div class="column-choice" data-key="${key}">
   <span class="column-grip" title="拖动调整顺序" aria-hidden="true">⠿</span>
   <label><input type="checkbox" ${visible ? 'checked' : ''}>${titles[key]}</label></div>`).join('');
 }
 function save() {
  applyLayout();
  try { view.localStorage.setItem(storageKey, JSON.stringify(layout)); } catch { /* Keep the current view usable. */ }
 }
 function move(key, index) {
  const from = layout.findIndex(item => item.key === key);
  if (from === index || index < 0 || index >= layout.length) return;
  layout.splice(index, 0, layout.splice(from, 1)[0]);
  drawChoices();
  save();
 }
 list.onchange = event => {
  const input = event.target, key = input.closest('[data-key]').dataset.key;
  layout.find(item => item.key === key).visible = input.checked;
  save();
 };
 // Pointer capture also supports touch and WebViews that intercept native drag-and-drop.
 let drag;
 function positionGhost(event) {
  const x = event.clientX - drag.offsetX + 10, y = event.clientY - drag.offsetY + 8;
  drag.ghost.style.transform = `translate(${x}px, ${y}px)`;
 }
 function endDrag() {
  if (!drag) return;
  drag.ghost.remove();
  drag.source.classList.remove('drag-source');
  drag.target?.removeAttribute('data-drop-edge');
  drag = null;
 }
 list.onpointerdown = event => {
  if (drag || !event.isPrimary || event.button !== 0 || !event.target.closest('.column-grip')) return;
  const source = event.target.closest('[data-key]'), rect = source.getBoundingClientRect();
  const ghost = source.cloneNode(true);
  ghost.removeAttribute('data-key');
  ghost.classList.add('column-drag-ghost');
  ghost.inert = true;
  ghost.setAttribute('aria-hidden', 'true');
  ghost.style.width = rect.width + 'px';
  panel.append(ghost);
  drag = {id: event.pointerId, source, ghost, offsetX: event.clientX - rect.left, offsetY: event.clientY - rect.top};
  positionGhost(event);
  source.classList.add('drag-source');
  list.setPointerCapture(event.pointerId);
 };
 function targetRow(event) {
  const row = doc.elementFromPoint(event.clientX, event.clientY)?.closest('.column-choice');
  return list.contains(row) ? row : null;
 }
 list.onpointermove = event => {
  if (drag?.id !== event.pointerId) return;
  positionGhost(event);
  const row = targetRow(event);
  if (row === drag.target) return;
  drag.target?.removeAttribute('data-drop-edge');
  drag.target = row;
  if (row && row !== drag.source) {
   const below = row.offsetTop > drag.source.offsetTop;
   row.dataset.dropEdge = below ? 'after' : 'before';
  }
 };
 list.onpointerup = event => {
  if (drag?.id !== event.pointerId) return;
  const row = targetRow(event);
  const key = drag.source.dataset.key;
  endDrag();
  if (row) move(key, layout.findIndex(item => item.key === row.dataset.key));
 };
 list.onpointercancel = list.onlostpointercapture = event => {
  if (drag?.id === event.pointerId) endDrag();
 };
 panel.addEventListener('beforetoggle', event => { if (event.newState === 'closed') endDrag(); });
 panel.querySelector('.column-reset').onclick = () => { layout = defaultLayout(); drawChoices(); save(); };
 panel.querySelector('.filter-popover-head button').onclick = () => { panel.hidePopover(); opener.focus(); };
 for (const button of triggers) button.onclick = () => {
  if (panel.matches(':popover-open')) { panel.hidePopover(); return; }
  opener = button;
  drawChoices();
  panel.showPopover({source: button});
  const rect = button.getBoundingClientRect();
  panel.style.left = Math.max(8, Math.min(rect.right - panel.offsetWidth, view.innerWidth - panel.offsetWidth - 8)) + 'px';
  panel.style.top = Math.max(8, Math.min(rect.bottom + 6, view.innerHeight - panel.offsetHeight - 8)) + 'px';
  panel.querySelector('input').focus({preventScroll: true});
 };
 panel.addEventListener('toggle', event => {
  for (const button of triggers) button.setAttribute('aria-expanded', String(event.newState === 'open'));
 });
 return applyLayout;
}
