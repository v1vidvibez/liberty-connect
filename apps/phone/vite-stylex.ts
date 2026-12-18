import { transformAsync } from '@babel/core';
import stylex from '@stylexjs/babel-plugin';
import path from 'node:path';
import type { Plugin, ViteDevServer } from 'vite';

type Rule = [string, { ltr: string; rtl?: string | null }, number];
const VIRTUAL = 'virtual:stylex.css';
const RESOLVED = `\0${VIRTUAL}`;
const MARK = '.stylex-rules-placeholder{--stylex:pending}';

export function stylexVite(): Plugin {
  const rules = new Map<string, Rule>();
  let dev = false;
  let server: ViteDevServer | undefined;
  let queued: ReturnType<typeof setTimeout> | undefined;
  const css = () => stylex.processStylexRules([...rules.values()], true);

  const duoRoot = path.resolve(__dirname, 'src/renderer/duo');
  const aliases = {
    '@duo/uikit/*': [path.join(duoRoot, 'uikit/*')],
    '@duo/sdk/*': [path.join(duoRoot, 'sdk/*')],
    '@duo/fixtures/*': [path.join(duoRoot, 'fixtures/*')],
    '@duo/apps/*': [path.join(duoRoot, 'apps/*')],
  };

  const refresh = () => {
    if (!server) return;
    if (queued) clearTimeout(queued);
    queued = setTimeout(() => {
      queued = undefined;
      const clientEnv = server?.environments?.client;
      if (clientEnv) {
        const mod = clientEnv.moduleGraph.getModuleById(RESOLVED);
        if (mod) void clientEnv.reloadModule(mod);
      } else if (server) {
        const mod = server.moduleGraph.getModuleById(RESOLVED);
        if (mod) void server.reloadModule(mod);
      }
    }, 250);
  };

  return {
    name: 'stylex',
    enforce: 'pre',
    configResolved(c) {
      dev = c.command === 'serve';
    },
    configureServer(s) {
      server = s;
    },
    resolveId(id) {
      return id === VIRTUAL ? RESOLVED : undefined;
    },
    load(id) {
      return id === RESOLVED ? (dev ? css() : MARK) : undefined;
    },
    async transform(source, id) {
      const cleanPath = (id.split('?')[0] ?? id).replace(/\\/g, '/');
      if (!/\.tsx?$/.test(cleanPath) || !source.includes('@stylexjs/stylex')) return undefined;
      if (cleanPath.includes('/node_modules/')) return undefined;

      const out = await transformAsync(source, {
        filename: cleanPath,
        babelrc: false,
        configFile: false,
        parserOpts: { plugins: ['typescript', 'jsx'] },
        plugins: [
          [
            stylex,
            {
              dev,
              runtimeInjection: false,
              treeshakeCompensation: true,
              enableMediaQueryOrder: false,
              aliases,
              unstable_moduleResolution: {
                type: 'commonJS',
                rootDir: path.resolve(__dirname),
              },
            },
          ],
        ],
      });

      let added = false;
      for (const r of (out?.metadata as { stylex?: Rule[] })?.stylex ?? []) {
        if (!rules.has(r[0])) added = true;
        rules.set(r[0], r);
      }
      if (dev && added) refresh();
      return out?.code ? { code: out.code, map: null } : undefined;
    },
    handleHotUpdate({ server: s, modules }) {
      const cssMod = s.moduleGraph.getModuleById(RESOLVED);
      return cssMod && !modules.includes(cssMod) ? [...modules, cssMod] : undefined;
    },
    generateBundle(_, bundle) {
      for (const item of Object.values(bundle)) {
        if (
          item.type !== 'asset' ||
          typeof item.source !== 'string' ||
          !item.source.includes('.stylex-rules-placeholder')
        ) {
          continue;
        }
        item.source = item.source.replace(/\.stylex-rules-placeholder\s*\{[^}]*\}/, css());
      }
    },
  };
}
