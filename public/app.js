let currentUser = null;
  let authToken = '';
  let adminData = { tasks: [], usuarios: [], colaboradores: [], workspaces: [], stats: {} };
  let selectedTask = null;
  let taskSavePending = false;
  let ownTaskSavePending = false;
  let titleAlertLabel = 'Nova tarefa!';
  let adminPollTimer = null;
  let employeePollTimer = null;
  let employeeTaskFilter = 'all';
  let employeePendingFilter = 'today';
  let currentEmployeeTasks = [];
  let currentEmployeeRequests = [];
  let showCompletedRequests = false;
  let knownEmployeeTaskIds = new Set();
  let employeeTasksBootstrapped = false;
  let knownRequestStatuses = new Map();
  let requestStatusBootstrapped = false;
  let knownAdminCompletionObs = new Set();
  let adminCompletionObsBootstrapped = false;

  let recipientLoadVersion = 0;
  let forwardingTask = false;
  let adminDefaultFilterApplied = false;
  let adminSelectedTaskIds = new Set();
  let adminVisibleTasks = [];
  let audioContext = null;
  let originalPageTitle = document.title || 'Dashboard de Tarefas';
  let originalFaviconHref = '';
  let titleAlertTimer = null;
  let unreadTaskNotifications = 0;
  const SESSION_LOGIN_KEY = 'taskDashboardSessionLogin';
  const SESSION_COOKIE_KEY = 'taskDashboardSessionLoginCookie';
  const NOTIFICATION_PROMPT_KEY = 'taskDashboardNotificationPromptHandledV2';

  const $ = (selector) => document.querySelector(selector);
  const $$ = (selector) => Array.from(document.querySelectorAll(selector));

  document.addEventListener('DOMContentLoaded', () => {
    initWorkspaceUI();
    initTaskCreator();
    initNotificationSounds();
    initAdminRecurrences();
    initTimeSelectors();
    $('#loginForm').addEventListener('submit', handleLogin);
    $('#logoutBtn').addEventListener('click', logout);
    $('#employeeRepeat').addEventListener('change', updateEmployeeRecurrence);
    $('#overviewEmployee').addEventListener('change', renderAdminTodayPanel);
    $('#filterEmployee').addEventListener('change', renderAdminTasks);
    $('#filterWorkspace').addEventListener('change', renderAdminTasks);
    $('#filterStatus').addEventListener('change', renderAdminTasks);
    $('#taskForm').addEventListener('submit', handleSaveTask);
    $('#templateForm').addEventListener('submit', handleCreateTemplate);
    $('#userForm').addEventListener('submit', handleRegisterUser);
    for(const key of ['criarParaOutros','encaminharTarefas']) $('#userForm [name='+key+']').addEventListener('change',updateRecipientVisibility);
    $('#forwardTaskForm').addEventListener('submit', submitForwardTask);
    $('#workspaceForm').addEventListener('submit', handleCreateWorkspace);
    $('#commentForm').addEventListener('submit', handleAddComment);
    $('#checklistForm').addEventListener('submit', handleAddChecklistItem);
    $('#employeeTemplateForm').addEventListener('submit', handleCreateEmployeeTemplate);
    $('#employeeTaskForm').addEventListener('submit', handleCreateEmployeeTask);
    $('#employeeRecipient').addEventListener('change', () => {
      $('#employeeTaskHint').textContent = $('#employeeRecipient').value ? 'A pessoa selecionada receberá esta tarefa.' : 'Esta tarefa será criada para você.';
    });
    $('#employeeTaskFilters').addEventListener('click', handleEmployeeFilterClick);
    $('#employeeSummary').addEventListener('click', handleEmployeeFilterClick);
    $('#backToMyTasksBtn').addEventListener('click', () => openMyTasks(false));
    $('#openAdminControlBtn').addEventListener('click', openAdminControl);
    $('#openEmployeeTemplatesBtn').addEventListener('click', async () => {
      await loadEmployeeTemplates();
      openModal('employeeTemplatesListModal');
    });
    $('#allowNotificationsBtn').addEventListener('click', async () => {
      const permission = await prepareNotifications(true);
      playNotificationSound();
      sessionStorage.setItem(NOTIFICATION_PROMPT_KEY, 'true');
      if (permission === 'granted') localStorage.setItem(NOTIFICATION_PROMPT_KEY, 'true');
      closeModals();
      showTaskAlert('Notificações ativadas', 'Quando uma tarefa nova chegar, você vai ver este aviso e ouvir um som.');
    });
    $('#skipNotificationsBtn').addEventListener('click', () => {
      sessionStorage.setItem(NOTIFICATION_PROMPT_KEY, 'true');
      closeModals();
    });

    $$('[data-modal]').forEach((button) => {
      button.addEventListener('click', () => {
        if (button.dataset.modal === 'employeeTemplateModal' && !canCreateRecurringTasks()) {
          showToast('Peça ao administrador para liberar a criação de tarefas repetitivas.');
          return;
        }
        if (button.dataset.modal === 'taskModal' && button.dataset.mode === 'create') resetTaskForm();
        if (button.dataset.modal === 'userModal' && button.dataset.mode === 'create') resetUserForm();
        if (button.dataset.modal === 'employeeTaskModal') {
          resetOwnTaskForm();
          if (button.dataset.repeatDefault && canCreateRecurringTasks()) {
            $('#employeeRepeat').value = button.dataset.repeatDefault;
            updateEmployeeRecurrence();
          }
        }
        closeModals();
        openModal(button.dataset.modal);
        if (button.dataset.modal === 'employeeTaskModal') loadOwnTaskRecipients();
      });
    });
    $$('.closeModal').forEach((button) => {
      button.addEventListener('click', () => closeModals());
    });

    window.addEventListener('focus', () => {
      if (currentUser) clearTitleAlert();
    });
    document.addEventListener('click', () => {
      unlockNotificationSound();
      if (currentUser) clearTitleAlert();
    });
    document.addEventListener('keydown', unlockNotificationSound);

    initializeAuth();
  });

  async function callServer(functionName, ...args) {
    const response = await fetch('/api/rpc/' + encodeURIComponent(functionName), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      },
      body: JSON.stringify({ args }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.ok === false) throw new Error(data.error || 'Erro no servidor.');
    return data.result;
  }

  async function handleLogin(event) {
    event.preventDefault();
    const errorBox = $('#loginError');
    errorBox.classList.add('hidden');

    try {
      const email = $('#loginEmail').value;
      const senha = $('#loginPassword').value;
      currentUser = await callServer('loginUser', email, senha);
      authToken = currentUser.token || '';
      saveSessionLogin(email);
      $('#loginPassword').value = '';
      await enterDashboard();
    } catch (error) {
      errorBox.textContent = error.message || 'Não foi possível entrar.';
      errorBox.classList.remove('hidden');
    }
  }

  async function logout() {
    resetCompletionNotifications();
    if (typeof pwaLogout === 'function') { try { await pwaLogout(); } catch {} }
    resetNotificationSounds();
    showCompletedRequests = false;
    stopAdminPolling();
    stopEmployeePolling();
    clearSessionLogin();
    currentUser = null;
    authToken = '';
    $('#authLoadingView').classList.add('hidden');
    $('#dashboardView').classList.add('hidden');
    $('#adminView').classList.add('hidden');
    $('#employeeView').classList.add('hidden');
    $('#loginView').classList.remove('hidden');
    $('#loginView').classList.add('flex');
    $('#loginForm').reset();
  }

  async function initializeAuth() {
    if (typeof pwaRestoreSession === 'function' && await pwaRestoreSession()) return;
    const savedLogin = getSessionLogin();
    if (!savedLogin || !savedLogin.token) {
      clearSessionLogin();
      showLogin();
      return;
    }

    await tryAutoLogin(savedLogin);
  }

  async function tryAutoLogin(savedLogin) {
    if (!savedLogin || !savedLogin.token) return;
    authToken = savedLogin.token;
    try {
      const response = await fetch('/api/pwa/session', { headers: { Authorization: 'Bearer ' + authToken } });
      if (!response.ok) throw new Error('Sessão expirada.');
      currentUser = { ...(await response.json()), token: authToken };
      await enterDashboard();
    } catch (error) {
      authToken = '';
      clearSessionLogin();
      showLogin();
      showToast('Sessão expirada. Entre novamente.');
    }
  }

  function showLogin() {
    $('#authLoadingView').classList.add('hidden');
    $('#dashboardView').classList.add('hidden');
    $('#loginView').classList.remove('hidden');
    $('#loginView').classList.add('flex');
  }

  async function enterDashboard() {
    $('#authLoadingView').classList.add('hidden');
    $('#loginView').classList.add('hidden');
    $('#loginView').classList.remove('flex');
    $('#dashboardView').classList.remove('hidden');
    renderUserChip();
    clearTitleAlert();
    unlockNotificationSound();

    if (currentUser.perfil === 'Admin') {
      await openMyTasks(true);
    } else {
      stopAdminPolling();
      await loadEmployee(true);
      startEmployeePolling();
    }
    maybeShowNotificationPrompt();
    if (typeof pwaRefresh === 'function') void pwaRefresh();
  }

  // Guarda apenas o token assinado da sessão, nunca a senha.
  function saveSessionLogin(email) {
    if (typeof pwaStandalone === 'function' && pwaStandalone()) {
      clearSessionLogin(); pwaSaveSession(authToken); return;
    }
    const login = {
      email,
      token: authToken,
      savedAt: new Date().toISOString(),
    };
    const serialized = JSON.stringify(login);
    sessionStorage.setItem(SESSION_LOGIN_KEY, serialized);
    setSessionCookie(SESSION_COOKIE_KEY, serialized);
  }

  function getSessionLogin() {
    try {
      const raw = sessionStorage.getItem(SESSION_LOGIN_KEY) || getCookie(SESSION_COOKIE_KEY);
      if (!raw) return null;
      sessionStorage.setItem(SESSION_LOGIN_KEY, raw);
      return JSON.parse(raw);
    } catch (error) {
      clearSessionLogin();
      return null;
    }
  }

  function clearSessionLogin() {
    sessionStorage.removeItem(SESSION_LOGIN_KEY);
    document.cookie = `${SESSION_COOKIE_KEY}=; path=/; SameSite=Lax; max-age=0`;
  }

  function setSessionCookie(name, value) {
    document.cookie = `${name}=${encodeURIComponent(value)}; path=/; SameSite=Strict${location.protocol === 'https:' ? '; Secure' : ''}`;
  }

  function getCookie(name) {
    const prefix = `${name}=`;
    const cookie = document.cookie
      .split(';')
      .map((part) => part.trim())
      .find((part) => part.startsWith(prefix));
    return cookie ? decodeURIComponent(cookie.slice(prefix.length)) : '';
  }

  async function loadAdmin(background = false) {
    const recurrenceVersion = typeof recurrenceRevision === 'undefined' ? 0 : recurrenceRevision;
    if (!background) {
      $('#adminView').classList.remove('hidden');
      $('#employeeView').classList.add('hidden');
    }
    const userEmail = currentUser?.email;
    const result = await callServer('getAdminDashboardData');
    if(currentUser?.email===userEmail && result.currentUser) currentUser={...currentUser,...result.currentUser};
    if (currentUser?.email === userEmail && !(background && isAdminRefreshBlocked())) await refreshNotificationSettings();
    // A poll may finish after an editor opens or after navigation/logout.
    if (currentUser?.email !== userEmail) return;
    if (recurrenceVersion !== (typeof recurrenceRevision === 'undefined' ? 0 : recurrenceRevision)) return;
    if (background && isAdminRefreshBlocked()) return;
    adminData = result;
    await refreshCompletionNotifications();
    renderAdminStats();
    renderAdminTodayPanel();
    renderAdminSelects();
    if (!adminDefaultFilterApplied) {
      $('#filterStatus').value = '__open';
      adminDefaultFilterApplied = true;
    }
    renderAdminTasks();
    renderAdminUsers();
    renderAdminRecurrences();
  }

  function isAdminRefreshBlocked() {
    return !currentUser || currentUser.perfil !== 'Admin' || $('#adminView').classList.contains('hidden') ||
      $$('.modal').some(modal => !modal.classList.contains('hidden')) ||
      activeAdminTab === 'create' || taskCreatorSaving || taskSavePending || (typeof recurrenceSaving !== 'undefined' && recurrenceSaving);
  }

  async function openAdminControl() {
    if (!currentUser || currentUser.perfil !== 'Admin') return;
    stopEmployeePolling();
    await loadAdmin();
    startAdminPolling();
  }

  async function openMyTasks(isInitialLoad = false) {
    if (!currentUser) return;
    stopAdminPolling();
    await loadEmployee(isInitialLoad);
    startEmployeePolling();
  }

  function startAdminPolling() {
    stopAdminPolling();
    adminPollTimer = setInterval(async () => {
      if (!currentUser || currentUser.perfil !== 'Admin') return;
      if (!$('#adminView') || $('#adminView').classList.contains('hidden')) return;
      if ($$('.modal').some((modal) => !modal.classList.contains('hidden')) || activeAdminTab === 'create' || taskCreatorSaving) return;

      try {
        await loadAdmin(true);
      } catch (error) {
        console.log('Falha ao atualizar painel admin.', error);
      }
    }, 10000);
  }

  function stopAdminPolling() {
    if (adminPollTimer) {
      clearInterval(adminPollTimer);
      adminPollTimer = null;
    }
    knownAdminCompletionObs = new Set();
    adminCompletionObsBootstrapped = false;
  }

  function renderAdminStats() {
    // Os indicadores são calculados em renderAdminTodayPanel, conforme o responsável escolhido.
  }

  function renderAdminTodayPanel() {
    const select = $('#overviewEmployee');
    const selected = select.value;
    select.innerHTML = '<option value="">Toda a equipe</option>' + (adminData.usuarios || []).map(user => '<option value="'+escapeHtml(user.email)+'">'+escapeHtml(user.nome || user.email)+'</option>').join('');
    setSelectValueIfExists(select, selected);
    const panel = buildManagementOverview(adminData.tasks || [], select.value);
    renderOverviewPeople(select.value);
    const today = toDateKey(new Date());
    const dueToday = panel.pending.filter(task => task.dataPrazo === today);
    const doneToday = panel.completed.filter(task => task.dataConclusaoKey === today);
    const doing = panel.pending.filter(task => task.status === 'Em Andamento').concat(panel.overdue.filter(task => task.status === 'Em Andamento'));
    const people = new Set(doing.map(task => task.atribuidoPara)).size;
    const nextTime = dueToday.map(task => task.horarioPrazo).filter(Boolean).sort()[0];
    const openToday = doneToday.length + panel.overdue.length + dueToday.length;
    setText('#statAtrasadas', panel.overdue.length);
    setText('#statAtrasadasHint', panel.overdue.length ? 'Precisam de ação agora' : 'Nenhum prazo vencido');
    setText('#statHoje', dueToday.length);
    setText('#statHojeHint', nextTime ? 'Próximo prazo às ' + nextTime : dueToday.length ? 'Sem horário definido' : 'Nada vence hoje');
    setText('#statAndamento', panel.progressCount);
    setText('#statAndamentoHint', people ? people + (people === 1 ? ' pessoa trabalhando' : ' pessoas trabalhando') : 'Ninguém iniciou ainda');
    setText('#statConcluida', doneToday.length);
    setText('#statTotal', openToday);
    const progress = $('#statProgress');
    if (progress) progress.style.width = (openToday ? Math.round(doneToday.length / openToday * 100) : 0) + '%';
    $('.kpi-alert')?.classList.toggle('is-calm', !panel.overdue.length);
    for (const [listId, countId, tasks, empty] of [
      ['adminTodayOverdue','adminTodayOverdueCount',panel.overdue,'Nenhuma tarefa atrasada.'],
      ['adminTodayDue','adminTodayDueCount',panel.pending,'Nenhuma pendência dentro do prazo.'],
      ['adminCompletedTasks','adminCompletedCount',panel.completed,'Ainda não há tarefas concluídas.']
    ]) {
      $('#'+countId).textContent = tasks.length;
      const list = $('#'+listId);
      // Keep every task reachable, with long lists contained inside their column.
      const scroll = list.scrollTop;
      list.innerHTML = tasks.map((task,index) => renderAdminTodayTask(task, listId === 'adminCompletedTasks' && index === 0)).join('') || '<p class="management-empty">'+empty+'</p>';
      list.scrollTop = scroll;
      list.querySelectorAll('[data-overview-task]').forEach(button => button.addEventListener('click', () => openOverviewTask(button.dataset.overviewTask)));
    }
  }

  function setText(selector, value) {
    const element = $(selector);
    if (element) element.textContent = value;
  }

  function renderOverviewPeople(selected) {
    const container = $('#overviewPeople');
    if (!container) return;
    const people = (adminData.usuarios || []).filter(user => (adminData.tasks || []).some(task => normalizeEmailClient(task.atribuidoPara) === normalizeEmailClient(user.email)));
    container.innerHTML = '<button type="button" class="person-chip'+(!selected ? ' is-active' : '')+'" data-person="" aria-pressed="'+!selected+'">Toda a equipe</button>' +
      people.map(user => '<button type="button" class="person-chip'+(selected === user.email ? ' is-active' : '')+'" data-person="'+escapeHtml(user.email)+'" aria-pressed="'+(selected === user.email)+'">'+avatarHtml(user.nome || user.email, 'xs')+escapeHtml(String(user.nome || user.email).split(' ')[0])+'</button>').join('');
    container.querySelectorAll('[data-person]').forEach(button => button.addEventListener('click', () => {
      $('#overviewEmployee').value = button.dataset.person;
      renderAdminTodayPanel();
    }));
  }

  function openOverviewTask(taskId) {
    const task = adminData.tasks.find(task => task.id === taskId);
    if (!task) return;
    if (hasTaskPermission('editarTarefas')) openEditTask(taskId);
    else openTaskDetails(task);
  }

  function renderAdminTodayTask(task, latest = false) {
    const completed = task.status === 'Concluida';
    const person = getUserLabelByEmail(task.atribuidoPara);
    const due = completed
      ? '<span class="due-chip done">'+icon('check')+escapeHtml(task.dataConclusao ? 'Concluída ' + task.dataConclusao : 'Concluída')+'</span>'
      : dueChip(task);
    return '<button type="button" class="management-task'+(latest ? ' latest-completion' : '')+'" data-overview-task="'+escapeHtml(task.id)+'">'+
      '<strong>'+escapeHtml(task.titulo)+'</strong>'+
      '<span class="management-task-footer">'+due+(completed ? '' : priorityBadge(task.prioridade))+(task.status === 'Em Andamento' ? statusBadge(task.status) : '')+
      '<span class="management-person" title="'+escapeHtml(person)+'">'+avatarHtml(person, 'sm')+'<span class="sr-only">'+escapeHtml(person)+'</span></span></span></button>';
  }

  function renderAdminSelects() {
    const selectedEmployee = $('#filterEmployee').value;
    const selectedWorkspace = $('#filterWorkspace').value;
    const selectedStatus = $('#filterStatus').value;
    const responsaveis = adminData.usuarios || [];

    const employeeOptions = ['<option value="">Todos</option>']
      .concat(responsaveis.map((user) => `<option value="${escapeHtml(user.email)}">${escapeHtml(formatUserOptionLabel(user))}</option>`))
      .join('');
    $('#filterEmployee').innerHTML = employeeOptions;
    setSelectValueIfExists($('#filterEmployee'), selectedEmployee);

    const workspaceOptions = ['<option value="">Todos</option>']
      .concat(adminData.workspaces.map((workspace) => `<option value="${escapeHtml(workspace.nome)}">${escapeHtml(workspace.nome)}</option>`))
      .join('');
    $('#filterWorkspace').innerHTML = workspaceOptions;
    setSelectValueIfExists($('#filterWorkspace'), selectedWorkspace);
    setSelectValueIfExists($('#filterStatus'), selectedStatus);

    $$('.employeeSelect').forEach((select) => {
      if (select.closest('.modal:not(.hidden)')) return;
      const previous = select.value;
      select.innerHTML = responsaveis
        .map((user) => `<option value="${escapeHtml(user.email)}">${escapeHtml(formatUserOptionLabel(user))}</option>`)
        .join('');
      setSelectValueIfExists(select, previous);
    });

    $$('.workspaceSelect').forEach((select) => {
      if (select.closest('.modal:not(.hidden)')) return;
      const previous = select.value;
      select.innerHTML = adminData.workspaces
        .map((workspace) => `<option value="${escapeHtml(workspace.nome)}">${escapeHtml(workspace.nome)}</option>`)
        .join('');
      setSelectValueIfExists(select, previous);
    });
  }

  function setSelectValueIfExists(select, value) {
    if (!select || value === undefined || value === null) return;
    if (Array.from(select.options).some((option) => option.value === value || option.textContent === value)) {
      select.value = value;
    }
  }

  function formatUserOptionLabel(user) {
    return `${user.nome || user.email} · ${user.perfil || 'Usuário'}`;
  }

  function getUserLabelByEmail(email) {
    const user = (adminData.usuarios || []).find((item) => normalizeEmailClient(item.email) === normalizeEmailClient(email));
    return user ? user.nome : email;
  }

  function sortAdminTasks(tasks) {
    const active = sortEmployeeTasks(tasks.filter(task => task.status !== 'Concluida'));
    const completed = tasks.filter(task => task.status === 'Concluida')
      .sort((a,b) => Number(b.dataConclusaoSort || 0) - Number(a.dataConclusaoSort || 0));
    return active.concat(completed);
  }

  function renderAdminTasks() {
    const employee = $('#filterEmployee').value;
    const workspace = $('#filterWorkspace').value;
    const status = $('#filterStatus').value;
    const tasks = sortAdminTasks(adminData.tasks).filter((task) => {
      const matchesEmployee = !employee || task.atribuidoPara === employee;
      const matchesWorkspace = !workspace || task.workspace === workspace;
      const matchesStatus = !status || (status === '__open' ? task.status !== 'Concluida' : task.status === status);
      return matchesEmployee && matchesWorkspace && matchesStatus && matchesTaskSearch(task, $('#adminSearch').value);
    });
    adminVisibleTasks = tasks;
    const visibleIds = new Set(tasks.map(task => task.id));
    for (const id of Array.from(adminSelectedTaskIds)) if (!visibleIds.has(id)) adminSelectedTaskIds.delete(id);
    setText('#adminTaskCount', tasks.length + (tasks.length === 1 ? ' tarefa' : ' tarefas'));
    const canEdit = hasTaskPermission('editarTarefas');
    const canDelete = hasTaskPermission('excluirTarefas');

    $('#adminTaskRows').innerHTML = tasks.map((task) => {
      const id = escapeHtml(task.id);
      const person = getUserLabelByEmail(task.atribuidoPara);
      const done = task.status === 'Concluida';
      return `
      <tr data-task-row="${id}" class="${adminSelectedTaskIds.has(task.id) ? 'is-selected' : ''}">
        <td class="col-check"><input type="checkbox" class="taskSelect" data-task-id="${id}" aria-label="Selecionar ${escapeHtml(task.titulo)}" ${adminSelectedTaskIds.has(task.id) ? 'checked' : ''}></td>
        <td data-label="Tarefa">
          <button type="button" class="adminDetailsBtn cell-title" data-task-id="${id}">${escapeHtml(task.titulo)}</button>
          <div class="cell-sub">${task.tipo === 'Diaria' ? icon('repeat') + 'Diária · ' : ''}${escapeHtml(task.workspace || '')} · Enviada por ${escapeHtml(taskSenderName(task))}</div>
          ${task.obsConclusao ? `<div class="cell-note">Obs. ao concluir: ${escapeHtml(task.obsConclusao)}</div>` : ''}
        </td>
        <td data-label="Responsável"><span class="cell-person">${avatarHtml(person, 'sm')}<span>${escapeHtml(person)}</span></span></td>
        <td data-label="Prioridade">${priorityBadge(task.prioridade)}</td>
        <td data-label="Prazo">${done ? `<span class="due-chip done">${icon('check')}${escapeHtml(task.dataConclusao || 'Concluída')}</span>` : dueChip(task)}</td>
        <td data-label="Status">${statusBadge(task.status)}</td>
        <td class="col-actions">
          <details class="task-menu"><summary aria-label="Ações: ${escapeHtml(task.titulo)}" title="Mais ações">${icon('more')}</summary><div class="task-menu-popover">
            <button type="button" class="adminDetailsBtn employee-action-btn" data-task-id="${id}">Ver detalhes</button>
            ${canEdit ? `<button type="button" class="editTaskBtn employee-action-btn" data-task-id="${id}">Editar</button>` : ''}
            ${canDelete ? `<button type="button" class="deleteTaskBtn employee-action-btn is-danger" data-task-id="${id}">Excluir</button>` : ''}
          </div></details>
        </td>
      </tr>`;
    }).join('') || `
      <tr class="empty-row">
        <td colspan="7"><div class="empty-state compact"><h3>Nenhuma tarefa encontrada</h3><p>Ajuste a busca ou os filtros.</p></div></td>
      </tr>
    `;

    $$('.editTaskBtn').forEach((button) => {
      button.addEventListener('click', () => openEditTask(button.dataset.taskId));
    });
    $$('.adminDetailsBtn').forEach((button) => {
      button.addEventListener('click', () => openTaskDetails(adminData.tasks.find((task) => task.id === button.dataset.taskId)));
    });
    $$('.deleteTaskBtn').forEach((button) => {
      button.addEventListener('click', () => handleDeleteTask(button.dataset.taskId));
    });
    $$('#adminTaskRows .taskSelect').forEach((input) => {
      input.addEventListener('change', () => {
        if (input.checked) adminSelectedTaskIds.add(input.dataset.taskId); else adminSelectedTaskIds.delete(input.dataset.taskId);
        input.closest('tr').classList.toggle('is-selected', input.checked);
        updateBulkBar();
      });
    });
    $$('#adminTaskRows tr[data-task-row]').forEach((row) => {
      row.addEventListener('click', (event) => {
        if (event.target.closest('button, input, details, a')) return;
        openTaskDetails(adminData.tasks.find((task) => task.id === row.dataset.taskRow));
      });
    });
    updateBulkBar();
  }

  function updateBulkBar() {
    const count = adminSelectedTaskIds.size;
    const bar = $('#bulkBar');
    if (!bar) return;
    bar.classList.toggle('hidden', !count);
    setText('#bulkCount', count + (count === 1 ? ' selecionada' : ' selecionadas'));
    const deleteButton = $('#bulkDelete');
    if (deleteButton) deleteButton.hidden = !hasTaskPermission('excluirTarefas');
    const all = $('#selectAllTasks');
    if (all) {
      all.checked = !!adminVisibleTasks.length && adminVisibleTasks.every(task => adminSelectedTaskIds.has(task.id));
      all.indeterminate = count > 0 && !all.checked;
    }
  }

  function renderAdminUsers() {
    const users = (adminData.usuarios || []).filter(user => matchesTaskSearch({ titulo: user.nome, descricao: user.email, workspace: user.workspace }, $('#userSearch').value));
    $('#adminUserRows').innerHTML = users.map((user) => `
      <tr>
        <td data-label="Pessoa"><span class="cell-person">${avatarHtml(user.nome || user.email, 'sm')}<span class="cell-title">${escapeHtml(user.nome)}</span></span></td>
        <td data-label="E-mail">${escapeHtml(user.email)}</td>
        <td data-label="Perfil"><span class="badge ${user.perfil === 'Admin' ? 'badge-brand' : ''}">${escapeHtml(user.perfil)}</span></td>
        <td data-label="Espaço">${escapeHtml(user.workspace || '')}</td>
        <td data-label="Ações" class="col-actions">
          <div class="row-actions">
            <button type="button" class="editUserBtn btn-secondary btn-sm" data-user-id="${escapeHtml(user.id)}">Editar</button>
            ${normalizeEmailClient(user.email) !== normalizeEmailClient(currentUser.email) ? `<button type="button" class="deleteUserBtn btn-secondary btn-sm is-danger" data-user-id="${escapeHtml(user.id)}" data-user-name="${escapeHtml(user.nome)}">Excluir</button>` : ''}
          </div>
        </td>
      </tr>
    `).join('') || `
      <tr class="empty-row"><td colspan="5"><div class="empty-state compact"><h3>Nenhum usuário encontrado</h3></div></td></tr>
    `;

    $$('.editUserBtn').forEach((button) => {
      button.addEventListener('click', () => openEditUser(button.dataset.userId));
    });
    $$('.deleteUserBtn').forEach((button) => {
      button.addEventListener('click', () => handleDeleteUser(button.dataset.userId, button.dataset.userName));
    });
  }

  function resetUserForm() {
    $('#userModalTitle').textContent = 'Novo usuário';
    const form = $('#userForm');
    form.reset();
    form.elements.id.value = '';
    form.elements.emailOriginal.value = '';
    form.elements.senha.required = true;
    form.elements.senha.placeholder = 'Senha';
    form.elements.perfil.value = 'Colaborador';
    renderAnalystPermissions([]);
  }

  function openEditUser(userId) {
    const user = (adminData.usuarios || []).find((item) => item.id === userId);
    if (!user) return;

    $('#userModalTitle').textContent = 'Editar usuário';
    const form = $('#userForm');
    form.elements.id.value = user.id || '';
    form.elements.emailOriginal.value = user.email || '';
    form.elements.nome.value = user.nome || '';
    form.elements.email.value = user.email || '';
    form.elements.senha.value = '';
    form.elements.senha.required = false;
    form.elements.senha.placeholder = 'Nova senha (deixe vazio para manter)';
    form.elements.perfil.value = user.perfil || 'Colaborador';
    form.elements.workspace.value = user.workspace || '';
    for (const key of TASK_PERMISSION_KEYS) form.elements[key].checked=user.permissoes?.[key]===true;
    renderAnalystPermissions(user.destinatariosPermitidos || []);
    openModal('userModal');
  }

  function resetTaskForm() {
    $('#taskSaveError').classList.add('hidden');
    $('#taskModalTitle').textContent = 'Nova Tarefa';
    const form = $('#taskForm');
    form.reset();
    form.elements.id.value = '';
    form.elements.status.value = 'Pendente';
  }

  function openEditTask(taskId) {
    const task = adminData.tasks.find((item) => item.id === taskId);
    if (!task) return;

    $('#taskSaveError').classList.add('hidden');
    $('#taskModalTitle').textContent = 'Editar Tarefa';
    const form = $('#taskForm');
    form.elements.id.value = task.id;
    form.elements.titulo.value = task.titulo || '';
    form.elements.descricao.value = task.descricao || '';
    form.elements.prioridade.value = task.prioridade || 'Media';
    form.elements.dataPrazo.value = task.dataPrazo || '';
    setTimeField(form, 'horarioPrazo', task.horarioPrazo || '');
    form.elements.status.value = task.status || 'Pendente';
    form.elements.atribuidoPara.value = task.atribuidoPara || '';
    form.elements.atribuidoPara.disabled=!hasTaskPermission('encaminharTarefas');
    form.elements.workspace.value = task.workspace || '';
    openModal('taskModal');
  }

  async function handleSaveTask(event) {
    event.preventDefault();
    if (taskSavePending) return;
    const form = event.target;
    const errorBox = $('#taskSaveError');
    errorBox.classList.add('hidden');
    const data = formToObject(form);
    if (data.id && !hasTaskPermission('encaminharTarefas')) data.atribuidoPara=adminData.tasks.find(task=>task.id===data.id)?.atribuidoPara;
    data.titulo = String(data.titulo || '').trim();
    if (!data.titulo) {
      errorBox.textContent = 'Informe o título da tarefa antes de salvar.';
      errorBox.classList.remove('hidden');
      form.elements.titulo.focus();
      return;
    }
    data.autorEmail = currentUser.email;
    taskSavePending = true;
    const button = form.querySelector('button[type=submit]');
    button.disabled = true; button.textContent = 'Salvando…';
    let saved;
    try {
      saved = data.id ? await callServer('updateTask', data.id, data) : await callServer('createTask', data);
    } catch (error) {
      errorBox.textContent = error.message || 'Não foi possível salvar. Seus dados continuam no formulário.';
      errorBox.classList.remove('hidden');
      return;
    } finally {
      taskSavePending = false;
      button.disabled = false; button.textContent = 'Salvar';
    }
    keepEditedTaskVisible({ ...data, ...saved });
    form.reset(); closeModals();
    showToast(data.id ? 'Tarefa atualizada.' : 'Tarefa criada.');
    try {
      await loadAdmin();
      const row = $$('#adminTaskRows tr[data-task-row]').find(row => row.dataset.taskRow === (saved?.id || data.id));
      if (row) {
        row.classList.add('task-just-saved');
        row.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }
    } catch {
      showToast('Tarefa salva. Não foi possível atualizar a lista; recarregue a página.');
    }
  }

  function keepEditedTaskVisible(task) {
    for (const [selector, value] of [['#filterEmployee', task.atribuidoPara], ['#filterWorkspace', task.workspace], ['#filterStatus', task.status]]) {
      const filter = $(selector);
      if (filter.value && filter.value !== value) filter.value = value;
    }
    if (!matchesTaskSearch(task, $('#adminSearch').value)) $('#adminSearch').value = '';
  }

  async function handleDeleteTask(taskId) {
    const ok = confirm('Deseja excluir esta tarefa? Esta ação não pode ser desfeita.');
    if (!ok) return;

    await callServer('deleteTask', taskId);
    showToast('Tarefa excluída.');
    await loadAdmin();
  }

  async function loadEmployee(isInitialLoad = false) {
    void refreshCompletionNotifications();
    await refreshCurrentPermissions();
    $$('[data-modal="employeeTemplateModal"], [data-recurring-create]').forEach(button => { button.hidden = !canCreateRecurringTasks(); });
    $('#employeeView').classList.remove('hidden');
    $('#adminView').classList.add('hidden');
    $('#openAdminControlBtn').classList.toggle('hidden', currentUser?.perfil !== 'Admin');
    await refreshNotificationSettings();
    const tasks = prepareEmployeeTasks(await callServer('getEmployeeTasks', currentUser.email));
    currentEmployeeTasks = tasks;
    currentEmployeeRequests = await callServer('getSentTasks', currentUser.email);
    notifyNewEmployeeTasks(tasks, isInitialLoad);
    notifyRequestStatusChanges(currentEmployeeRequests, isInitialLoad);
    renderEmployeeSummary(tasks);
    renderEmployeeRequests(currentEmployeeRequests);
    renderEmployeeTasks(applyEmployeeTaskFilter(tasks));
    if (typeof pwaOpenTask === 'function') await pwaOpenTask();
    if (navigator.setAppBadge) {
      const pending=tasks.filter(task=>task.status!=='Concluida').length;
      (pending ? navigator.setAppBadge(pending) : navigator.clearAppBadge()).catch(()=>{});
    }
  }

  async function loadEmployeeTemplates() {
    const templates = await callServer('getEmployeeDailyTemplates', currentUser.email);
    renderEmployeeTemplates(templates);
  }

  function renderEmployeeTemplates(templates) {
    $('#employeeTemplates').innerHTML = templates.length ? templates.map((template) => `
      <article class="template-item">
        <div class="template-main">
          <strong>${escapeHtml(template.titulo)}</strong>
          ${template.descricao ? `<p>${escapeHtml(template.descricao)}</p>` : ''}
          <div class="task-meta">${priorityBadge(template.prioridade || 'Media')}<span class="meta-text">${icon('repeat')}${escapeHtml(template.diasSemanaLabel || '')}</span>${template.horarioPrazo ? `<span class="meta-text">${icon('clock')}${escapeHtml(template.horarioPrazo)}</span>` : ''}<span class="meta-text">${escapeHtml(template.workspace || '')}</span></div>
        </div>
        <button ${hasTaskPermission('excluirTarefas') ? '' : 'hidden'} type="button" class="deleteEmployeeTemplateBtn btn-secondary btn-sm is-danger" data-template-id="${escapeHtml(template.id)}">Excluir</button>
      </article>
    `).join('') : '<div class="empty-state compact"><h3>Nenhuma tarefa diária configurada</h3><p>Crie uma repetição para receber a tarefa automaticamente.</p></div>';

    $$('.deleteEmployeeTemplateBtn').forEach((button) => {
      button.addEventListener('click', () => handleDeleteEmployeeTemplate(button.dataset.templateId));
    });
  }

  function prepareEmployeeTasks(tasks) {
    return tasks
      .sort((a, b) => {
        if (a.status === 'Concluida' && b.status === 'Concluida') {
          return getCompletedSortValue(b) - getCompletedSortValue(a);
        }
        const dueA = getScheduleSortValue(a);
        const dueB = getScheduleSortValue(b);
        return dueA - dueB;
      });
  }

  function getDefaultEmployeeVisibleTasks(tasks) {
    return getPendingTasks(tasks);
  }

  function getRecentCompletedTasks(tasks) {
    return tasks.filter((task) => task.status === 'Concluida' && isRecentCompletedTask(task));
  }

  function getOpenTasks(tasks) {
    return tasks.filter((task) => task.status !== 'Concluida');
  }

  function getTasksByDueKey(tasks, dueKey) {
    return tasks.filter((task) => task.status !== 'Concluida' && getTaskDueKey(task) === dueKey);
  }

  function getPendingTasks(tasks) {
    return tasks.filter((task) => task.status === 'Pendente');
  }

  function getDoingTasks(tasks) {
    return tasks.filter((task) => task.status === 'Em Andamento');
  }

  function getDoneTasks(tasks) {
    return tasks.filter((task) => task.status === 'Concluida');
  }

  function sortEmployeeTasks(tasks) {
    // Stable second pass keeps the oldest deadlines first inside each status group.
    return sortOldestFirst(tasks).sort((a, b) =>
      Number(b.status === 'Em Andamento') - Number(a.status === 'Em Andamento'));
  }

  function sortOldestFirst(tasks) {
    return [...tasks].sort((a, b) => {
      const dueA = getScheduleSortValue(a);
      const dueB = getScheduleSortValue(b);
      if (dueA !== dueB) return dueA - dueB;
      const createdA = Number(a.dataCriacaoSort || 0);
      const createdB = Number(b.dataCriacaoSort || 0);
      if (createdA !== createdB) return createdA - createdB;
      return String(a.titulo || '').localeCompare(String(b.titulo || ''));
    });
  }

  function isRecentCompletedTask(task) {
    const today = new Date();
    const yesterday = new Date();
    yesterday.setDate(today.getDate() - 1);
    const key = task.dataConclusaoKey || task.dataPrazo;

    return key === toDateKey(today) || key === toDateKey(yesterday);
  }

  function getCompletedSortValue(task) {
    if (task.dataConclusaoSort) return Number(task.dataConclusaoSort);
    if (task.dataPrazo) return getScheduleSortValue(task);
    return 0;
  }

  function getScheduleSortValue(task) {
    if (!task.dataPrazo) return Number.MAX_SAFE_INTEGER;
    const time = task.horarioPrazo || '23:59';
    return new Date(`${task.dataPrazo}T${time}:00`).getTime();
  }

  function formatTaskSchedule(task) {
    if (!task.dataPrazo) return 'Sem prazo';
    const date = String(task.dataPrazo).slice(0,10).split('-').reverse().join('/');
    return task.horarioPrazo ? date + ' às ' + task.horarioPrazo : date;
  }

  function toDateKey(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  function renderEmployeeSummary(tasks) {
    const firstName = String(currentUser.nome || '').split(' ')[0];
    $('#employeeGreeting').textContent = greetingForHour(new Date().getHours()) + ', ' + firstName;
    const overdue = getTasksByDueKey(tasks,'overdue').length, today = getTasksByDueKey(tasks,'today').length;
    const parts = [new Intl.DateTimeFormat('pt-BR', { weekday:'long', day:'numeric', month:'long' }).format(new Date()).replace(/^./, c => c.toUpperCase())];
    if (overdue) parts.push(overdue + (overdue === 1 ? ' atrasada' : ' atrasadas'));
    parts.push(today ? today + ' para hoje' : 'nada vence hoje');
    setText('#employeeSubtitle', parts.join(' · '));
    const filters = [['all','Todas'],['today','Hoje'],['overdue','Atrasadas'],['pending','Pendentes'],['doing','Em andamento'],['next','Próximos dias'],['done','Concluídas']];
    const counts = { all:getOpenTasks(tasks).length, today, overdue, pending:getPendingTasks(tasks).length, doing:getDoingTasks(tasks).length, next:getTasksByDueKey(tasks,'next').length, done:getDoneTasks(tasks).length };
    $('#employeeSummary').innerHTML = filters.map(([key,label]) => `<button type="button" class="employee-summary-card ${employeeTaskFilter === key ? 'is-active' : ''} ${key === 'overdue' && counts[key] ? 'has-alert' : ''}" data-filter="${key}" aria-pressed="${employeeTaskFilter === key}"><span class="nav-icon" aria-hidden="true">${workspaceIcon(key)}</span><span class="nav-label">${label}</span><strong>${counts[key]}</strong></button>`).join('');
  }

  function greetingForHour(hour) {
    if (hour < 12) return 'Bom dia';
    if (hour < 18) return 'Boa tarde';
    return 'Boa noite';
  }

  function renderEmployeeRequests(requests) {
    const panel = $('#employeeRequestsPanel');

    const visible = sortEmployeeTasks(requests.filter(task => task.status === 'Pendente' || task.status === 'Em Andamento'));
    const completed = sortOldestFirst(requests.filter(task => task.status === 'Concluida'));
    setText('#sentTasksCount', visible.length || '');
    panel.classList.toggle('hidden', !requests.length);
    panel.innerHTML = `
      <section class="employee-requests-panel" id="sentTasksSection">
        <div class="employee-requests-header">
          <h2>${icon('send')}Enviadas por mim</h2>
          <p>${visible.length} em aberto · ${completed.length} concluída${completed.length === 1 ? '' : 's'}</p>
        </div>
        <div class="employee-request-list">
          ${visible.map(renderEmployeeRequestItem).join('') || '<p class="list-empty">Nenhuma tarefa enviada pendente ou em andamento.</p>'}
        </div>
        ${completed.length ? `<div class="completed-requests-section">
          <button id="toggleCompletedRequests" type="button" class="text-button" aria-expanded="${showCompletedRequests}" aria-controls="completedRequestsList">${showCompletedRequests ? 'Ocultar' : 'Ver'} concluídas (${completed.length})</button>
          <div id="completedRequestsList" class="employee-request-list ${showCompletedRequests ? '' : 'hidden'}">${completed.map(renderEmployeeRequestItem).join('')}</div>
        </div>` : ''}
      </section>
    `;

    $('#toggleCompletedRequests')?.addEventListener('click', (event) => {
      showCompletedRequests = !showCompletedRequests;
      event.currentTarget.textContent = `${showCompletedRequests ? 'Ocultar' : 'Ver'} concluídas (${completed.length})`;
      event.currentTarget.setAttribute('aria-expanded', String(showCompletedRequests));
      $('#completedRequestsList').classList.toggle('hidden', !showCompletedRequests);
    });
    $$('.requestDetailsBtn').forEach((button) => {
      button.addEventListener('click', () => openTaskDetails(currentEmployeeRequests.find((task) => task.id === button.dataset.taskId)));
    });
  }

  function renderEmployeeRequestItem(task) {
    const person = task.atribuidoParaNome || 'Usuário não cadastrado';
    return `
      <button type="button" class="requestDetailsBtn employee-request-item is-${task.status === 'Concluida' ? 'done' : task.status === 'Em Andamento' ? 'progress' : 'pending'}" data-task-id="${escapeHtml(task.id)}">
        ${avatarHtml(person, 'sm')}
        <span class="request-text"><strong>${escapeHtml(task.titulo)}</strong><small>Para ${escapeHtml(person)}</small></span>
        <span class="request-meta">${task.status === 'Concluida' ? '' : dueChip(task)}${statusBadge(task.status)}</span>
      </button>
    `;
  }

  function renderEmployeeTaskFilters(tasks) {
    const counts = {
      pending: getPendingTasks(tasks).length,
      doing: getDoingTasks(tasks).length,
      overdue: tasks.filter((task) => task.status !== 'Concluida' && getTaskDueKey(task) === 'overdue').length,
      next: tasks.filter((task) => task.status !== 'Concluida' && getTaskDueKey(task) === 'next').length,
      done: tasks.filter((task) => task.status === 'Concluida').length,
    };

    const filters = [
      ['pending', 'Pendentes'],
      ['doing', 'Em andamento'],
      ['overdue', 'Atrasadas'],
      ['next', 'Próximos dias'],
      ['done', 'Concluídas'],
    ];

    $('#employeeTaskFilters').innerHTML = filters.map(([key, label]) => `
      <button class="employee-filter-btn filter-${key} ${employeeTaskFilter === key ? 'is-active' : ''}" data-filter="${key}">
        <span>${label}</span>
        <strong>${counts[key]}</strong>
      </button>
    `).join('');

  }

  function handleEmployeeFilterClick(event) {
    const button = event.target.closest('.employee-summary-card, .employee-filter-btn');
    if (!button) return;

    employeeTaskFilter = button.dataset.filter || 'pending';
    if (employeeTaskFilter === 'pending' && !employeePendingFilter) employeePendingFilter = 'today';
    renderEmployeeSummary(currentEmployeeTasks);
    renderEmployeeTaskFilters(currentEmployeeTasks);
    renderEmployeeTasks(applyEmployeeTaskFilter(currentEmployeeTasks));
  }

  function applyEmployeeTaskFilter(tasks) {
    let result;
    if (employeeTaskFilter === 'done') result = getDoneTasks(tasks);
    else if (employeeTaskFilter === 'doing') result = getDoingTasks(tasks);
    else if (employeeTaskFilter === 'pending') result = getPendingTasks(tasks);
    else if (['today','overdue','next'].includes(employeeTaskFilter)) result = getTasksByDueKey(tasks, employeeTaskFilter);
    else result = getOpenTasks(tasks);
    result = result.filter(task => matchesTaskSearch(task, taskSearch));
    return sortEmployeeTasks(result);
  }

  function getTasksByPendingFilter(tasks, filterKey) {
    return getOpenTasks(tasks).filter((task) => {
      const dueKey = getTaskDueKey(task);
      if (filterKey === 'overdue') return dueKey === 'overdue';
      if (filterKey === 'next') return dueKey === 'next';
      return dueKey === 'today' || dueKey === 'overdue';
    });
  }

  function getPendingTasksByPendingFilter(tasks) {
    return getTasksByPendingFilter(tasks, employeePendingFilter || 'today');
  }

  function renderEmployeeTasks(tasks) {
    const titles = {
      all: 'Minhas tarefas',
      today: 'Hoje',
      pending: 'Pendentes',
      doing: 'Em andamento',
      overdue: 'Atrasadas',
      next: 'Próximos dias',
      done: 'Concluídas',
    };
    const mode = typeof employeeViewMode === 'undefined' ? 'list' : employeeViewMode;
    const search = typeof taskSearch === 'undefined' ? '' : String(taskSearch || '').trim();
    let body;
    if (mode === 'board') body = renderTaskBoard(currentEmployeeTasks.filter(task => matchesTaskSearch(task, search)));
    else if (mode === 'agenda') body = renderTaskAgenda(getOpenTasks(currentEmployeeTasks).filter(task => matchesTaskSearch(task, search)));
    else body = renderTaskGroups(tasks);
    const count = mode === 'list' ? tasks.length : null;
    const title = mode === 'board' ? 'Quadro' : mode === 'agenda' ? 'Agenda' : (titles[employeeTaskFilter] || 'Minhas tarefas');

    $('#employeeTasks').innerHTML = `
      <section class="task-list-panel view-${mode}">
        <div class="employee-list-header">
          <h2>${title}${count !== null ? `<span class="count-pill">${count}</span>` : ''}</h2>
          ${search ? `<button type="button" class="filter-chip" data-clear-search>Busca: “${escapeHtml(search)}” ${icon('x')}<span class="sr-only">Limpar busca</span></button>` : ''}
        </div>
        ${body}
      </section>
    `;

    $$('#employeeTasks [data-clear-search]').forEach(button => button.addEventListener('click', () => {
      $('#clearTaskFilters').click();
      const global = $('#globalSearch');
      if (global) global.value = '';
    }));
    const all = currentEmployeeTasks.concat(tasks);
    $$('.taskDetailsBtn').forEach((button) => {
      button.addEventListener('click', () => openTaskDetails(all.find((task) => task.id === button.dataset.taskId)));
    });
    $$('.deleteOwnTaskBtn').forEach(button=>button.addEventListener('click',()=>deleteOwnTask(button.dataset.taskId)));
    $$('.forwardTaskBtn').forEach(button=>button.addEventListener('click',()=>openForwardTask(button.dataset.taskId)));
    $$('.editOwnTaskBtn').forEach(button => button.addEventListener('click', () => openOwnTaskEditor(button.dataset.taskId)));
    $$('.statusBtn').forEach((button) => {
      button.addEventListener('click', () => {
        changeStatus(button.dataset.taskId, button.dataset.status);
      });
    });
    $$('.pending-subfilter-btn').forEach((button) => {
      button.addEventListener('click', () => {
        employeePendingFilter = button.dataset.pendingFilter || 'today';
        renderEmployeeTasks(applyEmployeeTaskFilter(currentEmployeeTasks));
      });
    });
  }

  function renderPendingSubfilters() {
    const counts = {
      today: getTasksByPendingFilter(currentEmployeeTasks, 'today').length,
      overdue: getTasksByPendingFilter(currentEmployeeTasks, 'overdue').length,
      next: getTasksByPendingFilter(currentEmployeeTasks, 'next').length,
    };
    const filters = [
      ['today', 'Hoje + atrasadas'],
      ['overdue', 'Atrasadas'],
      ['next', 'Próximos dias'],
    ];
    return `
      <div class="pending-subfilters">
        ${filters.map(([key, label]) => `
          <button class="pending-subfilter-btn ${employeePendingFilter === key ? 'is-active' : ''}" data-pending-filter="${key}">
            <span>${label}</span>
            <strong>${counts[key]}</strong>
          </button>
        `).join('')}
      </div>
    `;
  }

  function renderEmployeeTaskCard(task) {
    const done = task.status === 'Concluida';
    const doing = task.status === 'Em Andamento';
    const id = escapeHtml(task.id);
    const fromSomeoneElse = task.criadoPor && normalizeEmailClient(task.criadoPor) !== normalizeEmailClient(currentUser?.email);
    const sender = taskSenderName(task);
    const quick = task.status === 'Pendente'
      ? `<button type="button" class="statusBtn row-quick" data-task-id="${id}" data-status="Em Andamento">${icon('play')}Iniciar</button>`
      : doing ? `<button type="button" class="statusBtn row-quick is-finish" data-task-id="${id}" data-status="Concluida">${icon('check')}Concluir</button>` : '';
    return `<article class="employee-task-row ${done ? 'is-done' : doing ? 'is-progress' : ''}" data-task-id="${id}">
      <button type="button" class="statusBtn task-check ${done ? 'checked' : ''}" data-task-id="${id}" data-status="${done ? 'Pendente' : 'Concluida'}" aria-label="${done ? 'Reabrir' : 'Concluir'}: ${escapeHtml(task.titulo)}" title="${done ? 'Reabrir tarefa' : 'Concluir tarefa'}">${icon('check')}</button>
      <div class="task-row-content"><button type="button" class="taskDetailsBtn employee-task-title" data-task-id="${id}">${escapeHtml(task.titulo)}</button>
      ${task.descricao ? `<div class="employee-task-description">${taskDescriptionHtml(task.descricao)}</div>` : ''}</div>
      <div class="task-meta">${done ? `<span class="due-chip done">${icon('check')}${escapeHtml(task.dataConclusao ? 'Concluída ' + task.dataConclusao : 'Concluída')}</span>` : dueChip(task)}${priorityBadge(task.prioridade)}${doing ? statusBadge(task.status) : ''}${task.tipo === 'Diaria' ? `<span class="meta-icon" title="Tarefa diária">${icon('repeat')}<span class="sr-only">Diária</span></span>` : ''}${fromSomeoneElse ? `<span class="task-sender" title="Enviada por ${escapeHtml(sender)}">${avatarHtml(sender, 'sm')}<span class="sr-only">Enviada por ${escapeHtml(sender)}</span></span>` : ''}</div>
      <div class="task-row-actions">${quick}<details class="task-menu"><summary aria-label="Ações: ${escapeHtml(task.titulo)}" title="Mais ações">${icon('more')}</summary><div class="task-menu-popover">${canEditOwnTask(task) ? `<button type="button" class="editOwnTaskBtn employee-action-btn" data-task-id="${id}">Editar tarefa</button>` : ''}${renderEmployeeActionButtons(task)}${hasTaskPermission('encaminharTarefas') ? `<button type="button" class="forwardTaskBtn employee-action-btn" data-task-id="${id}">Encaminhar</button>` : ''}<button type="button" class="taskDetailsBtn employee-action-btn" data-task-id="${id}">Ver detalhes</button>${hasTaskPermission('excluirTarefas') ? `<button type="button" class="deleteOwnTaskBtn employee-action-btn is-danger" data-task-id="${id}">Excluir tarefa</button>` : ''}</div></details></div>
    </article>`;
  }

  function renderEmployeeActionButtons(task) {
    const id = escapeHtml(task.id);
    if (task.status === 'Pendente') {
      return `
        <button type="button" class="statusBtn employee-action-btn is-start" data-task-id="${id}" data-status="Em Andamento">Começar</button>
        <button type="button" class="statusBtn employee-action-btn is-finish" data-task-id="${id}" data-status="Concluida">Concluir</button>
      `;
    }

    if (task.status === 'Em Andamento') {
      return `
        <button type="button" class="statusBtn employee-action-btn is-start" data-task-id="${id}" data-status="Pendente">Voltar para pendente</button>
        <button type="button" class="statusBtn employee-action-btn is-finish" data-task-id="${id}" data-status="Concluida">Concluir</button>
      `;
    }

    return `
      <button type="button" class="statusBtn employee-action-btn is-redo" data-task-id="${id}" data-status="Pendente">Reabrir</button>
    `;
  }

  function getTasksForDueColumn(tasks, columnKey) {
    return tasks
      .filter((task) => {
        if (columnKey === 'done') return task.status === 'Concluida';
        if (task.status === 'Concluida') return false;

        const dueKey = getTaskDueKey(task);
        return dueKey === columnKey;
      })
      .sort((a, b) => {
        if (columnKey === 'done') return getCompletedSortValue(b) - getCompletedSortValue(a);
        return getStatusWeight(a.status) - getStatusWeight(b.status);
      });
  }

  function getTaskDueKey(task) {
    if (!task.dataPrazo) return 'next';

    const todayKey = toDateKey(new Date());
    if (task.dataPrazo < todayKey) return 'overdue';
    if (task.dataPrazo === todayKey) return 'today';
    return 'next';
  }

  function formatDueLabel(task) {
    if (!task.dataPrazo) return 'Sem prazo';
    if (task.status === 'Concluida') return formatTaskSchedule(task);
    if (getTaskDueKey(task) === 'today') return 'Hoje' + (task.horarioPrazo ? ' às ' + task.horarioPrazo : '');
    return (getTaskDueKey(task) === 'overdue' ? 'Atrasada · ' : '') + formatTaskSchedule(task);
  }

  function getStatusWeight(status) {
    if (status === 'Em Andamento') return 0;
    if (status === 'Pendente') return 1;
    return 2;
  }

  async function changeStatus(taskId, status, completionNote = '') {
    await callServer('updateTaskStatus', taskId, status, currentUser.email, completionNote);
    showToast('Status atualizado.');
    await loadEmployee(false);
  }

  async function openTaskDetails(task) {
    selectedTask = task;
    $('#detailsHistory').open=false;
    $('#detailsChecklistCount').textContent='';
    for(const id of ['checklistList','commentsList','historyList']) $('#'+id).innerHTML='<p class="details-empty">Carregando…</p>';
    $('#detailsMeta').innerHTML=`<div><span>Status</span>${statusBadge(task.status)}</div><div><span>Prioridade</span>${priorityBadge(task.prioridade)}</div><div><span>Prazo</span><strong>${escapeHtml(formatTaskSchedule(task))}</strong></div>`;
    $('#detailsTitle').textContent = task.titulo;
    $('#detailsDescription').textContent = task.descricao || 'Nenhuma descrição adicionada.';
    $('#detailsSender').textContent = 'Enviada por: ' + taskSenderName(task) + (task.atribuidoParaNome ? ' · Para: ' + task.atribuidoParaNome : '');
    const isOwnAssignedTask = normalizeEmailClient(task.atribuidoPara) === normalizeEmailClient(currentUser.email);
    openModal('detailsModal');
    await Promise.all([
      loadComments(task.id),
      loadChecklist(task.id),
      loadHistory(task.id),
    ]);
  }

  function canRequestAdmin() {
    return hasTaskPermission('criarParaOutros');
  }

  async function loadComments(taskId) {
    const comments = await callServer('getTaskComments', taskId);
    if(selectedTask?.id!==taskId)return;
    $('#commentsList').innerHTML = comments.map((comment) => `
      <div class="comment-item">
        ${avatarHtml(comment.autorNome || comment.autorEmail, 'sm')}
        <div><p class="item-meta"><strong>${escapeHtml(comment.autorNome || comment.autorEmail)}</strong> · ${escapeHtml(comment.dataHora)}</p>
        <p class="item-text">${escapeHtml(comment.mensagem)}</p></div>
      </div>
    `).join('') || '<p class="details-empty">Nenhum comentário ainda.</p>';
  }

  async function handleAddComment(event) {
    event.preventDefault();
    const form = event.target;
    await callServer('addComment', selectedTask.id, form.mensagem.value, currentUser.email);
    form.reset();
    await Promise.all([loadComments(selectedTask.id), loadHistory(selectedTask.id)]);
  }

  async function loadChecklist(taskId) {
    const checklist = await callServer('getTaskChecklist', taskId);
    if(selectedTask?.id!==taskId)return;
    $('#detailsChecklistCount').textContent=checklist.length ? `${checklist.filter(item=>item.concluido).length} de ${checklist.length} concluídos` : '';
    $('#checklistList').innerHTML = checklist.map((item) => `
      <label class="checklist-item ${item.concluido ? 'is-done' : ''}">
        <input class="checklistToggle" aria-label="${escapeHtml(item.titulo)}" type="checkbox" data-item-id="${escapeHtml(item.id)}" ${item.concluido ? 'checked' : ''}>
        <span>${escapeHtml(item.titulo)}</span>
        <button type="button" class="deleteChecklistBtn icon-btn icon-btn-sm" data-item-id="${escapeHtml(item.id)}" aria-label="Excluir item ${escapeHtml(item.titulo)}" title="Excluir item">${icon('x')}</button>
      </label>
    `).join('') || '<p class="details-empty">Adicione itens para acompanhar a execução.</p>';

    $$('.checklistToggle').forEach((input) => {
      input.addEventListener('change', async () => {
        await callServer('updateChecklistItem', input.dataset.itemId, input.checked, currentUser.email);
        await Promise.all([loadChecklist(taskId), loadHistory(taskId)]);
      });
    });
    $$('.deleteChecklistBtn').forEach((button) => {
      button.addEventListener('click', async () => {
        await callServer('deleteChecklistItem', button.dataset.itemId, currentUser.email);
        await Promise.all([loadChecklist(taskId), loadHistory(taskId)]);
      });
    });
  }

  async function loadHistory(taskId) {
    const history = await callServer('getTaskHistory', taskId);
    if(selectedTask?.id!==taskId)return;
    $('#historyList').innerHTML = history.map((item) => `
      <div class="history-item">
        <p class="item-meta">${escapeHtml(item.dataHora)} · ${escapeHtml(item.autorNome || item.autorEmail)}</p>
        <p class="item-text"><strong>${escapeHtml(item.acao)}</strong>${item.detalhes ? ' — ' + escapeHtml(item.detalhes) : ''}</p>
      </div>
    `).join('') || '<p class="details-empty">Nenhuma alteração registrada.</p>';
  }

  async function handleAddChecklistItem(event) {
    event.preventDefault();
    const form = event.target;
    await callServer('addChecklistItem', selectedTask.id, form.titulo.value, currentUser.email);
    form.reset();
    await Promise.all([loadChecklist(selectedTask.id), loadHistory(selectedTask.id)]);
  }

  async function handleCreateTemplate(event) {
    event.preventDefault();
    await callServer('createDailyTemplate', formToObject(event.target));
    event.target.reset();
    closeModals();
    showToast('Modelo diario criado.');
  }

  async function handleCreateEmployeeTemplate(event) {
    event.preventDefault();
    if (!canCreateRecurringTasks()) {
      showToast('Peça ao administrador para liberar a criação de tarefas repetitivas.');
      return;
    }
    await callServer('createEmployeeDailyTemplate', formToObject(event.target), currentUser.email);
    event.target.reset();
    closeModals();
    showToast('Tarefa diária criada.');
    await loadEmployeeTemplates();
    await loadEmployee(false);
  }

  function canEditOwnTask(task) {
    const email = String(currentUser?.email || '').trim().toLowerCase();
    return hasTaskPermission('editarTarefas') && !!email && task?.atribuidoPara === email;
  }

  function resetOwnTaskForm() {
    recipientLoadVersion++;
    $('#employeeTaskForm').reset();
    $('#employeeRecipientField').classList.add('hidden');
    $('#employeeRecipient').disabled = true;
    $('#employeeRecipient').innerHTML = '<option value="">Para mim</option>';
    $('#employeeTaskForm').elements.id.value = '';
    setTimeField($('#employeeTaskForm'), 'horarioPrazo', '');
    $('#employeeTaskTitle').textContent = 'Nova tarefa';
    $('#employeeTaskHint').textContent = 'Escolha o responsável, o prazo e a repetição.';
    $('#employeeTaskEditFields').hidden = true;
    $('#employeeTaskError').classList.add('hidden');
    updateEmployeeRecurrence();
  }

  function updateEmployeeRecurrence() {
    const form = $('#employeeTaskForm');
    const editing = !!form.elements.id.value;
    const allowed = canCreateRecurringTasks() && !editing;
    const select = $('#employeeRepeat');
    if (!allowed) select.value = 'none';
    $('#employeeRecurrenceFields').hidden = !allowed;
    const recurring = allowed && select.value !== 'none';
    form.elements.dataPrazo.disabled = recurring;
    form.elements.dataPrazo.required = !recurring;
    form.elements.dataPrazo.hidden = recurring;
    const dateLabel = form.elements.dataPrazo.closest('label');
    if (dateLabel) dateLabel.hidden = recurring;
    $('#employeeRepeatWeekdayField').hidden = !recurring || select.value !== 'weekly';
    $('#employeeRepeatDaysField').hidden = !recurring || select.value !== 'custom';
  }

  function openOwnTaskEditor(taskId) {
    const task = currentEmployeeTasks.find(item => item.id === taskId);
    if (!canEditOwnTask(task)) return;
    resetOwnTaskForm();
    const form = $('#employeeTaskForm');
    for (const key of ['id','titulo','descricao','prioridade','dataPrazo','status','obsConclusao']) form.elements[key].value = task[key] || '';
    updateEmployeeRecurrence();
    setTimeField(form, 'horarioPrazo', task.horarioPrazo || '');
    $('#employeeTaskTitle').textContent = 'Editar minha tarefa';
    $('#employeeTaskHint').textContent = task.tipo === 'Diaria' ? 'As alterações valem somente para esta tarefa, sem mudar a programação das próximas.' : 'Seu cadastro permite editar as tarefas atribuídas a você.';
    $('#employeeTaskEditFields').hidden = false;
    closeModals(); openModal('employeeTaskModal');
  }

  async function handleCreateEmployeeTask(event) {
    event.preventDefault();
    if (ownTaskSavePending) return;
    const form = event.target, data = formToObject(form), errorBox = $('#employeeTaskError');
    const button = form.querySelector('button[type="submit"]');
    errorBox.classList.add('hidden');
    ownTaskSavePending = true; button.disabled = true; button.textContent = 'Salvando…';
    try {
      if (data.id) await callServer('updateOwnTask', data.id, data, currentUser.email);
      else if ($('#employeeRepeat').value !== 'none') {
        if (!canCreateRecurringTasks()) throw new Error('Seu cadastro não permite criar tarefas repetitivas.');
        data.diasSemana = creatorRepeatDays($('#employeeRepeat').value, $('#employeeRepeatWeekday').value,
          Array.from(form.querySelectorAll('[name=employeeRepeatDays]:checked'), input => input.value));
        data.criarHoje = 'true';
        await callServer('createEmployeeDailyTemplate', data, currentUser.email);
      }
      else if (data.recipientId) await callServer('createAssignedTask', data, currentUser.email);
      else await callServer('createEmployeeTask', data, currentUser.email);
    } catch(error) {
      errorBox.textContent = error.message || 'Não foi possível salvar. Seus dados continuam no formulário.';
      errorBox.classList.remove('hidden'); return;
    } finally { ownTaskSavePending = false; button.disabled = false; button.textContent = 'Salvar'; }
    const recurring = !data.id && $('#employeeRepeat').value !== 'none';
    form.reset();
    closeModals();
    showToast(data.id ? 'Tarefa atualizada.' : recurring ? 'Repetição criada para o responsável escolhido.' : 'Tarefa criada.');
    employeeTaskFilter = data.id && data.status === 'Concluida' ? 'done' : 'all'; taskSearch = ''; $('#taskSearch').value = '';
    await loadEmployee(false);
  }

  async function handleDeleteEmployeeTemplate(templateId) {
    const ok = confirm('Deseja excluir esta tarefa diária? As tarefas já criadas não serão apagadas.');
    if (!ok) return;

    await callServer('deleteEmployeeDailyTemplate', templateId, currentUser.email);
    showToast('Tarefa diária excluída.');
    await loadEmployeeTemplates();
  }

  async function handleRegisterUser(event) {
    event.preventDefault();
    const data = formToObject(event.target);
    data.permissoes=Object.fromEntries(TASK_PERMISSION_KEYS.map(key=>[key,event.target.elements[key].checked]));
    data.destinatariosPermitidos=Array.from(event.target.querySelectorAll('[name=recipientPermission]:checked'),input=>input.value);
    if (data.id) {
      const updatedUser = await callServer('updateUser', data.id, data);
      if (normalizeEmailClient(data.emailOriginal || currentUser.email) === normalizeEmailClient(currentUser.email)) {
        currentUser = { ...currentUser, ...updatedUser };
        if (updatedUser.token) authToken = updatedUser.token;
        saveSessionLogin(updatedUser.email);
        renderUserChip();
      }
      showToast('Usuário atualizado.');
    } else {
      await callServer('registerUser', data);
      showToast('Usuário cadastrado.');
    }
    event.target.reset();
    closeModals();
    await loadAdmin();
  }

  async function handleDeleteUser(userId, userName) {
    const ok = confirm(`Deseja excluir o usuário ${userName || ''}? Ele não conseguirá mais entrar, e os modelos diários dele serão removidos.`);
    if (!ok) return;

    await callServer('deleteUser', userId, currentUser.email);
    showToast('Usuário excluído.');
    await loadAdmin();
  }

  async function handleCreateWorkspace(event) {
    event.preventDefault();
    await callServer('createWorkspace', formToObject(event.target));
    event.target.reset();
    closeModals();
    showToast('Workspace cadastrado.');
    await loadAdmin();
  }

  function formToObject(form) {
    syncTimeFields(form);
    const data = {};
    const formData = new FormData(form);
    for (const [key, value] of formData.entries()) {
      data[key] = data[key] ? `${data[key]},${value}` : value;
    }
    return data;
  }

  function initTimeSelectors() {
    $$('.time-select').forEach((container) => {
      const hour = container.querySelector('[data-time-hour]');
      const minute = container.querySelector('[data-time-minute]');
      const hidden = container.querySelector('input[type="hidden"]');
      if (!hour || !minute || !hidden) return;

      hour.innerHTML = '<option value="">Hora</option>' + Array.from({ length: 24 }, (_, index) => {
        const value = String(index).padStart(2, '0');
        return `<option value="${value}">${value}</option>`;
      }).join('');
      minute.innerHTML = '<option value="">Min</option>' + Array.from({ length: 60 }, (_, index) => String(index).padStart(2, '0')).map((value) => `<option value="${value}">${value}</option>`).join('');

      const sync = () => {
        hidden.value = hour.value && minute.value ? `${hour.value}:${minute.value}` : '';
      };
      hour.addEventListener('change', sync);
      minute.addEventListener('change', sync);
    });
  }

  function setTimeField(form, fieldName, value) {
    const hidden = form.elements[fieldName];
    if (hidden) hidden.value = value || '';
    const container = form.querySelector(`.time-select[data-time-field="${fieldName}"]`);
    if (!container) return;
    const [hourValue = '', minuteValue = ''] = String(value || '').split(':');
    const hour = container.querySelector('[data-time-hour]');
    const minute = container.querySelector('[data-time-minute]');
    if (hour) hour.value = hourValue;
    if (minute) minute.value = minuteValue;
  }

  function syncTimeFields(form) {
    form.querySelectorAll('.time-select').forEach((container) => {
      const hidden = container.querySelector('input[type="hidden"]');
      const hour = container.querySelector('[data-time-hour]');
      const minute = container.querySelector('[data-time-minute]');
      if (!hidden || !hour || !minute) return;
      hidden.value = hour.value && minute.value ? `${hour.value}:${minute.value}` : '';
    });
  }

  function openModal(id) {
    const existing = $$('.modal').some(modal => !modal.classList.contains('hidden'));
    if (!existing) modalReturnFocus = document.activeElement;
    $$('.modal').forEach(modal => modal.classList.add('hidden'));
    const modal = $('#' + id); modal.classList.remove('hidden');
    document.body.classList.add('modal-open');
    requestAnimationFrame(() => modal.querySelector('input:not([type=hidden]), textarea, select, button')?.focus());
  }

  function closeModals() {
    if (forwardingTask || taskSavePending || ownTaskSavePending || (typeof recurrenceSaving !== 'undefined' && recurrenceSaving)) return;
    $$('.modal').forEach(modal => modal.classList.add('hidden'));
    document.body.classList.remove('modal-open');
    if (modalReturnFocus?.isConnected) modalReturnFocus.focus();
  }

  function showToast(message) {
    const toast = $('#toast');
    toast.textContent = message;
    toast.classList.remove('hidden');
    setTimeout(() => toast.classList.add('hidden'), 2500);
  }

  function maybeShowNotificationPrompt() {
    if (typeof pwaIos === 'function' && (pwaIos() || pwaStandalone())) return;
    if (!('Notification' in window)) return;
    if (Notification.permission === 'granted') {
      localStorage.setItem(NOTIFICATION_PROMPT_KEY, 'true');
      return;
    }

    if (sessionStorage.getItem(NOTIFICATION_PROMPT_KEY) === 'true') return;

    openModal('notificationPromptModal');
  }

  async function prepareNotifications(askPermission = false) {
    unlockNotificationSound();

    if (askPermission && 'Notification' in window && Notification.permission === 'default') {
      try {
        const permission = await Notification.requestPermission();
        if (permission !== 'granted') {
          showTaskAlert('Aviso dentro do painel ativo', 'O navegador não liberou notificações externas, mas o alerta na tela e o som continuam funcionando com a página aberta.');
        }
        return permission;
      } catch (error) {
        console.log('Permissão de notificação não concedida.', error);
      }
    }

    if (askPermission && 'Notification' in window && Notification.permission === 'denied') {
      showTaskAlert('Notificações bloqueadas no navegador', 'Clique no cadeado da barra de endereço, libere as notificações para este site e recarregue o painel.');
    }

    return 'Notification' in window ? Notification.permission : 'unsupported';
  }

  function startEmployeePolling() {
    stopEmployeePolling();
    employeePollTimer = setInterval(async () => {
      if (!currentUser || $('#employeeView').classList.contains('hidden')) return;
      if ($$('.modal').some(modal => !modal.classList.contains('hidden')) || $('.task-menu[open]')) return;
      try {
        await loadEmployee(false);
      } catch (error) {
        console.log('Falha ao buscar novas tarefas.', error);
      }
    }, 5000);
  }

  function stopEmployeePolling() {
    if (employeePollTimer) {
      clearInterval(employeePollTimer);
      employeePollTimer = null;
    }
    knownEmployeeTaskIds = new Set();
    employeeTasksBootstrapped = false;
    knownRequestStatuses = new Map();
    requestStatusBootstrapped = false;
  }

  function notifyNewEmployeeTasks(tasks, isInitialLoad) {
    const incomingIds = new Set(tasks.map((task) => task.id));

    if (isInitialLoad || !employeeTasksBootstrapped) {
      knownEmployeeTaskIds = incomingIds;
      employeeTasksBootstrapped = true;
      return;
    }

    const newTasks = tasks.filter((task) => !knownEmployeeTaskIds.has(task.id));
    knownEmployeeTaskIds = incomingIds;

    newTasks.forEach((task) => {
      startTitleAlert();
      showTaskAlert('Nova tarefa recebida', task.titulo);
      playNotificationSound();
      showBrowserNotification(task);
    });
  }

  function notifyRequestStatusChanges(requests, isInitialLoad) {
    if (!canRequestAdmin()) return;
    const activeStatuses = new Map(requests.map((task) => [task.id, task.status]));

    if (isInitialLoad || !requestStatusBootstrapped) {
      knownRequestStatuses = activeStatuses;
      requestStatusBootstrapped = true;
      return;
    }

    requests.forEach((task) => {
      const oldStatus = knownRequestStatuses.get(task.id);
      if (oldStatus && oldStatus !== task.status) {
        const message = `${task.titulo} agora esta ${task.status}.`;
        startTitleAlert('Tarefa atualizada!');
        showTaskAlert('Tarefa enviada atualizada', message);
        playNotificationSound();
        showBrowserStatusNotification('Tarefa enviada atualizada', message, `tarefa-enviada-${task.id}-${task.status}`);
      }
      knownRequestStatuses.set(task.id, task.status);
    });
  }

  function notifyAdminCompletionNotes(tasks) {
    if (!currentUser || currentUser.perfil !== 'Admin') return;
    const notedTasks = tasks.filter((task) => task.obsConclusao);
    const currentKeys = new Set(notedTasks.map((task) => `${task.id}:${task.obsConclusao}`));

    if (!adminCompletionObsBootstrapped) {
      knownAdminCompletionObs = currentKeys;
      adminCompletionObsBootstrapped = true;
      return;
    }

    notedTasks.forEach((task) => {
      const key = `${task.id}:${task.obsConclusao}`;
      if (knownAdminCompletionObs.has(key)) return;
      knownAdminCompletionObs.add(key);
      const message = `${task.titulo}: ${task.obsConclusao}`;
      startTitleAlert('Obs de conclusao!');
      showTaskAlert('Observação ao concluir tarefa', message);
      playNotificationSound();
      showBrowserStatusNotification('Observação ao concluir tarefa', message, `obs-${task.id}`);
    });
  }

  function startTitleAlert(label = 'Nova tarefa!') {
    titleAlertLabel = label;
    unreadTaskNotifications += 1;
    setBrowserAttentionTitle();
    setFaviconBadge(unreadTaskNotifications);
    if (titleAlertTimer) return;

    let visible = false;
    titleAlertTimer = setInterval(() => {
      visible = !visible;
      setDocumentTitle(visible ? `(${unreadTaskNotifications}) ${titleAlertLabel}` : originalPageTitle);
    }, 1000);
  }

  function clearTitleAlert() {
    unreadTaskNotifications = 0;
    if (titleAlertTimer) {
      clearInterval(titleAlertTimer);
      titleAlertTimer = null;
    }
    setDocumentTitle(originalPageTitle);
    clearFaviconBadge();
  }

  function setBrowserAttentionTitle() {
    setDocumentTitle(`(${unreadTaskNotifications}) ${titleAlertLabel}`);
  }

  function setDocumentTitle(title) {
    document.title = title;

    try {
      if (window.parent && window.parent !== window) window.parent.document.title = title;
    } catch (error) {}

    try {
      if (window.top && window.top !== window) window.top.document.title = title;
    } catch (error) {}
  }

  function setFaviconBadge(count) {
    const favicon = getFaviconElement();
    if (!originalFaviconHref) originalFaviconHref = favicon.href || '';

    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 64;
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, 64, 64);
    ctx.fillStyle = '#ef4444';
    ctx.beginPath();
    ctx.arc(44, 20, 18, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 22px Arial';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(Math.min(count, 9)), 44, 20);

    favicon.href = canvas.toDataURL('image/png');
  }

  function clearFaviconBadge() {
    const favicon = getFaviconElement();
    if (originalFaviconHref) {
      favicon.href = originalFaviconHref;
    }
  }

  function getFaviconElement() {
    let favicon = document.querySelector('link[rel="icon"]');
    if (!favicon) {
      favicon = document.createElement('link');
      favicon.rel = 'icon';
      document.head.appendChild(favicon);
    }
    return favicon;
  }

  function showTaskAlert(title, message) {
    let alert = $('#taskAlert');
    if (!alert) {
      alert = document.createElement('div');
      alert.id = 'taskAlert';
      alert.className = 'task-alert hidden';
      alert.setAttribute('role', 'status');
      document.body.appendChild(alert);
    }

    alert.onclick = null;
    alert.innerHTML = `
      <span class="task-alert-icon">${icon('bell')}</span>
      <div><p class="task-alert-title">${escapeHtml(title)}</p><p class="task-alert-text">${escapeHtml(message)}</p></div>
    `;
    alert.classList.remove('hidden');
    setTimeout(() => alert.classList.add('hidden'), 7000);
  }

  function showBrowserNotification(task) {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    const options = {
      body: `${task.titulo} - Prazo: ${formatTaskSchedule(task)}`,
      tag: `task-${task.id}`,
      data: { url: '/?task=' + encodeURIComponent(task.id) },
    };
    if (typeof pwaNotify === 'function') { void pwaNotify('Nova tarefa recebida',options); return; }
    if (typeof pwaRegistration !== 'undefined' && pwaRegistration) pwaRegistration.showNotification('Nova tarefa recebida',options).catch(()=>{});
    else { try { new Notification('Nova tarefa recebida',options); } catch {} }
  }

  function showBrowserStatusNotification(title, body, tag) {
    if (typeof pwaPushActive !== 'undefined' && pwaPushActive) return;
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    if (typeof pwaRegistration !== 'undefined' && pwaRegistration) pwaRegistration.showNotification(title,{body,tag}).catch(()=>{});
    else { try { new Notification(title, { body, tag }); } catch {} }
  }

  function unlockNotificationSound() {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return;

    if (!audioContext) audioContext = new AudioContext();
    if (audioContext.state === 'suspended') {
      audioContext.resume().catch(() => {});
    }
  }

  function playLegacyNotificationSound(volume = 70, offset = 0) {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return;

    if (!audioContext) audioContext = new AudioContext();
    if (audioContext.state === 'suspended') {
      audioContext.resume().catch(() => {});
    }

    const now = audioContext.currentTime + offset;
    playTone(now, 740, 0.2, 0.45 * volume / 70);
    playTone(now + 0.22, 988, 0.22, 0.55 * volume / 70);
    playTone(now + 0.48, 1319, 0.28, 0.5 * volume / 70);
  }

  function playTone(startTime, frequency, duration, volume) {
    const oscillator = audioContext.createOscillator();
    const gain = audioContext.createGain();

    oscillator.type = 'sine';
    oscillator.frequency.setValueAtTime(frequency, startTime);
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.exponentialRampToValueAtTime(volume, startTime + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    oscillator.connect(gain);
    gain.connect(audioContext.destination);
    trackNotificationNode(oscillator);
    oscillator.start(startTime);
    oscillator.stop(startTime + duration + 0.02);
  }

  function priorityBadge(priority) {
    const key = ['Baixa','Media','Alta','Urgente'].includes(priority) ? priority : 'Media';
    return `<span class="badge priority priority-${key.toLowerCase()}"><i class="dot" aria-hidden="true"></i>${escapeHtml(displayPriority(key))}</span>`;
  }

  function displayPriority(priority) {
    return { Baixa:'Baixa', Media:'Média', Alta:'Alta', Urgente:'Urgente' }[priority] || priority || 'Média';
  }

  function displayStatus(status) {
    return { Pendente:'Pendente', 'Em Andamento':'Em andamento', Concluida:'Concluída' }[status] || status || 'Pendente';
  }

  function statusBadge(status) {
    const key = { Pendente:'pending', 'Em Andamento':'progress', Concluida:'done' }[status] || 'pending';
    return `<span class="badge status status-${key}">${escapeHtml(displayStatus(status))}</span>`;
  }

  function icon(name) {
    return `<svg class="i" aria-hidden="true"><use href="#i-${name}"/></svg>`;
  }

  function personInitials(name) {
    const words = String(name || '?').replace(/@.*/, '').split(/[\s._-]+/).filter(Boolean);
    return ((words[0]?.[0] || '?') + (words.length > 1 ? words.at(-1)[0] : '')).toUpperCase();
  }

  function avatarHtml(name, size = '') {
    const text = String(name || '?');
    let hue = 0;
    for (const char of text) hue = (hue * 31 + char.charCodeAt(0)) % 360;
    return `<span class="avatar ${size ? 'avatar-' + size : ''}" style="--avatar-hue:${hue}" aria-hidden="true">${escapeHtml(personInitials(text))}</span>`;
  }

  function dueChip(task) {
    if (!task.dataPrazo) return `<span class="due-chip">${icon('calendar')}Sem prazo</span>`;
    return `<span class="due-chip ${getTaskDueKey(task)}" title="${escapeHtml(formatTaskSchedule(task))}">${icon('clock')}${escapeHtml(formatRelativeDue(task))}</span>`;
  }

  // "Ontem, 10:00", "Hoje, 14:00", "Amanhã", "Sex, 09:30" ou "05/01".
  function formatRelativeDue(task, now = new Date()) {
    if (!task.dataPrazo) return 'Sem prazo';
    const [year, month, day] = String(task.dataPrazo).split('-').map(Number);
    const due = Date.UTC(year, month - 1, day);
    const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
    const diff = Math.round((due - today) / 86400000);
    const time = task.horarioPrazo ? ', ' + task.horarioPrazo : '';
    if (diff === 0) return 'Hoje' + time;
    if (diff === -1) return 'Ontem' + time;
    if (diff === 1) return 'Amanhã' + time;
    if (diff > 1 && diff < 7) return ['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'][new Date(due).getUTCDay()] + time;
    const label = String(day).padStart(2, '0') + '/' + String(month).padStart(2, '0') + (year !== now.getFullYear() ? '/' + year : '');
    return label + time;
  }

  function renderUserChip() {
    if (!currentUser) return;
    setText('#userName', currentUser.nome || currentUser.email);
    setText('#userInfo', (currentUser.perfil === 'Admin' ? 'Admin' : 'Colaborador') + ' · ' + (currentUser.workspace || ''));
    setText('#userMenuEmail', currentUser.email || '');
    const avatar = $('#userAvatar');
    if (avatar) avatar.outerHTML = avatarHtml(currentUser.nome || currentUser.email).replace('<span class="avatar ', '<span id="userAvatar" class="avatar ');
    $('[data-mobile-nav="admin"]')?.classList.toggle('hidden', currentUser.perfil !== 'Admin');
  }

  function escapeHtml(value) {
    return String(value ?? '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#039;');
  }

  function normalizeEmailClient(email) {
    return String(email || '').trim().toLowerCase();
  }

  function taskSenderName(task) { return task.criadoPorNome || 'Autoria não registrada'; }
  function renderAnalystPermissions(selectedIds) {
    const form=$('#userForm');
    updateRecipientVisibility();
    const options=(adminData.usuarios || []).filter(user=>['Admin','Colaborador'].includes(user.perfil) && user.id!==form.elements.id.value);
    $('#analystRecipientOptions').innerHTML=options.map(user=>`<label class="recipient-permission"><input type="checkbox" name="recipientPermission" value="${escapeHtml(user.id)}" ${selectedIds.includes(user.id)?'checked':''}><span><strong>${escapeHtml(user.nome)}</strong><small>${escapeHtml(user.perfil)} · ${escapeHtml(user.workspace || '')}</small></span></label>`).join('') || '<p>Nenhum administrador ou colaborador disponível.</p>';
  }

  async function loadOwnTaskRecipients() {
    if (!canRequestAdmin()) return;
    const version = recipientLoadVersion, email = currentUser.email;
    try {
      const recipients = await callServer('getAllowedTaskRecipients', email);
      if (version !== recipientLoadVersion || currentUser?.email !== email || $('#employeeTaskForm').elements.id.value || !recipients.length) return;
      const select = $('#employeeRecipient');
      select.innerHTML = '<option value="">Para mim</option><optgroup label="Enviar para outra pessoa">' + recipients.map(person => '<option value="' + escapeHtml(person.id) + '">' + escapeHtml(person.nome) + ' · ' + escapeHtml(person.perfil) + '</option>').join('') + '</optgroup>';
      select.disabled = false;
      $('#employeeRecipientField').classList.remove('hidden');
    } catch { showToast('Não foi possível carregar as pessoas autorizadas. Feche e abra Nova tarefa para tentar novamente.'); }
  }

const TASK_PERMISSION_KEYS=['excluirTarefas','encaminharTarefas','criarParaOutros','editarTarefas','criarTarefasRepetitivas'];
function canCreateRecurringTasks() { return currentUser?.perfil === 'Admin' || hasTaskPermission('criarTarefasRepetitivas'); }
function hasTaskPermission(key) { return currentUser?.permissoes?.[key]===true; }
async function refreshCurrentPermissions() {
  const email=currentUser?.email;if(!email)return;
  const updated=await callServer('getCurrentUser');
  if(currentUser?.email===email && updated?.email===email) {
    currentUser={...currentUser,...updated};
    renderUserChip();
  }
}
async function deleteOwnTask(id) {
  if(!hasTaskPermission('excluirTarefas') || !confirm('Excluir esta tarefa?'))return;
  try {await callServer('deleteTask',id,currentUser.email);showToast('Tarefa excluída.');await loadEmployee(false);}
  catch(error){showToast(error.message);}
}
async function openForwardTask(id) {
  if(!hasTaskPermission('encaminharTarefas'))return;
  try {
    const people=await callServer('getForwardRecipients',currentUser.email);
    if(!people.length){showToast('Nenhuma pessoa autorizada para encaminhamento. Peça ao administrador para revisar seu cadastro.');return;}
    const form=$('#forwardTaskForm');form.reset();form.elements.taskId.value=id;
    form.elements.recipientId.innerHTML='<option value="">Selecione...</option>'+people.map(p=>`<option value="${escapeHtml(p.id)}">${escapeHtml(p.nome)}</option>`).join('');
    $('#forwardTaskError').classList.add('hidden');closeModals();openModal('forwardTaskModal');
  }catch(error){showToast(error.message);}
}
async function submitForwardTask(event) {
  event.preventDefault();if(forwardingTask)return;
  const form=event.target,button=form.querySelector('button[type=submit]');forwardingTask=true;button.disabled=true;
  try{await callServer('forwardTask',form.elements.taskId.value,form.elements.recipientId.value,currentUser.email);}
  catch(error){$('#forwardTaskError').textContent=error.message;$('#forwardTaskError').classList.remove('hidden');return;}
  finally{forwardingTask=false;button.disabled=false;}
  closeModals();showToast('Tarefa encaminhada.');await loadEmployee(false);
}

function updateRecipientVisibility() {
  const form=$('#userForm');
  $('#analystPermissions').hidden=!(form.elements.criarParaOutros.checked || form.elements.encaminharTarefas.checked);
}






