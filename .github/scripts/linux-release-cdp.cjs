const {setTimeout: delay} = require('node:timers/promises');

const [portValue, mode, argument] = process.argv.slice(2);
const port = Number(portValue);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid debug port');

async function browserTarget() {
  const request = await fetch('http://127.0.0.1:' + port + '/json/list', {
    signal: AbortSignal.timeout(2000)
  });
  const targets = await request.json();
  const target = targets.find(entry => entry.type === 'page' && /^file:\/\/.*\/index\.html/.test(entry.url));
  if (!target) throw new Error('Centrio page not ready');
  const endpoint = new URL(target.webSocketDebuggerUrl);
  if (endpoint.hostname !== '127.0.0.1' || Number(endpoint.port) !== port) {
    throw new Error('Unexpected non-loopback browser target');
  }
  return endpoint;
}

async function evaluate(expression) {
  const target = await browserTarget();
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(target);
    const timeout = setTimeout(() => finish(new Error('Browser evaluation timed out')), 4000);
    function finish(error, value) {
      clearTimeout(timeout);
      socket.close();
      if (error) reject(error);
      else resolve(value);
    }
    socket.addEventListener('open', () => {
      socket.send(JSON.stringify({
        id: 1,
        method: 'Runtime.evaluate',
        params: {expression, awaitPromise: true, returnByValue: true}
      }));
    });
    socket.addEventListener('message', event => {
      const reply = JSON.parse(event.data);
      if (reply.id !== 1) return;
      if (reply.error || reply.result.exceptionDetails) {
        finish(new Error(reply.error?.message || reply.result.exceptionDetails.text));
        return;
      }
      finish(null, reply.result.result.value);
    });
    socket.addEventListener('error', () => finish(new Error('Browser socket failed')));
  });
}

async function waitForRenderer(version, requireMounted) {
  const deadline = Date.now() + (requireMounted ? 90_000 : 45_000);
  let lastState;
  do {
    try {
      lastState = await evaluate(`(async () => {
        const api = window.electronAPI;
        return {
          version: typeof api?.getAppVersion === 'function' ? await api.getAppVersion() : null,
          ready: Boolean(document.querySelector('#appRoot.app-root-ready')),
          rendererLoaded: typeof window.showConfirmModal === 'function',
          platform: document.body.classList.contains('platform-linux'),
          shell: Boolean(document.querySelector('#messengerList')),
          startupError: document.querySelector('#startupStageText')?.textContent === 'Ошибка запуска'
        };
      })()`);
      if (lastState.version === version && (!requireMounted ||
          (lastState.rendererLoaded && lastState.platform && lastState.shell && !lastState.startupError))) {
        return lastState;
      }
    } catch (error) {
      lastState = {error: error.message};
    }
    await delay(500);
  } while (Date.now() < deadline);
  throw new Error('Centrio version ' + version + ' not ready: ' + JSON.stringify(lastState));
}
async function main() {
  switch (mode) {
    case 'ready':
      console.log('Mounted Centrio renderer ' + JSON.stringify(await waitForRenderer(argument, true)));
      break;
    case 'api':
      console.log('Running Centrio ' + (await waitForRenderer(argument, false)).version);
      break;
    case 'profile': {
      const persisted = await evaluate(`(async () => {
        await window.electronAPI.storeSet('sidebarBarExpanded', true);
        return (await window.electronAPI.storeGet('sidebarBarExpanded', false)) === true;
      })()`);
      if (!persisted) throw new Error('Test profile could not save the sidebar preference');
      break;
    }
    case 'install': {
      const requested = await evaluate(`(() => {
        setTimeout(() => window.electronAPI.installUpdate(), 100);
        return true;
      })()`);
      if (!requested) throw new Error('Download was not handed to the native updater');
      break;
    }
    default:
      throw new Error('Unknown browser action ' + mode);
  }
}
main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
