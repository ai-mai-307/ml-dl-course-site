import type { CollectionEntry } from 'astro:content';

type Course = CollectionEntry<'courses'>;
type Doc = CollectionEntry<'docs'>;
type Resource = Course['data']['modules'][number]['resources'][number];
type CoursePage = Course['data']['pages'][number];
type DocReference = Extract<Resource, { type: 'doc' }>['doc'];

export const statusLabels: Record<Course['data']['status'], string> = {
  draft: 'Черновик', upcoming: 'Скоро начнётся', active: 'Идёт обучение', completed: 'Завершён', archived: 'Архив',
};

export const roleLabels: Record<Resource['role'], string> = {
  theory: 'Теория', assignment: 'Задания', guide: 'Инструкции',
  notebook: 'Ноутбуки', slides: 'Слайды', repository: 'Репозитории',
  exam: 'Экзамен', competition: 'Соревнования', other: 'Другие материалы',
};

export const pageRoleLabels: Record<CoursePage['role'], string> = {
  overview: 'Обзор курса', assessment: 'Оценивание', exam: 'Аттестация',
  schedule: 'Расписание', policy: 'Правила курса', resources: 'Общие ресурсы', other: 'Другое',
};

function sitePath(base: string, id: string) {
  const prefix = base.replace(/\/$/, '');
  const path = id.normalize().split('/').filter(Boolean).map(encodeURIComponent).join('/');
  return `${prefix}/${path}${path ? '/' : ''}`;
}

export function courseUrl(course: Course, base: string) {
  return sitePath(base, `courses/${course.data.courseId}/${course.data.termId}`);
}

export function courseTitle(course: Course) {
  return course.data.shortTitle?.trim() || course.data.title;
}

type ModuleSource = Pick<Course['data'], 'courseId' | 'termId'>;

function contextual(item: Pick<Resource, 'type' | 'role'>) {
  return item.type === 'doc' && ['theory', 'guide', 'assignment'].includes(item.role);
}

export function materialHref(item: Pick<Resource, 'type' | 'role'> & { href: string }, course: ModuleSource, position: number) {
  if (!contextual(item)) return item.href;
  const url = new URL(item.href, 'https://site.invalid');
  url.searchParams.set('course', course.courseId);
  url.searchParams.set('term', course.termId);
  url.searchParams.set('module', String(position));
  return url.pathname + url.search + url.hash;
}

/** Match collection IDs (including custom slugs), never a client-supplied return URL. */
export function documentSources(courses: Course[], docId: string, base: string) {
  return courses.flatMap(course => {
    let row = 0;
    return course.data.modules.flatMap((module, index) => {
      if (!module.published) return [];
      row++;
      if (!module.resources.some(item => item.type === 'doc' && item.doc.id === docId && contextual(item))) return [];
      const position = index + 1;
      return [{
        course: course.data.courseId, term: course.data.termId, module: String(position),
        href: courseUrl(course, base) + '#module-' + position,
        label: `К теме ${String(row).padStart(2, '0')} курса «${courseTitle(course)}»`,
      }];
    });
  });
}

const seasons: Record<string, string> = {
  spring: 'Весна', summer: 'Лето', fall: 'Осень', winter: 'Зима',
};

export function catalogTerms(courses: Course[]) {
  const groups = new Map<string, Course[]>();
  for (const course of courses) {
    const { termId } = course.data;
    const group = groups.get(termId);
    if (group) group.push(course);
    else groups.set(termId, [course]);
  }
  const order = Object.keys(seasons);
  const rank = (term: string) => {
    const [year, season] = term.split('-');
    return Number(year) * order.length + order.indexOf(season);
  };
  return [...groups].sort(([a], [b]) => rank(b) - rank(a)).map(([termId, entries]) => ({
    termId, entries,
    open: groups.size === 1 || entries.some(({ data }) => data.status !== 'completed' && data.status !== 'archived'),
  }));
}

export function termLabel(term: string) {
  const [year, season] = term.split('-');
  return `${seasons[season]} ${year}`;
}

/** Resolve every reference before filtering unpublished modules. Do not copy document bodies. */
export async function resolveCourse(
  course: Course,
  getDoc: (reference: DocReference) => Promise<Doc | undefined>,
  base: string,
  development = false,
) {
  const { data } = course;
  const expectedId = `${data.courseId}/${data.termId}`;
  if (course.id !== expectedId) {
    throw new Error(`Course manifest "${course.id}": expected path "${expectedId}.yaml" to match courseId/termId.`);
  }
  async function resolveDoc(reference: DocReference, label: string | undefined, context: string, visible = true) {
    const doc = await getDoc(reference);
    if (!doc) throw new Error(`${context}: missing docs reference "${reference.id}".`);
    if (!development && visible && doc.data.draft) {
      throw new Error(`${context}: docs reference "${doc.id}" is a draft and has no production page.`);
    }
    // Starlight's public routes follow collection IDs, including custom slugs.
    const id = doc.id.replace(/(^|\/)index$/, '');
    return { label: label ?? doc.data.title, href: sitePath(base, id) };
  }
  const pages = await Promise.all(data.pages.map(async (page, index) => ({
    role: page.role, customLabel: page.label,
    ...await resolveDoc(page.doc, page.label, `Course manifest "${course.id}", page ${index + 1} (${page.role})`),
  })));
  const modules = await Promise.all(data.modules.map(async (module, index) => {
    // Use the manifest position, including unpublished modules. Labels never affect anchors.
    const position = index + 1;
    const resources = await Promise.all(module.resources.map(async (resource) => {
      if (resource.type === 'link') return resource;
      return {
        type: resource.type,
        role: resource.role,
        ...await resolveDoc(resource.doc, resource.label, `Course manifest "${course.id}", module ${position}`, module.published),
      };
    }));
    const groups = (Object.keys(roleLabels) as Resource['role'][])
      .map((role) => ({ role, label: roleLabels[role], resources: resources.filter((item) => item.role === role) }))
      .filter((group) => group.resources.length > 0);
    return {
      position, label: module.label ?? String(position), title: module.title,
      description: module.description, published: module.published, groups,
    };
  }));
  return { ...data, pages, modules: modules.filter((module) => module.published) };
}

export function formatCourseDate(date: Date) {
  const day = date.getUTCDate();
  const year = date.getUTCFullYear();
  const month = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', timeZone: 'UTC' })
    .formatToParts(date).find((part) => part.type === 'month')?.value ?? '';
  return `${day} ${month} ${year} года`;
}

export type ResolvedCourse = Awaited<ReturnType<typeof resolveCourse>>;
