import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { chromePath, openChrome } from '../tests/helpers/chrome.mjs';
import { textbookGroups } from '../src/utils/textbook.ts';
import { legacyRoutes } from '../src/utils/legacy-routes.mjs';

// Run against a production preview, not dev: Pagefind is generated at build time.
const base = (process.argv[2] || 'http://localhost:4321/ml-dl-course-site/').replace(/\/$/, '');
const executable = await chromePath();
assert.ok(executable, 'Install Chrome/Chromium or set CHROME_PATH');
const browser = await openChrome(executable);
const screenshots = process.env.BROWSER_SCREENSHOT_DIR;
if (screenshots) await mkdir(screenshots, { recursive: true });
const routes = ['/', '/textbook/', '/textbook/dl/audio/', '/textbook/ml/preprocessing/', '/textbook/dl/neural-network-foundations/',
  '/courses/', '/courses/deep-learning/2026-fall/', '/courses/ai-design/2026-fall/',
  '/courses/intro-ml-dl-pish/2026-fall/', '/courses/intro-ml-dl-pish/2026-fall/assignments/hw-04/',
  '/guides/', '/guides/datasphere/budget/', '/notes/', '/notes/cross-entropy/', '/archive/', '/404.html', '/about/'];
try {
  const { cdp, evaluate, waitFor, requests } = browser;
  await cdp('Network.setBlockedURLs', { urls: ['https://*.ytimg.com/*', 'https://*.youtube.com/*', 'https://*.youtube-nocookie.com/*'] });
  const navigate = async (route) => {
    const url = base + route;
    const result = await cdp('Page.navigate', { url });
    assert.equal(result.errorText, undefined);
    await waitFor('location.href === ' + JSON.stringify(url) + ' && document.readyState === "complete" && !!document.querySelector("h1")');
    await evaluate('document.fonts.ready.then(() => true)');
  };
  let pages = 0;
  for (const width of [1440, 1024, 921, 920, 390]) {
    const mobile = width <= 920;
    await cdp('Emulation.setDeviceMetricsOverride', { width, height: 1000, deviceScaleFactor: 1, mobile: width === 390 });
    for (const theme of ['light', 'dark']) {
      await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme }] });
      for (const route of routes) {
        await navigate(route);
        const state = await evaluate('({heading:document.querySelector("h1").textContent,theme:document.documentElement.dataset.theme,design:getComputedStyle(document.documentElement).getPropertyValue("--design-name").trim(),overflow:document.documentElement.scrollWidth>document.documentElement.clientWidth,iframes:document.querySelectorAll("youtube-preview iframe").length})');
        assert.equal(state.theme, theme);
        assert.equal(state.design, 'research-brown');
        assert.ok(state.heading.trim());
        const icon = await evaluate('document.querySelector("link[rel~=icon]")?.href');
        assert.ok(icon && new URL(icon).pathname.startsWith(new URL(base).pathname + '/'), route + ': favicon outside site base');
        assert.ok(!state.overflow, route + ': horizontal overflow');
        assert.equal(state.iframes, 0);
        assert.ok(await evaluate('[...document.images].filter(i=>i.src.startsWith(location.origin)).every(i=>!i.complete||i.naturalWidth>0)'), route + ': broken local image');
        if (route === '/guides/datasphere/budget/') assert.equal(await evaluate('document.querySelector(".sl-markdown-content").firstElementChild.dataset.callout'), 'warning');
        if (route === '/notes/cross-entropy/') {
          await waitFor('!!document.querySelector("youtube-preview[data-ready]")');
          await evaluate('document.querySelector("youtube-preview").scrollIntoView({block:"center"})');
          await waitFor('document.querySelector("youtube-preview img").complete');
          const imageLoaded = await evaluate('document.querySelector("youtube-preview img").naturalWidth>0');
          // Availability of the remote thumbnail is diagnostic; the fallback remains useful offline.
          console.log('YouTube thumbnail: ' + (imageLoaded ? 'loaded' : 'fallback') + ', ' + width + 'px ' + theme);
          assert.ok(await evaluate('document.querySelector(".youtube-preview figcaption a").href.startsWith("https://")'));
        }
        if (route === '/courses/') {
          assert.ok(await evaluate(`(() => {
            const summary = document.querySelector('.catalog summary');
            const table = document.querySelector('.catalog table');
            if (!table.checkVisibility()) return false;
            summary.click();
            const collapsed = !table.checkVisibility();
            summary.click();
            return collapsed && table.checkVisibility() && !document.querySelector('.pagination-links a');
          })()`));
        }
        const local = /^\/(textbook|courses|guides)\/.+/.test(route);
        assert.ok(await evaluate(`(() => {
          const visible = s => !!document.querySelector(s)?.checkVisibility();
          const bar = document.querySelector('.site-bar');
          const inset = parseFloat(getComputedStyle(document.querySelector('.main-frame')).paddingInlineStart);
          return bar.scrollWidth <= bar.clientWidth && inset === (${!mobile && local} ? 274 : 0) &&
            visible('.sl-menu-button') === ${mobile} && visible('.site-sections') === ${!mobile} &&
            visible('[data-panel=left]') === ${!mobile && local} &&
            visible('#starlight__sidebar') === ${!mobile && local} &&
            visible('[data-open-modal]') && visible('starlight-theme-select select');
        })()`), route + ' header at ' + width);
        if (mobile) await evaluate('document.querySelector(".sl-menu-button").click()');
        assert.ok(await evaluate(`(() => {
          const links = [...document.querySelectorAll('.site-sections a, .section-link')].filter(a => a.checkVisibility());
          return links.length === 5 && links.every(a => a.hasAttribute('aria-current') === location.pathname.startsWith(a.pathname)) &&
            links.map(a => a.textContent.trim()).join('|') === 'Учебник|Курсы|Инструкции|Заметки|Обо мне';
        })()`), route + ': visible sections at ' + width);
        if (local) {
          assert.ok(await evaluate(`(() => {
            const pane = document.querySelector('#starlight__sidebar');
            const nav = pane.querySelector('.local-nav');
            const active = nav.querySelector('[aria-current=page]');
            return active.checkVisibility() && location.pathname.startsWith(active.pathname) &&
              pane.scrollWidth <= pane.clientWidth &&
              (${mobile} || (pane.offsetWidth >= 260 && pane.offsetWidth <= 280));
          })()`), route + ': contextual navigation');
        }
        if (mobile) await evaluate('document.querySelector(".sl-menu-button").click()');
        if (local && route.startsWith('/courses/') && width === 1440) {
          const fits = await evaluate(`(() => {
            const left = document.querySelector('[data-panel=left]');
            const right = document.querySelector('[data-panel=right]');
            const sequence = right ? [right, left, right, left] : [left, left];
            return sequence.every(button => {
              button.click();
              const table = document.querySelector('.program table') ?? document.querySelector('main');
              return table.checkVisibility() && table.scrollWidth <= table.clientWidth + 1 &&
                document.documentElement.scrollWidth <= document.documentElement.clientWidth;
            });
          })()`);
          assert.ok(fits, route + ': panel layout');
        }
        if (screenshots) {
          const shot = await cdp('Page.captureScreenshot', { format: 'png' });
          const name = (route === '/' ? 'home' : route.slice(1,-1).replaceAll('/', '-')) + '-' + width + '-' + theme + '.png';
          await writeFile(path.join(screenshots, name), Buffer.from(shot.data, 'base64'));
        }
        pages++;
      }
      if (mobile) {
        await evaluate('document.querySelector(".sl-menu-button").click()');
        assert.ok(await evaluate('document.querySelector("#starlight__sidebar").matches(":popover-open")'));
        await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
        await waitFor('!document.querySelector("#starlight__sidebar:popover-open") && document.activeElement.matches(".sl-menu-button")');
      }
    }
  }
  const resize = width => cdp('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
  const panels = async (left, right) => {
    for (const [side, open] of Object.entries({ left, right })) {
      assert.equal(await evaluate(`(() => {
        const button = document.querySelector('[data-panel="${side}"]');
        const panel = document.getElementById(button.getAttribute('aria-controls'));
        const toc = document.querySelector("starlight-toc a");
        const contentsVisible = !toc || !toc.checkVisibility() || toc.getBoundingClientRect().right <= innerWidth;
        return contentsVisible && button.checkVisibility() && button.ariaExpanded === "${open}" && panel.checkVisibility() === ${open};
      })()`), true, side + ' expanded=' + open);
    }
    assert.ok(await evaluate('document.documentElement.scrollWidth <= document.documentElement.clientWidth'));
  };
  const click = selector => evaluate('document.querySelector(' + JSON.stringify(selector) + ').click()');
  const course = '/courses/intro-ml-dl-pish/2026-fall/';
  const deep = '/courses/deep-learning/2026-fall/';
  const vision = '/textbook/dl/computer-vision/';
  const back = '.course-origin:not([hidden]) a[href]';
  const verifyOrigin = async (target, row) => {
    await waitFor(`document.readyState === 'complete' && document.querySelector('${back}')?.href === ${JSON.stringify(base + target + '#module-' + row)}`);
    assert.ok(await evaluate(`document.querySelector('${back}').textContent.includes('К теме ${String(row).padStart(2, '0')} курса')`));
  };
  await resize(1440);

  // Open the actual links in independent tabs, retaining handles across both reloads.
  await navigate('/');
  const tabs = [['dl', deep, 2], ['pish', course, 4]];
  for (const [tab, path, position] of tabs) {
    await cdp('Runtime.evaluate', { userGesture: true, expression: `window.${tab} = window.open(${JSON.stringify(base + path)})` });
    await waitFor(`!!${tab}?.document.querySelector('#module-${position}')`);
    await evaluate(`${tab}.document.querySelector('tbody[aria-labelledby=module-${position}] [data-resource-role=theory] a').click()`);
    await waitFor(`${tab}.location.pathname.endsWith('${vision}') && ${tab}.document.readyState === 'complete'`);
    await evaluate(`${tab}.beforeReload = true; ${tab}.location.reload()`);
  }
  for (const [tab, path, position] of tabs) {
    await waitFor(`!${tab}.beforeReload && ${tab}.document.readyState === 'complete' && !!${tab}.document.querySelector('${back}')`);
    assert.equal(await evaluate(`${tab}.document.querySelector('${back}').href`), base + path + '#module-' + position);
    assert.ok(await evaluate(`${tab}.document.querySelector('link[rel=canonical]').href.endsWith('${vision}')`));
    await evaluate(`${tab}.document.querySelector('${back}').click()`);
    await waitFor(`${tab}.location.hash === '#module-${position}' && !!${tab}.document.querySelector('tbody:has(h3:target)')`);
    await evaluate(`${tab}.close()`);
  }
  for (const query of ['', '?course=deep-learning&term=2026-fall&module=3',
    '?course=deep-learning&term=2026-fall&module=2&module=3', '?course=other&term=2026-fall&module=2']) {
    await navigate(vision + query);
    assert.ok(!await evaluate(`document.querySelector('${back}')`));
  }
  await navigate(deep);
  await click('tbody[aria-labelledby=module-3] [data-resource-role=theory] a');
  await verifyOrigin(deep, 3);
  assert.ok(await evaluate('document.querySelector(".local-nav a[aria-current]").pathname.endsWith("/audio/")'));
  await click('starlight-toc a:not([href="#_top"])');
  await waitFor('!!location.hash && document.querySelector("starlight-toc a[aria-current]")?.hash === location.hash');
  await verifyOrigin(deep, 3);
  await click(back);
  await waitFor('document.readyState === "complete" && document.querySelector("#details-3")?.checkVisibility() && !!document.querySelector("#module-3:target")');
  assert.ok(await evaluate(`(() => {
    const row = document.querySelector('tbody:has(h3:target)');
    const { top } = row.getBoundingClientRect();
    return top >= document.querySelector('header').getBoundingClientRect().bottom && top < innerHeight &&
      getComputedStyle(row).boxShadow !== 'none';
  })()`));
  await evaluate('history.back()');
  await verifyOrigin(deep, 3);
  await evaluate('history.forward()');
  await waitFor('location.hash === "#module-3" && !!document.querySelector("h3:target")');
  await navigate(course + '#module-2');
  await waitFor('document.querySelector("#details-2").checkVisibility()');
  const resources = await evaluate(`[...document.querySelectorAll('tbody[aria-labelledby=module-2] a')]
    .filter(a => a.origin === location.origin).map(a => a.href)`);
  assert.equal(resources.length, 5);
  for (const url of resources) {
    await navigate(url.slice(base.length));
    await verifyOrigin(course, 2);
    assert.ok(await evaluate('location.pathname.startsWith(document.querySelector(".site-sections [aria-current]").pathname)'));
  }
  await navigate(resources.find(url => url.includes('/textbook/')).slice(base.length));
  await click('.local-nav details[open] a:not([aria-current])');
  await waitFor('!location.search && !!document.querySelector(".local-nav a[aria-current]")');
  assert.ok(!await evaluate(`document.querySelector('${back}')`));
  console.log('PASS: independent course tabs, reloads, clean and invalid sources, document anchors, history, homework and guides.');

  for (const width of [390, 920]) {
    await resize(width);
    await navigate(deep);
    const open = async () => {
      await click('.sl-menu-button');
      await waitFor('document.querySelector(".sl-menu-button").ariaExpanded === "true" && document.querySelector(".main-frame").inert');
      assert.ok(await evaluate('document.activeElement.matches(".section-link") && getComputedStyle(document.body).overflow === "hidden"'));
    };
    await open();
    for (const type of ['keyDown', 'keyUp']) {
      await cdp('Input.dispatchKeyEvent', { type, key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    }
    assert.ok(await evaluate('document.activeElement.matches(".section-link[aria-current]")'));
    for (const type of ['mousePressed', 'mouseReleased']) {
      await cdp('Input.dispatchMouseEvent', { type, x: width - 35, y: 200, button: 'left', clickCount: 1 });
    }
    await waitFor('document.querySelector(".sl-menu-button").ariaExpanded === "false" && document.activeElement.matches(".sl-menu-button")');
    await open();
    await resize(921);
    await waitFor('!document.querySelector(":popover-open, .main-frame[inert]") && getComputedStyle(document.body).overflow !== "hidden"');
    assert.ok(await evaluate('document.querySelector(".local-nav").checkVisibility() && !document.querySelector(".section-link").checkVisibility()'));
    await resize(width);
    await waitFor('document.querySelector("#starlight__sidebar").popover === "auto"');
    await open();
    await click('.section-link[aria-current]');
    await waitFor('!!document.querySelector(".catalog") && !document.querySelector(":popover-open")');
    await navigate('/textbook/dl/audio/');
    await click('#starlight__mobile-toc summary');
    await click('#starlight__mobile-toc a:not([href="#_top"])');
    await waitFor('!!location.hash && !document.querySelector("#starlight__mobile-toc").open && !!document.querySelector(":target")');
    for (const theme of ['light', 'dark', 'auto']) {
      await evaluate(`{const select=document.querySelector('starlight-theme-select select'); select.value='${theme}'; select.dispatchEvent(new Event('change'))}`);
      if (theme !== 'auto') assert.equal(await evaluate('document.documentElement.dataset.theme'), theme);
    }
  }
  console.log('PASS: drawer focus, outside click, resize, active section, mobile TOC and theme picker.');

  await resize(1440);
  await navigate(course + 'assignments/hw-04/');
  await click('.site-sections a[href$="/textbook/"]');
  await waitFor('location.pathname.endsWith("/textbook/") && !!document.querySelector("h1") && !document.querySelector(".local-nav")');
  await click('.site-sections a[href$="/courses/"]');
  await waitFor('location.pathname.endsWith("/courses/") && !!document.querySelector(".catalog")');
  await click('.catalog a[href$="/intro-ml-dl-pish/2026-fall/"]');
  await waitFor('location.pathname.endsWith("/intro-ml-dl-pish/2026-fall/") && !!document.querySelector("#module-2")');
  await navigate(course + '#module-2');
  await waitFor('document.querySelector("#details-2").checkVisibility()');
  await panels(true, false);
  assert.equal(await evaluate('document.querySelectorAll("#details-2 a").length'), 5);
  assert.ok(await evaluate('document.querySelector("#module-2").getBoundingClientRect().top >= document.querySelector("header").getBoundingClientRect().bottom'));
  await click('#module-3 button');
  assert.equal(await evaluate('document.querySelectorAll("tbody.expanded").length'), 2);
  await click('#module-3 button');
  assert.equal(await evaluate('document.querySelectorAll("tbody.expanded").length'), 1);
  await click('.expand-all');
  assert.ok(await evaluate('[...document.querySelectorAll(".details")].every(el=>el.checkVisibility())'));
  await click('.expand-all');
  assert.ok(await evaluate('!document.querySelector("tbody.expanded")'));
  await click('[data-panel=right]');
  await panels(true, true);
  await click('starlight-toc a[href="#module-2"]');
  await waitFor('document.querySelector("#details-2").checkVisibility()');
  await resize(1200);
  assert.ok(await evaluate('getComputedStyle(document.querySelector(".program table")).display === "block"'));
  await resize(1440);
  await click('[data-panel=left]');
  await panels(false, true);
  await click('[data-panel=right]');
  await panels(false, false);
  assert.ok(await evaluate('getComputedStyle(document.querySelector(".program table")).display === "table"'));
  await resize(390);
  assert.ok(await evaluate('[...document.querySelectorAll(".panel-toggle")].every(el=>!el.checkVisibility())'));
  await waitFor('document.querySelector("#starlight__sidebar").popover === "auto"');
  await click('.sl-menu-button');
  await waitFor('document.querySelector(".sl-menu-button").ariaExpanded === "true" && document.querySelector(".local-nav").checkVisibility()');
  await resize(1440);
  await waitFor('!document.querySelector(":popover-open, .main-frame[inert]")');
  await panels(false, false);
  await navigate('/textbook/dl/audio/');
  await panels(true, true);
  const readingWidth = await evaluate('document.querySelector(".sl-markdown-content").offsetWidth');
  await click('starlight-toc a:not([href="#_top"])');
  await waitFor('!!location.hash && !!document.querySelector(":target")');
  await click('[data-panel=right]');
  await panels(true, false);
  assert.equal(await evaluate('document.querySelector(".sl-markdown-content").offsetWidth'), readingWidth);
  await navigate(course);
  await panels(false, false);
  await click('[data-panel=right]');
  await evaluate('window.beforeReload = true');
  await cdp('Page.reload');
  await waitFor('!window.beforeReload && document.readyState === "complete" && !!document.querySelector("#desktop-toc") && !document.querySelector("tbody.expanded")');
  await panels(false, true);
  await evaluate('document.querySelector("#module-2 button").focus()');
  await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r', unmodifiedText: '\r' });
  await waitFor('document.querySelector("#details-2").checkVisibility()');
  await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  await cdp('Emulation.setScriptExecutionDisabled', { value: true });
  await navigate(course + '?static');
  assert.ok(await evaluate('document.querySelector("#module-2 button").disabled'));
  assert.ok(await evaluate('[...document.querySelectorAll("#details-2 a")].filter(a=>a.checkVisibility()).length === 5'));
  assert.ok(await evaluate('document.querySelector(".site-sections a").checkVisibility() && document.querySelector(".local-nav a").checkVisibility()'));
  await resize(390);
  await click('.sl-menu-button');
  assert.ok(await evaluate('document.querySelector(".section-link").checkVisibility() && document.querySelector(".local-nav a").checkVisibility()'));
  await click('.sl-menu-button');
  await cdp('Emulation.setScriptExecutionDisabled', { value: false });
  assert.ok(!requests.some((url) => url.includes('youtube-nocookie.com') || url.includes('/iframe_api')));
  await navigate('/notes/cross-entropy/');
  await waitFor('!!document.querySelector("youtube-preview[data-ready]")');
  await evaluate('document.querySelector("youtube-preview button").focus()');
  await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', text: '\r', unmodifiedText: '\r', windowsVirtualKeyCode: 13 });
  await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  await waitFor('!!document.querySelector("youtube-preview iframe")');
  assert.ok(await evaluate('document.querySelector("youtube-preview iframe").src.startsWith("https://www.youtube-nocookie.com/embed/")'));
  assert.ok(await evaluate('!!document.querySelector(".youtube-preview figcaption a")'));

  // Index coverage for every textbook chapter and the renamed real note.
  await navigate('/');
  const indexEntries = await evaluate('(async()=>{const pf=await import(' + JSON.stringify(base + '/pagefind/pagefind.js') + ');const result=await pf.search(null);return Promise.all(result.results.map(async r=>(await r.data()).url));})()');
  for (const id of [...textbookGroups.flatMap(g => g.chapters).map(c => c.id), 'notes/cross-entropy']) {
    assert.ok(indexEntries.some(u => new URL(u, base + '/').pathname.endsWith('/' + id + '/')), 'Search missing ' + id);
  }
  for (const width of [1440, 921, 920, 390]) {
    await cdp('Emulation.setDeviceMetricsOverride', { width, height: 1000, deviceScaleFactor: 1, mobile: width === 390 });
    for (const [route, query] of [[vision, 'Обработка изображений'], ['/notes/cross-entropy/', 'Кросс-энтропия'], ['/courses/ai-design/2026-fall/', 'конструировании'], ['/about/', 'Максим']]) {
      await navigate('/');
      await waitFor('!!document.querySelector("button[data-open-modal]:not([disabled])")');
      await evaluate('document.querySelector("button[data-open-modal]").click()');
      await waitFor('!!document.querySelector(".pagefind-ui__search-input")');
      await evaluate('document.querySelector(".pagefind-ui__search-input").focus()');
      await cdp('Input.insertText', { text: query });
      await waitFor('[...document.querySelectorAll(".pagefind-ui__result-link")].some(a=>a.href.split("#")[0]===' + JSON.stringify(base + route) + ')');
      await evaluate('[...document.querySelectorAll(".pagefind-ui__result-link")].find(a=>a.href.split("#")[0]===' + JSON.stringify(base + route) + ').click()');
      await waitFor('location.href.split("#")[0]===' + JSON.stringify(base + route) + '&&!!document.querySelector("h1")');
      if (route === vision) assert.ok(!await evaluate(`document.querySelector('${back}')`));
    }
  }
  await navigate('/');
  const hidden = await evaluate('(async()=>{const pf=await import(' + JSON.stringify(base + '/pagefind/pagefind.js') + ');const all=await pf.search(null);return Promise.all(all.results.map(async r=>(await r.data()).url));})()');
  assert.ok(hidden.length > 0);
  assert.ok(!hidden.some(u => /\/guides\/(authoring-example|git)\/|\/courses\/ml\/|\/notes\/note-1\/|\/migration\/|\/design\//.test(u)));
  for (const { from, to } of legacyRoutes) {
    const result = await cdp('Page.navigate', { url: base + from });
    assert.equal(result.errorText, undefined);
    await waitFor('location.href === ' + JSON.stringify(base + to) + ' && document.readyState === "complete" && !!document.querySelector("h1")');
  }
  console.log('PASS: ' + legacyRoutes.length + ' static redirects followed by the browser.');
  console.log('PASS: ' + pages + ' desktop/mobile light/dark page checks; mobile menu; YouTube activation; 10 chapters and renamed note in search; 16 search result clicks; no private routes in search.');
} finally { await browser.close(); }
