import type { APIRoute, GetStaticPaths } from 'astro';
import attention from '../../../components/interactive/transformer/attention.html?raw';
import masks from '../../../components/interactive/transformer/masks.html?raw';
import generation from '../../../components/interactive/transformer/generation.html?raw';

export const getStaticPaths = (() =>
  Object.entries({ attention, masks, generation }).map(([name, page]) => ({
    params: { name }, props: { page },
  }))) satisfies GetStaticPaths;

export const GET: APIRoute = ({ props }) =>
  new Response(props.page as string, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
