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

async function waitForRenderer(version) {
  const deadline = Date.now() + 55_000;
  do {
    try {
      const mounted = await evaluate(`(async () =>
        Boolean(document.querySelector('#appRoot.app-root-ready')
          && document.body.classList.contains('platform-linux')
          && document.querySelector('#messengerList')
          && document.querySelector('#startupStageText')?.textContent !== 'Ошибка запуска'
          && await window.electronAPI.getAppVersion() === ${JSON.stringify(version)})
      )()`);
      if (mounted) return;
    } catch {}
    await delay(500);
  } while (Date.now() < deadline);
  throw new Error('Centrio renderer did not mount in version ' + version);
}

async function main() {
  switch (mode) {
    case 'ready':
      await waitForRenderer(argument);
      console.log('Mounted Centrio renderer ' + argument);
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
