(() => {
  const sessionForm = document.getElementById('sessionForm');
  const ownerInput = document.getElementById('owner');
  const scriptSelect = document.getElementById('script');
  const createButton = document.getElementById('createSessionButton');
  const createButtonSpinner = createButton.querySelector('.spinner');
  const createButtonLabel = createButton.querySelector('.button-label');
  const refreshButton = document.getElementById('refreshButton');
  const statusMessage = document.getElementById('statusMessage');
  const emptyState = document.getElementById('emptyState');
  const sessionLists = document.querySelector('.session-lists');
  const sessionTableBody = document.getElementById('sessionTableBody');
  const sessionCards = document.getElementById('sessionCards');
  const heroGreeting = document.getElementById('heroGreeting');
  const metricActiveSessions = document.getElementById('metricActiveSessions');
  const metricAverageUptime = document.getElementById('metricAverageUptime');
  const metricLastUpdated = document.getElementById('metricLastUpdated');

  const dateFormatter = new Intl.DateTimeFormat('en-GB', {
    dateStyle: 'medium',
    timeStyle: 'short'
  });
  const timeFormatter = new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    minute: '2-digit'
  });
  const scriptLabels = {
    scriptA: 'Script A',
    scriptB: 'Script B'
  };
  const scriptBadgeClassMap = {
    scriptA: 'badge badge--accent',
    scriptB: 'badge badge--danger'
  };

  let sessions = [];
  let loadingCount = 0;
  let messageTimer = null;
  let lastUpdatedAt = null;

  function setGlobalLoading(isLoading) {
    if (isLoading) {
      loadingCount += 1;
    } else {
      loadingCount = Math.max(loadingCount - 1, 0);
    }

    const busy = loadingCount > 0;
    ownerInput.disabled = busy;
    if (scriptSelect) {
      scriptSelect.disabled = busy;
    }
    createButton.disabled = busy;
    refreshButton.disabled = busy;
    createButtonSpinner.hidden = !busy;
    createButtonLabel.textContent = busy ? 'Working...' : 'Launch Session';

    const stopButtons = document.querySelectorAll('[data-action="stop-session"]');
    stopButtons.forEach((button) => {
      // keep ability to stop while other operations pending by disabling only during global busy
      button.disabled = busy;
    });
  }

  async function withGlobalLoading(task) {
    setGlobalLoading(true);
    try {
      await task();
    } finally {
      setGlobalLoading(false);
    }
  }

  function showMessage(text, type = 'success') {
    statusMessage.textContent = text;
    statusMessage.classList.toggle('success', type === 'success');
    statusMessage.classList.toggle('error', type === 'error');
    statusMessage.hidden = false;

    if (messageTimer) {
      window.clearTimeout(messageTimer);
    }
    messageTimer = window.setTimeout(() => {
      statusMessage.hidden = true;
      statusMessage.textContent = '';
      messageTimer = null;
    }, 4000);
  }

  function updateGreeting() {
    if (!heroGreeting) {
      return;
    }
    const now = new Date();
    const hour = now.getHours();
    let message;
    if (hour < 5) {
      message = 'Running overnight';
    } else if (hour < 11) {
      message = 'Good morning';
    } else if (hour < 17) {
      message = 'Good afternoon';
    } else {
      message = 'Good evening';
    }
    heroGreeting.textContent = message;
  }

  function formatAverageUptimeMinutes(list) {
    if (!Array.isArray(list) || list.length === 0) {
      return null;
    }
    const now = Date.now();
    const totalMs = list.reduce((sum, session) => {
      const startedAt = Date.parse(session.createdAt);
      if (Number.isNaN(startedAt)) {
        return sum;
      }
      const diff = Math.max(now - startedAt, 0);
      return sum + diff;
    }, 0);
    return Math.round(totalMs / list.length / 60000);
  }

  function formatDuration(minutes) {
    if (minutes === null) {
      return '--';
    }
    if (minutes < 60) {
      return `${minutes} min`;
    }
    const hours = Math.floor(minutes / 60);
    const remainingMinutes = minutes % 60;
    if (remainingMinutes === 0) {
      return `${hours} hr`;
    }
    return `${hours} hr ${remainingMinutes} min`;
  }

  function updateMetrics() {
    if (metricActiveSessions) {
      metricActiveSessions.textContent = sessions.length.toString();
    }
    if (metricAverageUptime) {
      const minutes = formatAverageUptimeMinutes(sessions);
      metricAverageUptime.textContent = formatDuration(minutes);
    }
    if (metricLastUpdated) {
      metricLastUpdated.textContent = lastUpdatedAt ? timeFormatter.format(lastUpdatedAt) : '--:--';
    }
  }

  function makeInitials(name = '') {
    return (
      name
        .split(/\s+/)
        .filter(Boolean)
        .map((chunk) => chunk.charAt(0))
        .join('')
        .slice(0, 2)
        .toUpperCase() || 'NA'
    );
  }

  function formatSession(rawSession) {
    const scriptKey = Object.prototype.hasOwnProperty.call(scriptLabels, rawSession.script)
      ? rawSession.script
      : 'scriptA';
    const createdAt = new Date(rawSession.createdAt);
    const isValidDate = !Number.isNaN(createdAt.getTime());

    return {
      ...rawSession,
      script: scriptKey,
      scriptLabel: scriptLabels[scriptKey] || scriptKey,
      scriptBadgeClass: scriptBadgeClassMap[scriptKey] || 'badge',
      ownerInitials: makeInitials(rawSession.owner),
      createdAtDisplay: isValidDate ? dateFormatter.format(createdAt) : '--',
      createdAtIso: isValidDate ? createdAt.toISOString() : ''
    };
  }

  function renderSessions() {
    sessionTableBody.innerHTML = '';
    sessionCards.innerHTML = '';

    if (sessions.length === 0) {
      updateMetrics();
      emptyState.hidden = false;
      sessionLists.hidden = true;
      return;
    }

    emptyState.hidden = true;
    sessionLists.hidden = false;

    sessions.forEach((session) => {
      const row = document.createElement('tr');
      row.innerHTML = `
        <td>
          <div class="owner-cell">
            <span class="avatar">${session.ownerInitials}</span>
            <div>
              <p class="owner-name">${session.owner}</p>
              <p class="owner-meta">Session ID: ${session.id}</p>
            </div>
          </div>
        </td>
        <td>
          <span class="${session.scriptBadgeClass}">${session.scriptLabel}</span>
        </td>
        <td>
          <span class="tag">:${session.port}</span>
        </td>
        <td>
          <time datetime="${session.createdAtIso}">
            ${session.createdAtDisplay}
          </time>
        </td>
        <td>
          <button class="ghost-button ghost-button--danger" data-action="stop-session" data-session-id="${session.id}">
            Stop
          </button>
        </td>
      `;
      sessionTableBody.appendChild(row);

      const card = document.createElement('article');
      card.className = 'session-card';
      card.innerHTML = `
        <header class="session-card__header">
          <div class="owner-cell">
            <span class="avatar">${session.ownerInitials}</span>
            <div>
              <p class="owner-name">${session.owner}</p>
              <p class="owner-meta">Session ID: ${session.id}</p>
            </div>
          </div>
          <div class="session-card__badges">
            <span class="${session.scriptBadgeClass}">${session.scriptLabel}</span>
            <span class="tag">:${session.port}</span>
          </div>
        </header>
        <p class="session-card__meta">
          Started:
          <time datetime="${session.createdAtIso}">
            ${session.createdAtDisplay}
          </time>
        </p>
        <button class="ghost-button ghost-button--danger" data-action="stop-session" data-session-id="${session.id}">
          Stop
        </button>
      `;
      sessionCards.appendChild(card);
    });

    updateMetrics();
  }

  async function loadSessions({ silent = false } = {}) {
    if (!silent) {
      setGlobalLoading(true);
    } else {
      // keep refresh button disabled during silent load
      refreshButton.disabled = true;
    }

    try {
      const response = await fetch('/api/sessions', {
        headers: { Accept: 'application/json' }
      });
      if (!response.ok) {
        throw new Error('Failed to load sessions.');
      }
      const data = await response.json();
      const rawSessions = Array.isArray(data.sessions) ? data.sessions : [];
      sessions = rawSessions.map(formatSession);
      renderSessions();
      lastUpdatedAt = new Date();
      updateMetrics();
      if (!silent) {
        showMessage('Session list updated.', 'success');
      }
    } catch (error) {
      console.error(error);
      showMessage(error.message || 'Failed to load sessions.', 'error');
    } finally {
      if (!silent) {
        setGlobalLoading(false);
      } else {
        refreshButton.disabled = false;
      }
    }
  }

  async function createSession(owner, scriptKey) {
    await withGlobalLoading(async () => {
      const selectedScript = Object.prototype.hasOwnProperty.call(scriptLabels, scriptKey) ? scriptKey : 'scriptA';
      const response = await fetch('/api/sessions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json'
        },
        body: JSON.stringify({ owner, script: selectedScript })
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        const errorMessage = data?.error || 'Failed to start session.';
        throw new Error(errorMessage);
      }

      const formatted = formatSession(data.session);
      sessions = [...sessions, formatted];
      renderSessions();
      showMessage(`Session launched on port ${formatted.port} (${formatted.scriptLabel}).`, 'success');
      ownerInput.value = '';
      if (scriptSelect) {
        scriptSelect.value = 'scriptA';
      }
      lastUpdatedAt = new Date();
      updateMetrics();
    });
  }

  async function stopSession(sessionId) {
    await withGlobalLoading(async () => {
      const response = await fetch(`/api/sessions/${sessionId}`, {
        method: 'DELETE',
        headers: { Accept: 'application/json' }
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        const errorMessage = data?.error || 'Failed to stop session.';
        throw new Error(errorMessage);
      }

      sessions = sessions.filter((session) => session.id !== sessionId);
      renderSessions();
      showMessage('Session stopped.', 'success');
      lastUpdatedAt = new Date();
      updateMetrics();
    });
  }

  sessionForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const owner = ownerInput.value.trim();
    const script = scriptSelect ? scriptSelect.value : 'scriptA';
    if (!owner) {
      showMessage('Please enter an operator name.', 'error');
      return;
    }
    createSession(owner, script).catch((error) => {
      console.error(error);
      showMessage(error.message || 'Failed to start session.', 'error');
    });
  });

  refreshButton.addEventListener('click', () => {
    loadSessions().catch((error) => {
      console.error(error);
      showMessage(error.message || 'Failed to refresh sessions.', 'error');
    });
  });

  sessionTableBody.addEventListener('click', (event) => {
    const button = event.target.closest('[data-action="stop-session"]');
    if (!button) {
      return;
    }
    const sessionId = Number.parseInt(button.dataset.sessionId, 10);
    if (Number.isNaN(sessionId)) {
      showMessage('Invalid session ID.', 'error');
      return;
    }
    stopSession(sessionId).catch((error) => {
      console.error(error);
      showMessage(error.message || 'Failed to stop session.', 'error');
    });
  });

  sessionCards.addEventListener('click', (event) => {
    const button = event.target.closest('[data-action="stop-session"]');
    if (!button) {
      return;
    }
    const sessionId = Number.parseInt(button.dataset.sessionId, 10);
    if (Number.isNaN(sessionId)) {
      showMessage('Invalid session ID.', 'error');
      return;
    }
    stopSession(sessionId).catch((error) => {
      console.error(error);
      showMessage(error.message || 'Failed to stop session.', 'error');
    });
  });

  updateGreeting();
  loadSessions({ silent: true });
})();
