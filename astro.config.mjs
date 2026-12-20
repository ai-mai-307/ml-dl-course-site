// @ts-check
import { defineConfig } from 'astro/config';
import { legacyRedirects } from './src/utils/legacy-routes.mjs';
import starlight from '@astrojs/starlight';
import { satteri } from '@astrojs/markdown-satteri';
import { obsidianCallouts } from './src/plugins/obsidian-callouts.ts';
import { youtubePreviews } from './src/plugins/youtube.ts';
import { math } from './src/plugins/math.ts';
import { codeLanguage } from './src/plugins/code-language.ts';
import { sections } from './src/utils/navigation.ts';

const siteBase = '/ml-dl-course-site';

export default defineConfig({
  site: 'https://ai-mai-307.github.io',
  base: siteBase,
  output: 'static',
  trailingSlash: 'always',
  redirects: legacyRedirects(siteBase),
  image: { service: { entrypoint: './src/utils/image-service.ts' } },
  markdown: {
    processor: satteri({
      features: {
        math: true,
        // Parse the generated KaTeX HTML into elements, also when compiling MDX.
        rawHtml: true,
        smartPunctuation: false,
        gfm: { footnotes: { label: 'Сноски', backLabel: 'Вернуться к ссылке {reference}' } },
      },
      mdastPlugins: [youtubePreviews(siteBase), obsidianCallouts, math],
      hastPlugins: [codeLanguage],
    }),
  },
  vite: {
    server: {
      watch: {
        ignored: ['**/.venv/**', '**/.tools/**', '**/site/**'],
      },
    },
  },
  integrations: [
    starlight({
      title: 'Введение в машинное и глубокое обучение',
      components: {
        PageFrame: './src/components/SiteFrame.astro',
        PageTitle: './src/components/SitePageTitle.astro',
        Header: './src/components/SiteHeader.astro',
        Sidebar: './src/components/SiteSidebar.astro',
      },
      routeMiddleware: './src/utils/textbook-sidebar.ts',
      customCss: ['katex/dist/katex.min.css', './src/styles/content.css', './src/styles/design.css'],
      // The default 404 canonical uses /404/ even though static output is 404.html.
      disable404Route: true,
      locales: {
        root: { label: 'Русский', lang: 'ru' },
      },
      sidebar: [
        ...sections.map(({ path, title: label }) => {
          const link = `/${path}/`;
          if (path === 'textbook') return { label, items: [
            { label: 'Обзор учебника', link },
            { label: 'Машинное обучение', collapsed: true, items: [{ autogenerate: { directory: 'textbook/ml' } }] },
            { label: 'Глубокое обучение', collapsed: true, items: [{ autogenerate: { directory: 'textbook/dl' } }] },
          ] };
          if (path === 'guides') return { label, items: [
            { label: 'Обзор инструкций', slug: 'guides' },
            { label: 'Jupyter: Colab и VS Code', slug: 'guides/jupyter-python' },
            { label: 'GitHub Classroom — архив', slug: 'guides/github-classroom' },
            { label: 'DataSphere — требует обновления', items: [
              { slug: 'guides/datasphere/clone-repository' },
              { slug: 'guides/datasphere/commit-and-push' },
              { slug: 'guides/datasphere/datasets' },
              { slug: 'guides/datasphere/budget' },
            ] },
            ...(process.env.NODE_ENV === 'development'
              ? [{ label: 'Пример оформления', slug: 'guides/authoring-example' }]
              : []),
          ] };
          return path === 'about' ? { label, slug: path } : { label, link };
        }),
      ],
    }),
  ],
});
