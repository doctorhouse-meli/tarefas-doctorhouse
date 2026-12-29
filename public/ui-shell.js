/* Estrutura da interface: cabeçalho, atalhos, tema, visualizações, adição rápida,
   ações em lote e navegação no celular. Os dados continuam passando por app.js. */
const THEME_KEY = 'dhTheme';
const VIEW_MODE_KEY = 'dhEmployeeView';
const THEME_LABELS = { auto: 'Tema: automático', dark: 'Tema: escuro', light: 'Tema: claro' };

function shellStorage(action, key, value) {
  try {
    if (action === 'get') return localStorage.getItem(key);
    if (action === 'set') localStorage.setItem(key, value);
    if (action === 'remove') localStorage.removeItem(key);
  } catch { /* armazenamento indisponível: segue com o padrão */ }
  return null;
}

function currentShellView() {
  if ($('#dashboardView').classList.contains('hidden')) return $('#loginView').classList.contains('hidden') ? 'loading' : 'login';
  return $('#adminView').classList.contains('hidden') ? 'employee' : 'admin';
}

function applyTheme(mode) {
  if (mode === 'dark' || mode === 'light') document.documentElement.dataset.theme = mode;
  else delete document.documentElement.dataset.theme;
  const label = $('#themeToggle span');
  if (label) label.textContent = THEME_LABELS[mode] || THEME_LABELS.auto;
}

function syncShellView() {
  const view = currentShellView();
  document.body.dataset.view = view;
  const settings = $('.pwa-settings');
  const slot = view === 'login' || view === 'loading' ? $('#loginSettingsSlot') : $('#appSettingsSlot');
  if (settings && slot && settings.parentElement !== slot) slot.append(settings);
  if (view === 'admin') {
    const today = new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());
    $('#adminSubtitle').textContent = 'Visão de hoje · ' + today;
  }
  updateMobileNav();
}

function updateMobileNav() {
  const view = document.body.dataset.view;
  const active = view === 'admin' ? 'admin' : employeeViewMode === 'agenda' ? 'agenda' : 'tasks';
  $$('[data-mobile-nav]').forEach(button => {
    const on = button.dataset.mobileNav === active;
    button.classList.toggle('is-active', on);
    if (on) button.setAttribute('aria-current', 'page'); else button.removeAttribute('aria-current');
  });
}

