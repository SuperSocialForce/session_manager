const http = require('http');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');
const { spawn } = require('child_process');

const APP_PORT = parseInt(process.env.APP_PORT || '3000', 10);
const APP_HOST = process.env.APP_HOST || '0.0.0.0';
const SESSION_PORT_START = parseInt(process.env.SESSION_PORT_START || '12340', 10);
const SESSION_PORT_END = parseInt(process.env.SESSION_PORT_END || '12349', 10);
const STATIC_DIR = path.join(__dirname, 'public');
const SESSION_SCRIPTS = {
  scriptA: path.join(__dirname, 'session-placeholder.sh'),
  scriptB: path.join(__dirname, 'session-placeholder-b.sh')
};
const SESSION_LOG_DIR = path.join(__dirname, 'session_logs');
const CONFIG_PATH = path.join(__dirname, 'config.json');

let baseConfigSnapshot = {
  sessionId: null,
  owner: '',
  port: null,
  createdAt: null,
  script: 'scriptA'
};

try {
  const rawConfig = fs.readFileSync(CONFIG_PATH, 'utf8');
  baseConfigSnapshot = { ...baseConfigSnapshot, ...JSON.parse(rawConfig) };
} catch (error) {
  // eslint-disable-next-line no-console
  console.warn('Using fallback config template; unable to read config.json', error.message);
}

try {
  fs.mkdirSync(SESSION_LOG_DIR, { recursive: true });
} catch (error) {
  // eslint-disable-next-line no-console
  console.error('Failed to initialize session log directory', error);
}

/** @type {Array<{id:number, owner:string, port:number, createdAt:string, pid:number|null, script:string}>} */
const sessions = [];
let nextSessionId = 1;
/** @type {Map<number, import('child_process').ChildProcess>} */
const sessionProcesses = new Map();

