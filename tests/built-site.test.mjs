import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { parse } from 'parse5';

const dist = new URL('../dist/', import.meta.url);
const sections = [['textbook', 'Учебник'], ['courses', 'Курсы'], ['guides', 'Инструкции'], ['notes', 'Заметки'], ['about', 'Обо мне']];
const nodes = (n) => [n, ...(n.childNodes ?? []).flatMap(nodes)];
const attr = (n, key) => n.attrs?.find((a) => a.name === key)?.value;
const text = (n) => n.value ?? (n.childNodes ?? []).map(text).join('');
const hasClass = (n, name) => attr(n, 'class')?.split(' ').includes(name);
const load = async (route) => parse(await readFile(new URL(route + 'index.html', dist), 'utf8'));

test('production home presents the five public sections without the opening-soon message', async () => {
  const page = await load('');
  assert.ok(text(nodes(page).find((n) => n.tagName === 'h1')).trim().length > 0);
  assert.match(text(page), /Учебник, материалы курсов, практические инструкции и авторские заметки\./);
  assert.doesNotMatch(text(page), /Новая версия сайта готовится к открытию|Пример оформления/);
  const nav = nodes(page).find((n) => n.tagName === 'nav' && attr(n, 'aria-label') === 'Разделы сайта');
  assert.ok(nav);
  assert.deepEqual(nodes(nav).filter((n) => n.tagName === 'a').map((n) => [attr(n, 'href'), text(n)]), sections.map(([route, label]) => ['/ml-dl-course-site/' + route + '/', label]));
});

test('header and mobile drawer share the five sections on every type of page', async () => {
  const overview = ['', ...sections.map(([path]) => path + '/'), 'notes/cross-entropy/'];
  for (const route of [...overview, 'textbook/dl/audio/', 'courses/deep-learning/2026-fall/', 'guides/jupyter-python/']) {
    const all = nodes(await load(route));
    const header = all.find(n => hasClass(n, 'site-sections'));
    const sidebar = all.find(n => attr(n, 'id') === 'starlight__sidebar');
    const mobile = nodes(sidebar).filter(n => hasClass(n, 'section-link'));
    for (const links of [nodes(header).filter(n => n.tagName === 'a'), mobile]) {
      assert.deepEqual(links.map(n => [attr(n, 'href'), text(n).trim()]),
        sections.map(([path, label]) => ['/ml-dl-course-site/' + path + '/', label]), route);
      const active = links.filter(n => attr(n, 'aria-current') === 'true');
      assert.deepEqual(active.map(n => attr(n, 'href')), route ? ['/ml-dl-course-site/' + route.split('/')[0] + '/'] : []);
    }
    assert.ok(mobile.every(link => nodes(link).some(n => n.tagName === 'svg')));
    assert.doesNotMatch(text(sidebar), /Материалы сайта|Пример оформления|демонстра/i);
    assert.equal(all.some(n => attr(n, 'data-panel') === 'left'), !overview.includes(route));
    assert.equal(all.some(n => hasClass(n, 'local-nav')), !overview.includes(route));
    assert.equal(all.filter(n => n.tagName === 'site-search').length, 1);
    assert.equal(all.filter(n => n.tagName === 'starlight-theme-select').length, 1);
    if (route === 'notes/' || route === 'about/') {
      const pagination = all.find((n) => hasClass(n, 'pagination-links'));
      assert.ok(!pagination || !nodes(pagination).some((n) => n.tagName === 'a'));
    }
  }
});

test('published Notes and About are accessible without assuming empty author content', async () => {
  const notes = nodes(await load('notes/')).find((n) => hasClass(n, 'sl-markdown-content'));
  const articles = nodes(notes).filter((n) => n.tagName === 'article');
  assert.ok(articles.length > 0);
  assert.doesNotMatch(text(notes), /Заметок пока нет/);
  assert.ok(nodes(notes).some((n) => attr(n, 'href') === '/ml-dl-course-site/notes/cross-entropy/'));
  const note = await load('notes/cross-entropy/');
  assert.ok(nodes(note).some((n) => n.tagName === 'time'));
  assert.equal(text(nodes(note).find((n) => n.tagName === 'h1')), 'Кросс-энтропия');
  assert.ok(nodes(note).some((n) => n.tagName === 'youtube-preview'));
  assert.equal(nodes(note).filter((n) => n.tagName === 'iframe').length, 0);
  const about = nodes(await load('about/')).find((n) => hasClass(n, 'sl-markdown-content'));
  assert.ok(text(about).trim().length > 0);
  const source = await readFile(new URL('../src/content/docs/about/index.md', import.meta.url), 'utf8');
  assert.match(source, /\ncontentKind: reference\r?\n/);
  assert.match(source, /\ndraft: false\r?\n/);
});

test('local course navigation contains only semester peers and marks the parent course', async () => {
  const base = '/ml-dl-course-site/';
  const courses = [
    ['deep-learning', 'Глубокое машинное обучение'],
    ['intro-ml-dl-pish', 'Введение в ML и DL · ПИШ'],
    ['ai-design', 'ИИ в конструировании'],
  ];
  const expected = courses.map(([id, label]) => ['courses/' + id + '/2026-fall/', label]);
  const routes = ['courses/intro-ml-dl-pish/2026-fall/assignments/hw-04/'];
  for (const [id] of courses) {
    for (const leaf of ['', 'overview/', 'assessment/', 'schedule/', 'exam/', 'resources/']) {
      routes.push('courses/' + id + '/2026-fall/' + leaf);
    }
  }
  for (const route of routes) {
    const page = await load(route);
    const sidebar = nodes(page).find(n => hasClass(n, 'course-nav'));
    assert.equal(text(nodes(sidebar).find(n => hasClass(n, 'section-title'))), 'Курсы · Осень 2026');
    const links = nodes(sidebar).filter(n => n.tagName === 'a');
    assert.deepEqual(links.map(n => [attr(n, 'href'), text(n).trim()]),
      expected.map(([path, label]) => [base + path, label]), route);
    const current = links.filter(n => attr(n, 'aria-current') === 'page');
    assert.deepEqual(current.map(n => attr(n, 'href')), [base + route.split('/').slice(0, 3).join('/').replace(/\/?$/, '/')], route);
    assert.ok(!links.some(link => nodes(link).some(n => n.tagName === 'svg')));
  }
});
