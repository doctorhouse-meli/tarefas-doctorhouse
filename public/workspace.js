/* Workspace presentation. All data operations continue through app.js. */
let taskSearch = '';
let activeAdminTab = 'overview';
let modalReturnFocus = null;
let employeeViewMode = 'list';

function workspaceIcon(key) {
  const paths = {
    all: '<rect x="4" y="4" width="16" height="16" rx="4"/><path d="m8 12 3 3 5-6"/>',
    today: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>',
    overdue: '<circle cx="12" cy="12" r="9"/><path d="M12 7v6m0 3v.1"/>',
    pending: '<rect x="5" y="3" width="14" height="18" rx="3"/><path d="M9 8h6m-6 4h6m-6 4h3"/>',
    doing: '<circle cx="12" cy="12" r="9"/><path d="m10 8 6 4-6 4Z"/>',
    next: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 11h18m-13 4h3m3 0h2"/>',
    done: '<path d="M21 11v1a9 9 0 1 1-5-8M9 11l3 3L22 4"/>'
  };
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[key] || paths.all}</svg>`;
}

function initWorkspaceUI() {
  $('#taskSearch').addEventListener('input', event => {
    taskSearch = event.target.value;
    renderEmployeeTasks(applyEmployeeTaskFilter(currentEmployeeTasks));
  });
  $('#adminSearch').addEventListener('input', renderAdminTasks);
  $('#userSearch').addEventListener('input', renderAdminUsers);
  $$('[data-admin-tab]').forEach(button => button.addEventListener('click', () => setAdminTab(button.dataset.adminTab)));
  $('#clearTaskFilters').addEventListener('click', () => {
    taskSearch = ''; $('#taskSearch').value = ''; employeeTaskFilter = 'all';
    renderEmployeeSummary(currentEmployeeTasks);
    renderEmployeeTasks(applyEmployeeTaskFilter(currentEmployeeTasks));
  });
  const labels = { titulo: 'Título', descricao: 'Descrição', prioridade: 'Prioridade', dataPrazo: 'Prazo', status: 'Status', atribuidoPara: 'Responsável', workspace: 'Espaço', nome: 'Nome', email: 'E-mail', senha: 'Senha', perfil: 'Perfil de acesso', recipientId: 'Responsável', obsConclusao: 'Observação de conclusão (opcional)' };
  $$('.modal input:not([type=hidden]):not([type=checkbox]), .modal textarea, .modal select').forEach((input, index) => {
    if (input.closest('label') || input.closest('.time-select') || input.closest('#commentForm, #checklistForm')) return;
    input.id ||= `field-${index}`;
    const label = document.createElement('label');
    label.className = 'field-label'; label.htmlFor = input.id;
    label.textContent = (labels[input.name] || input.placeholder || 'Campo') + (input.required ? ' *' : '');
    input.before(label); label.append(input);
  });
  $$('.modal').forEach(modal => {
    modal.setAttribute('role', 'dialog'); modal.setAttribute('aria-modal', 'true');
    const heading = modal.querySelector('h2');
    if (heading) { heading.id ||= `${modal.id}-title`; modal.setAttribute('aria-labelledby', heading.id); }
    modal.addEventListener('click', event => { if (event.target === modal && !['taskModal', 'recurrenceEditModal'].includes(modal.id)) closeModals(); });
  });
  document.addEventListener('keydown', event => {
    const modal = $$('.modal').find(item => !item.classList.contains('hidden'));
    if (!modal) return;
    if (event.key === 'Escape' && !['taskModal', 'recurrenceEditModal'].includes(modal.id)) closeModals();
    if (event.key !== 'Tab') return;
    const fields = Array.from(modal.querySelectorAll('button, input, select, textarea, a[href], [tabindex="0"]')).filter(item => !item.disabled && item.getClientRects().length);
    const first = fields[0], last = fields.at(-1);
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
  });
  // Keep asynchronous failures visible, including the existing form handlers.
  window.addEventListener('unhandledrejection', event => { showToast(event.reason?.message || 'Não foi possível salvar. Tente novamente.'); });
  $('#toast').setAttribute('role', 'status');
  setAdminTab('overview');
}

function setAdminTab(tab) {
  activeAdminTab = tab;
  $$('[data-admin-panel]').forEach(panel => panel.classList.toggle('hidden', panel.dataset.adminPanel !== tab));
  $$('[data-admin-tab]').forEach(button => {
    button.classList.toggle('is-active', button.dataset.adminTab === tab);
    button.setAttribute('aria-pressed', String(button.dataset.adminTab === tab));
  });
}

function matchesTaskSearch(task, search) {
  const normalize = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  return normalize([task.titulo, task.descricao, task.workspace, task.atribuidoPara].join(' ')).includes(normalize(search).trim());
}

function taskDescriptionHtml(description) {
  return String(description || '').split(/(https?:\/\/[^\s<>]+)/g).map(part => /^https?:\/\//.test(part)
    ? `<a href="${escapeHtml(part)}" target="_blank" rel="noopener noreferrer">${escapeHtml(part)}</a>`
    : escapeHtml(part)).join('');
}

function renderTaskGroups(tasks) {
  if (!tasks.length) return '<div class="empty-state"><span aria-hidden="true">✓</span><h3>Nenhuma tarefa por aqui</h3><p>Experimente outra lista ou busca, ou adicione uma nova tarefa.</p></div>';
  tasks = sortEmployeeTasks(tasks);
  if (employeeTaskFilter === 'done') return `<div class="task-rows">${tasks.map(renderEmployeeTaskCard).join('')}</div>`;
  return [['doing', 'Em andamento'], ['overdue', 'Atrasadas'], ['today', 'Hoje'], ['next', 'Próximos dias'], ['undated', 'Sem prazo']].map(([key, label]) => {
    const group = tasks.filter(task => {
      if (task.status === 'Em Andamento') return key === 'doing';
      if (key === 'doing') return false;
      return !task.dataPrazo ? key === 'undated' : getTaskDueKey(task) === key;
    });
    return group.length ? `<section class="task-group"><h3 class="group-heading ${key}">${label}<span>${group.length}</span></h3><div class="task-rows">${group.map(renderEmployeeTaskCard).join('')}</div></section>` : '';
  }).join('');
}

function renderTaskBoard(tasks) {
  const columns = [
    ['pending', 'A fazer', sortEmployeeTasks(tasks.filter(task => task.status === 'Pendente'))],
    ['doing', 'Em andamento', sortEmployeeTasks(tasks.filter(task => task.status === 'Em Andamento'))],
    ['done', 'Concluídas', tasks.filter(task => task.status === 'Concluida').sort((a, b) => getCompletedSortValue(b) - getCompletedSortValue(a)).slice(0, 12)],
  ];
  return `<div class="task-board">${columns.map(([key, label, items]) => `<section class="board-column board-${key}"><h3 class="group-heading ${key}">${label}<span>${items.length}</span></h3><div class="task-rows">${items.map(renderEmployeeTaskCard).join('') || '<p class="list-empty">Nada por aqui.</p>'}</div></section>`).join('')}</div>`;
}

// Agenda: atrasadas, os próximos 14 dias (hoje sempre aparece) e o restante.
function renderTaskAgenda(tasks, now = new Date()) {
  if (!tasks.length) return '<div class="empty-state"><span aria-hidden="true">✓</span><h3>Agenda livre</h3><p>Nenhuma tarefa aberta com prazo.</p></div>';
  const today = toDateKey(now);
  const sections = [];
  const overdue = tasks.filter(task => task.dataPrazo && task.dataPrazo < today);
  if (overdue.length) sections.push(['overdue', 'Atrasadas', overdue]);
  for (let offset = 0; offset < 14; offset++) {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
    const key = toDateKey(date);
    const items = tasks.filter(task => task.dataPrazo === key);
    if (!items.length && offset) continue;
    const weekday = new Intl.DateTimeFormat('pt-BR', { weekday: 'long' }).format(date);
    const label = (offset === 0 ? 'Hoje' : offset === 1 ? 'Amanhã' : weekday.charAt(0).toUpperCase() + weekday.slice(1)) + ' · ' + new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit' }).format(date);
    sections.push([offset === 0 ? 'today' : 'next', label, items]);
  }
  const limit = toDateKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 14));
  const later = tasks.filter(task => task.dataPrazo && task.dataPrazo >= limit);
  if (later.length) sections.push(['next', 'Mais adiante', later]);
  const undated = tasks.filter(task => !task.dataPrazo);
  if (undated.length) sections.push(['undated', 'Sem prazo', undated]);
  return `<div class="task-agenda">${sections.map(([key, label, items]) => `<section class="task-group agenda-day"><h3 class="group-heading ${key}">${label}<span>${items.length}</span></h3><div class="task-rows">${items.length ? sortEmployeeTasks(items).map(renderEmployeeTaskCard).join('') : '<p class="list-empty">Nada marcado para hoje.</p>'}</div></section>`).join('')}</div>`;
}

const QUICK_WEEKDAYS = { domingo: 0, segunda: 1, terca: 2, quarta: 3, quinta: 4, sexta: 5, sabado: 6 };
const QUICK_PRIORITIES = { baixa: 'Baixa', media: 'Media', normal: 'Media', alta: 'Alta', urgente: 'Urgente' };

// Interpreta "Ligar fornecedor amanhã 10h !alta" em título, prazo, horário e prioridade.
function parseQuickTask(text, now = new Date()) {
  const plain = value => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  let rest = ` ${String(text || '').trim()} `;
  let date = null, time = '', priority = 'Media';
  const take = (regex, handler) => { rest = rest.replace(regex, (...match) => { handler(...match); return ' '; }); };
  take(/\s!(\p{L}+)(?=\s)/u, (_, word) => { const found = QUICK_PRIORITIES[plain(word)]; if (found) priority = found; });
  take(/\s(?:às|as|a)?\s?(\d{1,2})(?::|h)(\d{2})?h?(?=\s)/iu, (_, h, m) => { if (Number(h) < 24 && Number(m || 0) < 60) time = String(h).padStart(2, '0') + ':' + String(m || '00').padStart(2, '0'); });
  take(/\s(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?(?=\s)/u, (_, d, m, y) => {
    let year = y ? Number(y.length === 2 ? '20' + y : y) : now.getFullYear();
    const candidate = new Date(year, Number(m) - 1, Number(d));
    if (!y && candidate < new Date(now.getFullYear(), now.getMonth(), now.getDate())) candidate.setFullYear(year + 1);
    date = candidate;
  });
  take(/\s(hoje|amanh[aã]|depois de amanh[aã])(?=\s)/iu, (_, word) => {
    const offset = plain(word) === 'hoje' ? 0 : plain(word) === 'amanha' ? 1 : 2;
    date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
  });
  take(/\s(?:na |no |próxim[ao] |proxim[ao] )?(domingo|segunda|ter[cç]a|quarta|quinta|sexta|s[aá]bado)(?:-feira)?(?=\s)/iu, (_, word) => {
    const target = QUICK_WEEKDAYS[plain(word)];
    if (target === undefined) return;
    const diff = (target - now.getDay() + 7) % 7 || 7;
    date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + diff);
  });
  const titulo = rest.replace(/\s+/g, ' ').trim();
  return { titulo, dataPrazo: toDateKey(date || now), horarioPrazo: time, prioridade: priority, dateGiven: !!date };
}
