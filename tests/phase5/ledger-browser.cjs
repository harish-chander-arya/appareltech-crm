// Run from the repository root with an existing Chromium browser. No application server or database.
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'ledger-browser-'));
const browser = process.argv[2] || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
async function main() {
  const js = require('esbuild').buildSync({ entryPoints: ['tests/phase5/ledger-interface.browser.tsx'],
    bundle: true, write: false, define: { 'process.env.NODE_ENV': '"production"' } }).outputFiles[0].text;
  const css = await require('postcss')([require('tailwindcss')('./tailwind.config.ts')])
    .process(fs.readFileSync('app/globals.css', 'utf8'), { from: 'app/globals.css' });
  fs.writeFileSync(path.join(dir, 'app.js'), js);
  fs.writeFileSync(path.join(dir, 'style.css'), css.css);
  const file = path.join(dir, 'test.html');
  fs.writeFileSync(file, `<!doctype html><meta charset=utf-8><meta http-equiv="Content-Security-Policy" content="connect-src 'none'">
    <link rel="stylesheet" href="style.css"><body><div id="root"></div>
    <script>onmessage=e=>window.testResult=e.data</script>`);
  const profile = path.join(dir, 'profile');
  const run = spawn(browser, ['--headless=new', '--disable-background-networking', '--disable-extensions',
    '--no-first-run', '--no-default-browser-check', '--disable-sync', '--disable-gpu', '--disable-component-update',
    '--host-resolver-rules=MAP * ~NOTFOUND', '--user-data-dir=' + profile,
    '--remote-debugging-port=0', '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
    '--window-size=1600,2000', require('node:url').pathToFileURL(file).href],
    { windowsHide: true, timeout: 60000, stdio: 'ignore' });
  let socket;
  try {
    const portFile = path.join(profile, 'DevToolsActivePort');
    for (let i = 0; i < 100 && !fs.existsSync(portFile); i++) await sleep(100);
    const port = Number(fs.readFileSync(portFile, 'utf8').split('\n')[0]);
    const pages = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
    socket = new WebSocket(pages.find(p => p.type === 'page').webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
    let id = 0;
    const send = (method, params) => new Promise((resolve, reject) => {
      socket.onmessage = e => {
        const msg = JSON.parse(e.data);
        if (msg.id === id) msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
      };
      socket.send(JSON.stringify({ id: ++id, method, params }));
    });
    for (const width of [390, 1440]) {
      await send('Emulation.setDeviceMetricsOverride', { width, height: width === 390 ? 844 : 960, mobile: false, deviceScaleFactor: 1 });
      await send('Emulation.setFocusEmulationEnabled', { enabled: true });
      await send('Runtime.evaluate', { expression: "document.body.append(Object.assign(document.createElement('script'),{src:'app.js'}))", userGesture: true });
      let output;
      for (let i = 0; i < 70 && !output; i++) {
        await sleep(300);
        output = (await send('Runtime.evaluate', { expression: 'window.testResult' })).result?.value;
      }
      if (!output?.startsWith('PASS ' + width + 'px')) throw new Error(output || 'Browser timeout');
      console.log(output);
      await send('Page.reload', {});
      await sleep(350);
    }
  } finally {
    socket?.close();
    run.kill();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
