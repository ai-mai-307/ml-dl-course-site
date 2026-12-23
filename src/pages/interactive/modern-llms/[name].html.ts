import type { APIRoute, GetStaticPaths } from 'astro';

const labs = import.meta.glob<string>('../../../components/interactive/modern-llms/*.html', {
  eager: true, query: '?raw', import: 'default',
});

export const getStaticPaths = (() =>
  Object.entries(labs).map(([file, page]) => ({
    params: { name: file.split('/').pop()!.replace(/\.html$/, '') },
    props: { page },
  }))) satisfies GetStaticPaths;

export const GET: APIRoute = ({ props }) =>
  new Response(props.page as string, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