function setEmployeeViewMode(mode) {
  employeeViewMode = ['list', 'board', 'agenda'].includes(mode) ? mode : 'list';
  shellStorage('set', VIEW_MODE_KEY, employeeViewMode);
  $$('[data-employee-view]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.employeeView === employeeViewMode)));
  if (currentUser && currentShellView() === 'employee') renderEmployeeTasks(applyEmployeeTaskFilter(currentEmployeeTasks));
  updateMobileNav();
}

function isTyping(target) {
  return !!target.closest('input, textarea, select, [contenteditable="true"]');
}

function anyModalOpen() {
  return $$('.modal').some(modal => !modal.classList.contains('hidden'));
}

function openNewTask() {
  if (currentShellView() === 'admin') $('[data-open-task-creator]')?.click();
  else $('.new-task-btn')?.click();
}

function handleGlobalSearch(value) {
  if (currentShellView() === 'admin') {
    if (activeAdminTab !== 'tasks') setAdminTab('tasks');
    $('#adminSearch').value = value;
    $('#adminSearch').dispatchEvent(new Event('input'));
  } else {
    $('#taskSearch').value = value;
    $('#taskSearch').dispatchEvent(new Event('input'));
  }
}

function renderQuickAddPreview() {
  const value = $('#quickAddInput').value.trim();
  const preview = $('#quickAddPreview');
  if (!value) { preview.innerHTML = ''; return; }
  const parsed = parseQuickTask(value);
  preview.innerHTML = `<span class="due-chip ${getTaskDueKey(parsed)}">${icon('clock')}${escapeHtml(formatRelativeDue(parsed))}</span>${parsed.prioridade !== 'Media' ? priorityBadge(parsed.prioridade) : ''}`;
}

async function submitQuickAdd(event) {
  event.preventDefault();
  const input = $('#quickAddInput');
  const button = event.currentTarget.querySelector('button[type=submit]');
  const parsed = parseQuickTask(input.value);
  if (!parsed.titulo) { showToast('Escreva o que precisa ser feito.'); input.focus(); return; }
  button.disabled = true;
  try {
    await callServer('createEmployeeTask', { titulo: parsed.titulo, descricao: '', prioridade: parsed.prioridade, dataPrazo: parsed.dataPrazo, horarioPrazo: parsed.horarioPrazo }, currentUser.email);
    input.value = '';
    renderQuickAddPreview();
    showToast('Tarefa criada: ' + parsed.titulo);
    await loadEmployee(false);
  } catch (error) {
    showToast(error.message || 'Não foi possível criar a tarefa.');
  } finally {
    button.disabled = false;
    input.focus();
  }
}

// A gestão conclui pela mesma rota da edição (updateTaskStatus só aceita o responsável).
function completeTaskAsManager(id) {
  const task = (adminData.tasks || []).find(item => item.id === id);
  if (!task) throw new Error('Tarefa não encontrada.');
  if (task.status === 'Concluida') return Promise.resolve();
  return callServer('updateTask', id, {
    workspace: task.workspace, titulo: task.titulo, descricao: task.descricao || '', prioridade: task.prioridade,
    dataPrazo: task.dataPrazo, horarioPrazo: task.horarioPrazo || '', status: 'Concluida',
    atribuidoPara: task.atribuidoPara, autorEmail: currentUser.email,
  });
}

async function runBulk(label, action) {
  const ids = Array.from(adminSelectedTaskIds);
  if (!ids.length) return;
  let failed = 0;
  for (const id of ids) {
    try { await action(id); } catch { failed++; }
  }
  adminSelectedTaskIds.clear();
  const done = ids.length - failed;
  showToast(failed ? `${done} de ${ids.length} ${label}s. Algumas não puderam ser alteradas.` : `${done} ${done === 1 ? 'tarefa ' + label : 'tarefas ' + label + 's'}.`);
  await loadAdmin();
}

function csvCell(value) {
  const text = String(value ?? '');
  return /[";\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
}

function exportVisibleTasks() {
  const rows = [['Título', 'Responsável', 'E-mail', 'Prioridade', 'Prazo', 'Horário', 'Status', 'Concluída em', 'Espaço', 'Enviada por', 'Descrição']]
    .concat(adminVisibleTasks.map(task => [task.titulo, getUserLabelByEmail(task.atribuidoPara), task.atribuidoPara, displayPriority(task.prioridade), task.dataPrazo ? task.dataPrazo.split('-').reverse().join('/') : '', task.horarioPrazo, displayStatus(task.status), task.dataConclusao, task.workspace, taskSenderName(task), task.descricao]));
  const csv = '\ufeff' + rows.map(row => row.map(csvCell).join(';')).join('\r\n');
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  link.download = 'tarefas-' + toDateKey(new Date()) + '.csv';
  document.body.append(link);
  link.click();
  setTimeout(() => { URL.revokeObjectURL(link.href); link.remove(); }, 1000);
}

function initSwipeToComplete() {
  const container = $('#employeeTasks');
  let start = null;
  container.addEventListener('touchstart', event => {
    const row = event.target.closest('.employee-task-row');
    if (!row || event.target.closest('details, a') || event.touches.length !== 1) return;
    start = { row, x: event.touches[0].clientX, y: event.touches[0].clientY, dx: 0, active: false };
  }, { passive: true });
  container.addEventListener('touchmove', event => {
    if (!start) return;
    const dx = event.touches[0].clientX - start.x, dy = event.touches[0].clientY - start.y;
    if (!start.active) {
      if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) { start = null; return; }
      if (dx < 12) return;
      start.active = true;
      start.row.classList.add('is-swiping');
    }
    start.dx = Math.max(0, Math.min(dx, 140));
    start.row.style.setProperty('--swipe', start.dx + 'px');
    start.row.classList.toggle('swipe-ready', start.dx > 90);
  }, { passive: true });
  const finish = () => {
    if (!start) return;
    const { row, dx, active } = start;
    start = null;
    if (!active) return;
    row.classList.remove('is-swiping', 'swipe-ready');
    row.style.removeProperty('--swipe');
    if (dx > 90) row.querySelector('.task-check')?.click();
  };
  container.addEventListener('touchend', finish);
  container.addEventListener('touchcancel', finish);
}

function initUiShell() {
  applyTheme(shellStorage('get', THEME_KEY) || 'auto');
  $('#themeToggle').addEventListener('click', () => {
    const order = ['auto', 'dark', 'light'];
    const next = order[(order.indexOf(shellStorage('get', THEME_KEY) || 'auto') + 1) % order.length];
    if (next === 'auto') shellStorage('remove', THEME_KEY); else shellStorage('set', THEME_KEY, next);
    applyTheme(next);
  });

  const stored = shellStorage('get', VIEW_MODE_KEY);
  employeeViewMode = ['list', 'board', 'agenda'].includes(stored) ? stored : 'list';
  $$('[data-employee-view]').forEach(button => {
    button.setAttribute('aria-pressed', String(button.dataset.employeeView === employeeViewMode));
    button.addEventListener('click', () => setEmployeeViewMode(button.dataset.employeeView));
  });

  const observer = new MutationObserver(syncShellView);
  for (const id of ['dashboardView', 'adminView', 'employeeView', 'loginView']) observer.observe($('#' + id), { attributes: true, attributeFilter: ['class'] });
  syncShellView();

  const count = $('#completionNotificationsCount');
  const markZero = () => { count.dataset.zero = String(!Number(count.textContent)); };
  new MutationObserver(markZero).observe(count, { childList: true, characterData: true, subtree: true });
  markZero();
  $('[data-close-completions]').addEventListener('click', () => $('#completionNotificationsPanel').classList.add('hidden'));

  const search = $('#globalSearch');
  search.addEventListener('input', () => handleGlobalSearch(search.value));
  search.addEventListener('keydown', event => {
    if (event.key === 'Escape') { search.value = ''; handleGlobalSearch(''); search.blur(); document.body.classList.remove('search-open'); }
  });
  $('#clearTaskFilters').addEventListener('click', () => { search.value = ''; });
  $('#mobileSearchBtn').addEventListener('click', () => { document.body.classList.toggle('search-open'); if (document.body.classList.contains('search-open')) search.focus(); });

  document.addEventListener('keydown', event => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
      if (currentShellView() === 'login') return;
      event.preventDefault(); document.body.classList.add('search-open'); search.focus(); search.select(); return;
    }
    if (event.ctrlKey || event.metaKey || event.altKey || isTyping(event.target) || anyModalOpen() || !currentUser) return;
    if (event.key === '/') { event.preventDefault(); search.focus(); }
    else if (event.key.toLowerCase() === 'n') { event.preventDefault(); openNewTask(); }
  });

  // Fecha menus e o painel de conclusões ao clicar fora deles.
  document.addEventListener('click', event => {
    $$('details.user-menu[open], details.pwa-settings[open], details.task-menu[open]').forEach(menu => { if (!menu.contains(event.target)) menu.open = false; });
    const panel = $('#completionNotificationsPanel');
    if (!panel.classList.contains('hidden') && !panel.contains(event.target) && !event.target.closest('#completionNotificationsBtn, .modal, [data-mobile-nav="alerts"]')) panel.classList.add('hidden');
  });
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    $$('details[open]').forEach(menu => { if (!menu.closest('.modal')) menu.open = false; });
    $('#completionNotificationsPanel').classList.add('hidden');
  });

  $('#quickAddForm').addEventListener('submit', submitQuickAdd);
  $('#quickAddInput').addEventListener('input', renderQuickAddPreview);

  $('#sentTasksLink').addEventListener('click', () => {
    const section = $('#sentTasksSection');
    if (section && !$('#employeeRequestsPanel').classList.contains('hidden')) section.scrollIntoView({ behavior: 'smooth', block: 'start' });
    else showToast('Você ainda não enviou tarefas para outras pessoas.');
  });

  $('#selectAllTasks').addEventListener('change', event => {
    if (event.target.checked) adminVisibleTasks.forEach(task => adminSelectedTaskIds.add(task.id));
    else adminSelectedTaskIds.clear();
    renderAdminTasks();
  });
  $('#bulkClear').addEventListener('click', () => { adminSelectedTaskIds.clear(); renderAdminTasks(); });
  $('#bulkComplete').addEventListener('click', () => {
    if (confirm(`Concluir ${adminSelectedTaskIds.size} tarefa(s) selecionada(s)?`)) runBulk('concluída', id => completeTaskAsManager(id));
  });
  $('#bulkDelete').addEventListener('click', () => {
    if (confirm(`Excluir ${adminSelectedTaskIds.size} tarefa(s)? Esta ação não pode ser desfeita.`)) runBulk('excluída', id => callServer('deleteTask', id, currentUser.email));
  });
  $('#exportTasksBtn').addEventListener('click', exportVisibleTasks);

  $('#mobileFab').addEventListener('click', openNewTask);
  $$('[data-mobile-nav]').forEach(button => button.addEventListener('click', async () => {
    const target = button.dataset.mobileNav;
    if (target === 'daily') { $('#openEmployeeTemplatesBtn').click(); return; }
    if (target === 'admin') { await openAdminControl(); window.scrollTo({ top: 0 }); return; }
    if (target === 'alerts') {
      const bell = $('#completionNotificationsBtn');
      if (!bell.classList.contains('hidden')) bell.click();
      else { const settings = $('.pwa-settings'); settings.open = true; }
      return;
    }
    if (currentShellView() === 'admin') await openMyTasks(false);
    if (target === 'tasks') { employeeTaskFilter = 'all'; renderEmployeeSummary(currentEmployeeTasks); setEmployeeViewMode(employeeViewMode === 'agenda' ? 'list' : employeeViewMode); }
    if (target === 'agenda') setEmployeeViewMode('agenda');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }));

  initSwipeToComplete();
}

document.addEventListener('DOMContentLoaded', initUiShell);
