let completionNotifications = [];
let completionNotificationIds = null;
let completionPollBusy = false;

function resetCompletionNotifications() {
  completionNotificationIds = null;
  completionNotifications = [];
  $('#completionNotificationsPanel').classList.add('hidden');
  $('#completionNotificationsBtn').classList.add('hidden');
}

document.addEventListener('DOMContentLoaded', () => {
  $('#completionNotificationsBtn').addEventListener('click', () => {
    $('#completionNotificationsPanel').classList.toggle('hidden');
    void refreshCompletionNotifications();
  });
  setInterval(refreshCompletionNotifications, 10000);
});

  async function refreshCompletionNotifications() {
    if (!currentUser || currentUser.perfil !== 'Admin' || completionPollBusy) return;
    completionPollBusy = true;
    const email = currentUser.email;
    try {
      const items = await callServer('getCompletionNotifications', email);
      if (!currentUser || currentUser.email !== email) return;
      const firstLoad = completionNotificationIds === null;
      const fresh = items.filter((item) => !item.lida && completionNotificationIds && !completionNotificationIds.has(item.id));
      if (firstLoad && items.some((item) => !item.lida)) $('#completionNotificationsPanel').classList.remove('hidden');
      completionNotificationIds = new Set(items.map((item) => item.id));
      completionNotifications = items;
      $('#completionNotificationsBtn').classList.remove('hidden');
      $('#completionNotificationsCount').textContent = items.filter((item) => !item.lida).length;
      $('#completionNotificationsList').innerHTML = items.length ? items.map((item) => `
        <article class="completion-item ${item.lida ? '' : 'is-unread'}">
          <button type="button" data-completion-open="${escapeHtml(item.id)}" class="completion-open">
            ${typeof avatarHtml === 'function' ? avatarHtml(item.autor, 'sm') : ''}
            <span><strong>${escapeHtml(item.autor)} concluiu: ${escapeHtml(item.titulo)}</strong>
            <small>${escapeHtml(new Date(item.data_hora).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }))}${item.lida ? ' · Lida' : ''}</small>
            ${item.obs_conclusao ? `<em>${escapeHtml(item.obs_conclusao)}</em>` : ''}</span>
          </button>
          ${item.lida ? '' : `<button type="button" data-completion-read="${escapeHtml(item.id)}" class="text-button">Marcar como lida</button>`}
        </article>`).join('') : '<p class="details-empty">Nenhuma conclusão registrada hoje.</p>';
      $$('[data-completion-open]').forEach((button) => button.addEventListener('click', async () => {
        try {
          const item = completionNotifications.find((entry) => entry.id === button.dataset.completionOpen);
          const data = await callServer('getAdminDashboardData');
          const task = data.tasks.find((entry) => entry.id === item.task_id);
          if (!task) throw new Error('Tarefa não encontrada.');
          await openTaskDetails(task);
          await callServer('markCompletionRead', item.id, email);
          await refreshCompletionNotifications();
        } catch (error) { showTaskAlert('Não foi possível abrir a tarefa', error.message); }
      }));
      $$('[data-completion-read]').forEach((button) => button.addEventListener('click', async () => {
        try {
          await callServer('markCompletionRead', button.dataset.completionRead, email);
          await refreshCompletionNotifications();
        } catch (error) { showTaskAlert('Não foi possível marcar como lida', error.message); }
      }));
      if (fresh.length) {
        startTitleAlert('Tarefa concluída!');
        showTaskAlert('Tarefa concluída', `${fresh[0].autor}: ${fresh[0].titulo}. Veja no sino de conclusões.`);
        playNotificationSound();
        showBrowserStatusNotification('Tarefa concluída', `${fresh[0].autor}: ${fresh[0].titulo}`, `conclusao-${fresh[0].id}`);
      }
    } catch (error) { console.log('Falha ao carregar conclusões.', error); }
    finally { completionPollBusy = false; }
  }