const server = http.createServer((req, res) => {
  if (!req.url) {
    res.writeHead(400, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Invalid request' }));
    return;
  }

  const requestUrl = new URL(req.url, `http://${req.headers.host}`);
  const pathname = requestUrl.pathname;

  if (pathname.startsWith('/api/')) {
    handleApiRequest(req, res, pathname);
    return;
  }

  serveStaticFile(res, pathname);
});

function handleApiRequest(req, res, pathname) {
  if (req.method === 'GET' && pathname === '/api/sessions') {
    respondJson(res, 200, { sessions });
    return;
  }
  if (req.method === 'POST' && pathname === '/api/sessions') {
    handleCreateSession(req, res);
    return;
  }

  if (req.method === 'DELETE' && pathname.startsWith('/api/sessions/')) {
    handleDeleteSession(res, pathname);
    return;
  }

  respondJson(res, 404, { error: 'Not found' });
}

function collectRequestBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (chunk) => {
      chunks.push(chunk);
      if (Buffer.concat(chunks).length > 1e6) {
        req.connection.destroy();
        reject(new Error('Payload too large'));
      }
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function findAvailablePort() {
  for (let port = SESSION_PORT_START; port <= SESSION_PORT_END; port += 1) {
    if (!sessions.some((session) => session.port === port)) {
      return port;
    }
  }
  return null;
}

async function applySessionConfig(session) {
  const nextConfig = {
    ...baseConfigSnapshot,
    sessionId: session.id,
    owner: session.owner,
    port: session.port,
    createdAt: session.createdAt,
    script: session.script
  };
  await fs.promises.writeFile(CONFIG_PATH, JSON.stringify(nextConfig, null, 2), 'utf8');
}

async function restoreBaseConfig() {
  await fs.promises.writeFile(CONFIG_PATH, JSON.stringify(baseConfigSnapshot, null, 2), 'utf8');
}

function respondJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

function serveStaticFile(res, pathname) {
  const safePath = pathname === '/' ? 'index.html' : pathname.replace(/^\//, '');
  const normalizedPath = path.normalize(safePath).replace(/^(\.\.[/\\])+/, '');
  const filePath = path.join(STATIC_DIR, normalizedPath);

  if (!filePath.startsWith(STATIC_DIR)) {
    res.writeHead(403, { 'Content-Type': 'text/plain' });
    res.end('Forbidden');
    return;
  }

  fs.readFile(filePath, (err, data) => {
    if (err) {
      if (err.code === 'ENOENT') {
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        res.end('Not Found');
      } else {
        res.writeHead(500, { 'Content-Type': 'text/plain' });
        res.end('Internal Server Error');
      }
      return;
    }

    res.writeHead(200, { 'Content-Type': getContentType(filePath) });
    res.end(data);
  });
}

function getContentType(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  switch (ext) {
    case '.html':
      return 'text/html; charset=utf-8';
    case '.css':
      return 'text/css; charset=utf-8';
    case '.js':
      return 'application/javascript; charset=utf-8';
    case '.json':
      return 'application/json; charset=utf-8';
    case '.svg':
      return 'image/svg+xml';
    case '.png':
      return 'image/png';
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg';
    case '.ico':
      return 'image/x-icon';
    default:
      return 'application/octet-stream';
  }
}

server.listen(APP_PORT, APP_HOST, () => {
  // eslint-disable-next-line no-console
  console.log(`Session manager running at http://${APP_HOST}:${APP_PORT}`);
});

async function handleCreateSession(req, res) {
  let body;
  try {
    body = await collectRequestBody(req);
  } catch (error) {
    respondJson(res, 500, { error: 'Failed to read request body' });
    return;
  }

  let payload;
  try {
    payload = JSON.parse(body || '{}');
  } catch (error) {
    respondJson(res, 400, { error: 'Invalid JSON payload' });
    return;
  }

  const owner = typeof payload.owner === 'string' ? payload.owner.trim() : '';
  const scriptKey = typeof payload.script === 'string' ? payload.script.trim() : 'scriptA';
  const scriptPath = SESSION_SCRIPTS[scriptKey];

  if (!owner) {
    respondJson(res, 400, { error: 'Owner name is required' });
    return;
  }

  if (!scriptPath) {
    respondJson(res, 400, { error: 'Invalid script selection' });
    return;
  }

  const availablePort = findAvailablePort();

  if (availablePort === null) {
    respondJson(res, 409, { error: 'No ports available in configured range' });
    return;
  }

  try {
    await fs.promises.access(scriptPath, fs.constants.X_OK);
  } catch (error) {
    respondJson(res, 500, { error: 'Session script is missing or not executable' });
    return;
  }

  const session = {
    id: nextSessionId++,
    owner,
    port: availablePort,
    createdAt: new Date().toISOString(),
    pid: null,
    script: scriptKey
  };

  let previousConfigRaw = null;
  try {
    previousConfigRaw = await fs.promises.readFile(CONFIG_PATH, 'utf8');
  } catch (error) {
    previousConfigRaw = null;
  }

  try {
    await applySessionConfig(session);
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error('Failed to write session configuration', error);
    if (previousConfigRaw !== null) {
      await fs.promises.writeFile(CONFIG_PATH, previousConfigRaw, 'utf8').catch(() => {});
    }
    respondJson(res, 500, { error: 'Failed to prepare session configuration' });
    return;
  }

  try {
    const child = await startPlaceholderSession(session);
    session.pid = child.pid;
    sessions.push(session);
    respondJson(res, 201, { session });
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error('Failed to start session process', error);
    if (previousConfigRaw !== null) {
      await fs.promises.writeFile(CONFIG_PATH, previousConfigRaw, 'utf8').catch(() => {});
    } else {
      await restoreBaseConfig().catch(() => {});
    }
    respondJson(res, 500, { error: 'Failed to start session process' });
  }
}

function handleDeleteSession(res, pathname) {
  const id = parseInt(pathname.replace('/api/sessions/', ''), 10);

  if (Number.isNaN(id)) {
    respondJson(res, 400, { error: 'Invalid session id' });
    return;
  }

  const session = sessions.find((item) => item.id === id);

  if (!session) {
    respondJson(res, 404, { error: 'Session not found' });
    return;
  }

  stopSessionProcess(id)
    .then(() => {
      respondJson(res, 200, { session });
    })
    .catch((error) => {
      // eslint-disable-next-line no-console
      console.error('Failed to stop session process', error);
      respondJson(res, 500, { error: 'Failed to stop session process' });
    });
}

function finalizeSession(sessionId) {
  sessionProcesses.delete(sessionId);
  const index = sessions.findIndex((session) => session.id === sessionId);
  if (index !== -1) {
    sessions.splice(index, 1);
  }
  if (sessions.length === 0) {
    restoreBaseConfig().catch((error) => {
      // eslint-disable-next-line no-console
      console.error('Failed to restore default configuration', error);
    });
  } else {
    const latestSession = sessions[sessions.length - 1];
    applySessionConfig(latestSession).catch((error) => {
      // eslint-disable-next-line no-console
      console.error('Failed to update config for active session', error);
    });
  }
}

function startPlaceholderSession(session) {
  return new Promise((resolve, reject) => {
    const scriptPath = SESSION_SCRIPTS[session.script] || SESSION_SCRIPTS.scriptA;
    const args = session.script === 'scriptB' ? ['-p', String(session.port)] : [];
    const child = spawn(scriptPath, args, {
      cwd: process.cwd(),
      env: {
        ...process.env,
        SESSION_ID: String(session.id),
        SESSION_OWNER: session.owner,
        SESSION_PORT: String(session.port),
        SESSION_SCRIPT_NAME: session.script,
        SESSION_LOG_DIR,
        SESSION_CONFIG_PATH: CONFIG_PATH
      },
      stdio: 'ignore',
      detached: false
    });

    const handleError = (error) => {
      child.removeListener('spawn', handleSpawn);
      reject(error);
    };

    const handleSpawn = () => {
      child.removeListener('error', handleError);
      sessionProcesses.set(session.id, child);
      child.on('exit', () => {
        finalizeSession(session.id);
      });
      resolve(child);
    };

    child.once('error', handleError);
    child.once('spawn', handleSpawn);
  });
}

function stopSessionProcess(sessionId) {
  const child = sessionProcesses.get(sessionId);
  if (!child) {
    finalizeSession(sessionId);
    return Promise.resolve();
  }

  return new Promise((resolve, reject) => {
    let settled = false;
    const timeout = setTimeout(() => {
      if (sessionProcesses.get(sessionId)) {
        child.kill('SIGKILL');
      }
    }, 5000);

    const handleExit = () => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timeout);
      resolve();
    };

    const handleError = (error) => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timeout);
      child.removeListener('exit', handleExit);
      reject(error);
    };

    child.once('exit', handleExit);
    child.once('error', handleError);

    const signalled = child.kill('SIGTERM');
    if (!signalled && !settled) {
      settled = true;
      clearTimeout(timeout);
      child.removeListener('exit', handleExit);
      child.removeListener('error', handleError);
      if (child.exitCode !== null || child.signalCode !== null) {
        finalizeSession(sessionId);
        resolve();
      } else {
        reject(new Error('Failed to signal session process'));
      }
    }
  });
}
