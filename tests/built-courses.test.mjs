import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { parse as parseYaml } from 'yaml';
import { parse } from 'parse5';
import { fallCourses, organizationalRoles } from './fixtures/public-courses.mjs';

const dist = new URL('../dist/', import.meta.url);
const nodes = (n) => [n, ...(n.childNodes ?? []).flatMap(nodes)];
const attr = (n, key) => n.attrs?.find((a) => a.name === key)?.value;
const text = (n) => n.value ?? (n.childNodes ?? []).map(text).join('');
const content = (n) => nodes(n).find((e) => attr(e, 'class')?.split(' ').includes('sl-markdown-content'));
const html = async (route) => parse(await readFile(new URL(route + '/index.html', dist), 'utf8'));
const prefix = '/ml-dl-course-site/';

test('public course index lists exactly the three Fall 2026 courses with their audiences and term', async () => {
  const catalog = await html('courses');
  assert.ok(!nodes(catalog).some(n => ['prev', 'next'].includes(attr(n, 'rel'))));
  const page = content(catalog);
  const groups = nodes(page).filter(n => n.tagName === 'details');
  assert.equal(groups.length, 1);
  assert.notEqual(attr(groups[0], 'open'), undefined);
  assert.deepEqual(nodes(groups[0]).filter(n => n.tagName === 'h2').map(text), ['Осень 2026']);
  assert.deepEqual(nodes(page).filter(n => attr(n, 'scope') === 'col').map(text), ['Курс', 'Аудитория', 'Тем', 'Статус']);
  const links = nodes(page).filter((n) => n.tagName === 'a');
  assert.equal(links.length, fallCourses.length);
  for (const course of fallCourses) {
    const link = links.find((n) => attr(n, 'href') === prefix + 'courses/' + course.id + '/2026-fall/');
    assert.ok(link, course.id);
    assert.equal(text(link), course.title);
    const row = link.parentNode.parentNode;
    assert.equal(row.tagName, 'tr');
    const cells = nodes(row).filter(n => n.tagName === 'td');
    const manifest = parseYaml(await readFile(new URL('../src/content/courses/' + course.id + '/2026-fall.yaml', import.meta.url), 'utf8'));
    assert.equal(text(cells[0]), course.audience);
    assert.equal(text(cells[1]).replace(/^Тем:\s*/, ''), String(manifest.modules.filter(m => m.published !== false).length));
    assert.equal(text(cells[2]), 'Идёт обучение');
    assert.ok(!text(page).includes(manifest.description.trim()));
  }
  assert.equal((text(page).match(/Осень 2026/g) ?? []).length, 1);
  assert.doesNotMatch(text(page), /демонстра|не опубликован/i);
});

for (const course of fallCourses) {
  test('published course and organizational documents: ' + course.id, async () => {
    const route = 'courses/' + course.id + '/2026-fall';
    const page = await html(route);
    const elements = nodes(page);
    assert.equal(text(elements.find((n) => n.tagName === 'h1')), course.title);
    assert.ok(text(page).includes(course.audience));
    assert.match(text(content(page)), /Идёт обучение/);
    if (course.id === 'intro-ml-dl-pish') {
      assert.doesNotMatch(text(page), /Скоро начнётся/);
      assert.match(text(content(page)), /5 ноября 2026 года/);
    }
    assert.match(text(page), /Осень 2026/);
    assert.ok(!elements.some((n) => attr(n, 'class')?.includes('draft-banner')));
    const info = elements.find((n) => attr(n, 'aria-labelledby') === 'course-information');
    const curriculum = elements.find((n) => attr(n, 'aria-labelledby') === 'curriculum');
    assert.deepEqual(nodes(info).filter((n) => attr(n, 'data-course-page-role')).map((n) => attr(n, 'data-course-page-role')), organizationalRoles);
    const modules = nodes(curriculum).filter((n) => attr(n, 'aria-labelledby')?.startsWith('module-'));
    const manifest = parseYaml(await readFile(new URL('../src/content/' + route + '.yaml', import.meta.url), 'utf8'));
    const visible = manifest.modules.flatMap((item, index) => item.published === false ? [] : [{ ...item, position: index + 1 }]);
    assert.equal(modules.length, visible.length);
    for (const [index, module] of modules.entries()) {
      const expected = visible[index];
      const id = 'module-' + expected.position;
      assert.equal(attr(module, 'aria-labelledby'), id);
      assert.equal(elements.filter(n => attr(n, 'id') === id).length, 1);
      assert.ok(elements.some(n => attr(n, 'href') === '#' + id));
      assert.doesNotMatch(text(module), /Материалы появятся позже/);
      if (!expected.resources?.length && !expected.description) {
        assert.ok(!nodes(module).some(n => ['button', 'svg'].includes(n.tagName)));
        const cells = nodes(module).filter(n => n.tagName === 'td');
        assert.equal(cells.length, nodes(curriculum).filter(n => attr(n, 'scope') === 'col').length - 1);
        assert.ok(cells.every(n => text(n) === '—'));
      }
      const links = nodes(module).filter(n => n.tagName === 'a');
      assert.deepEqual(links.map(n => attr(n, 'href')).sort(),
        (expected.resources ?? []).map(r => r.href ?? prefix + r.doc + '/' +
          (['theory', 'guide', 'assignment'].includes(r.role) ? `?course=${course.id}&term=2026-fall&module=${expected.position}` : '')).sort(), id);
      for (const button of nodes(module).filter(n => n.tagName === 'button')) {
        const target = nodes(module).find(n => attr(n, 'id') === attr(button, 'aria-controls'));
        assert.ok(target && text(target).trim() && attr(target, 'hidden') === undefined);
      }
    }
    if (!modules.length) assert.match(text(curriculum), /Модули пока не опубликованы/);
    else {
      assert.doesNotMatch(text(curriculum), /Модули пока не опубликованы/);
      for (const module of modules) {
        assert.ok(nodes(module).some((n) => n.tagName === 'h3'));
        assert.ok(attr(module, 'aria-labelledby')?.startsWith('module-'));
      }
    }
    for (const role of organizationalRoles) {
      const href = prefix + route + '/' + role + '/';
      assert.ok(nodes(info).some((n) => n.tagName === 'a' && attr(n, 'href') === href));
      const doc = await html(route + '/' + role);
      assert.equal(nodes(doc).filter((n) => n.tagName === 'h1').length, 1);
      const source = await readFile(new URL('../src/content/docs/' + route + '/' + role + '.md', import.meta.url), 'utf8');
      if (source.includes('Информация обновляется.')) {
        const first = content(doc).childNodes.find((n) => n.tagName);
        assert.equal(attr(first, 'data-callout'), 'warning');
        assert.match(text(first), /Информация обновляется/);
      }
      assert.ok(nodes(doc).some((n) => n.tagName === 'a' && attr(n, 'href') === '../'));
      assert.ok(!nodes(doc).some(n => attr(n, 'data-sources')), 'no duplicate program link');
    }
  });
}
