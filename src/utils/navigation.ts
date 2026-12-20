export const sections = [
  { path: 'textbook', title: 'Учебник', icon: 'theory', description: 'Теория машинного и глубокого обучения, организованная по темам.' },
  { path: 'courses', title: 'Курсы', icon: 'exam', description: 'Материалы занятий и организационная информация для студентов.' },
  { path: 'guides', title: 'Инструкции', icon: 'manual', description: 'Практические инструкции. Архивные материалы отмечены предупреждениями.' },
  { path: 'notes', title: 'Заметки', icon: 'notebook', description: 'Авторские статьи и короткие заметки.' },
  { path: 'about', title: 'Обо мне', icon: 'person', description: 'Об авторе сайта, преподавании и других проектах.' },
] as const;

export function navigation(pathname: string, base: string) {
  const [section, child, term, leaf] = pathname.slice(base.length).split('/');
  const links = sections.map(item => ({
    ...item, href: base + item.path + '/', active: section === item.path,
  }));
  const program = section === 'courses' && term && !leaf;
  return { section, child, term, links, scope: program ? 'course' : section === 'textbook' ? 'textbook' : 'site' };
}
