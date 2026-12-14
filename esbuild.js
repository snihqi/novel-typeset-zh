const esbuild = require('esbuild');
const production = process.argv.includes('--production');
const watch = process.argv.includes('--watch');

async function main() {
  const extCtx = await esbuild.context({
    entryPoints: ['src/extension.ts'],
    bundle: true,
    format: 'cjs',
    minify: production,
    platform: 'node',
    outfile: 'dist/extension.js',
    external: ['vscode'],
    logLevel: 'info',
  });

  const webCtx = await esbuild.context({
    entryPoints: ['src/webview/main.ts'],
    bundle: true,
    format: 'iife',
    minify: production,
    platform: 'browser',
    outfile: 'dist/webview.js',
    logLevel: 'info',
  });

  const sideCtx = await esbuild.context({
    entryPoints: ['src/webview/sidebar.ts'],
    bundle: true,
    format: 'iife',
    minify: production,
    platform: 'browser',
    outfile: 'dist/sidebar.js',
    logLevel: 'info',
  });

  if (watch) {
    await extCtx.watch();
    await webCtx.watch();
    await sideCtx.watch();
  } else {
    await extCtx.rebuild();
    await webCtx.rebuild();
    await sideCtx.rebuild();
    await extCtx.dispose();
    await webCtx.dispose();
    await sideCtx.dispose();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
