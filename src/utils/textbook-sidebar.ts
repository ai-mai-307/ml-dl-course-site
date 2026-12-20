import { defineRouteMiddleware, type StarlightRouteData } from '@astrojs/starlight/route-data';
import { getCollection } from 'astro:content';
import { courseTitle, courseUrl } from './courses';
import { isVisible } from './publishing';
import { navigation } from './navigation';

type Item = StarlightRouteData['sidebar'][number];

// Page-local index.md/assets folders otherwise produce redundant one-link groups.
// Keep Starlight's generated links, order, active state and native draft filtering.
function compact(item: Item): Item {
  if (item.type === 'link') return item;
  const entries = item.entries.map(compact);
  if (entries.length === 1 && entries[0]!.type === 'link') return entries[0]!;
  return { ...item, entries };
}

export const onRequest = defineRouteMiddleware(async ({ locals, url }) => {
  // A lone fallback link to the page title does not need a navigation column.
  const items = locals.starlightRoute.toc?.items;
  if (items?.length === 1 && !items[0]!.children.length) locals.starlightRoute.toc = undefined;

  const route = locals.starlightRoute;
  const base = import.meta.env.BASE_URL;
  const { section, child, term, links } = navigation(url.pathname, base);
  const active = links.find(link => link.active);
  const group = route.sidebar.find(item => item.type === 'group' && item.label === active?.title);
  // The mobile drawer always exists, including on splash pages. Only local
  // entries reserve a desktop column. Leave Starlight pagination untouched.
  route.hasSidebar = true;
  route.sidebar = [];
  if (section === 'courses' && term) {
    const peers = await getCollection('courses', entry =>
      entry.data.termId === term && isVisible(entry, import.meta.env.DEV));
    route.sidebar = peers.map(entry => ({
      type: 'link' as const, label: courseTitle(entry), href: courseUrl(entry, base),
      isCurrent: entry.data.courseId === child, attrs: {}, badge: undefined,
    })).sort((a, b) => b.label.length - a.label.length || a.label.localeCompare(b.label, 'ru'));
  } else if (child && group?.type === 'group') {
    route.sidebar = group.entries.filter(item => item.type !== 'link' || item.href !== active?.href)
      .map(item => section === 'textbook' && item.type === 'group'
        ? { ...item, entries: item.entries.map(compact) }
        : item);
  }
});
