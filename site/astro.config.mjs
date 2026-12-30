import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';
// From editors/textmate of Blood 0.0.26, under the license next to it.
import blood from './src/grammar/blood.tmLanguage.json' with { type: 'json' };

const repo = 'serotype';
const site = 'https://dass-blood.github.io';
const base = `/${repo}/`;
const group = (label, ...pages) => ({ label, items: pages.map((slug) => ({ slug })) });
const card = `${site}${base}social-preview.png`;

export default defineConfig({
  site,
  base,
  trailingSlash: 'always',
  publicDir: '../assets',
  integrations: [
    starlight({
      title: repo,
      favicon: '/icon.png',
      head: [
        { tag: 'meta', attrs: { property: 'og:image', content: card } },
        { tag: 'meta', attrs: { property: 'og:image:width', content: '1280' } },
        { tag: 'meta', attrs: { property: 'og:image:height', content: '640' } },
        { tag: 'meta', attrs: { property: 'og:image:alt', content: 'serotype: Both sides of OpenID Connect' } },
        { tag: 'meta', attrs: { name: 'twitter:image', content: card } },
      ],
      components: {
        Header: './src/components/Header.astro',
        ThemeProvider: './src/components/Theme.astro',
        Hero: './src/components/Hero.astro',
        Footer: './src/components/Footer.astro',
      },
      customCss: ['./src/theme.css'],
      expressiveCode: {
        shiki: { langs: [{ ...blood, name: 'blood' }] },
        // Signatures with needs and fails are long, and what they need should not be out of sight.
        defaultProps: { wrap: true },
        styleOverrides: { borderRadius: '8px', codeFontSize: '0.875rem' },
      },
      social: [{ icon: 'github', label: 'GitHub', href: `https://github.com/dass-blood/${repo}` }],
      sidebar: [
        group('Get started', 'overview', 'installation', 'quickstart'),
        group('Guides', 'guides/relying-party', 'guides/provider', 'guides/demo-server', 'guides/fapi2'),
        group('Packages', 'modules/jose', 'modules/core', 'modules/rp', 'modules/op', 'modules/web'),
        group('Reference', 'reference/specifications', 'reference/security', 'reference/conformance'),
        group('Development', 'development/architecture', 'development/contributing'),
      ],
    }),
  ],
});
