import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import * as esbuild from 'esbuild';

const SCRIPT_DIR = import.meta.dir;
const REPO_ROOT = path.resolve(SCRIPT_DIR, '../..');
const MAC_BUILD = path.join(REPO_ROOT, '.mac-build');
const RUNTIME = path.join(MAC_BUILD, 'runtime');
const PG_RAW = path.join(MAC_BUILD, 'pg-raw', 'package', 'native');

function copyRecursive(src: string, dst: string) {
  fs.cpSync(src, dst, { recursive: true, force: true, dereference: true });
}

function cleanDir(dir: string) {
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
}

function isForeignPlatformPkg(pkgName: string): boolean {
  if (/linux|win32|freebsd|android|musl/i.test(pkgName)) return true;
  if (pkgName.includes('darwin-x64')) return true;
  return false;
}

function resolvePkgSource(pkgName: string, searchBases: string[]): string | null {
  for (const base of searchBases) {
    const candidate = path.join(base, pkgName);
    if (fs.existsSync(path.join(candidate, 'package.json'))) {
      return candidate;
    }
  }
  return null;
}

function copyRuntimeModules(rootPackages: string[], nmDst: string) {
  const defaultBases = [
    path.join(REPO_ROOT, 'server', 'node_modules'),
    path.join(REPO_ROOT, 'node_modules'),
  ];
  const visited = new Set<string>();
  const queue: Array<{ name: string; extraBases: string[] }> = rootPackages.map((name) => ({
    name,
    extraBases: [],
  }));

  while (queue.length > 0) {
    const { name, extraBases } = queue.shift()!;
    if (!name || visited.has(name) || isForeignPlatformPkg(name)) continue;

    const srcDir = resolvePkgSource(name, [...extraBases, ...defaultBases]);
    if (!srcDir) continue;
    visited.add(name);

    const dstDir = path.join(nmDst, name);
    fs.mkdirSync(path.dirname(dstDir), { recursive: true });
    copyRecursive(srcDir, dstDir);

    // Prune non-darwin-arm64 engine binaries inside copied packages if any
    if (name === '@prisma/client' || name === '.prisma/client') {
      // handled alongside .prisma/client copy below
    }

    try {
      const pkgJson = JSON.parse(fs.readFileSync(path.join(srcDir, 'package.json'), 'utf-8'));
      const nestedNm = path.join(srcDir, 'node_modules');
      const nextExtra = fs.existsSync(nestedNm) ? [nestedNm, ...extraBases] : extraBases;

      const allDeps = {
        ...(pkgJson.dependencies || {}),
        ...(pkgJson.optionalDependencies || {}),
      };
      for (const depName of Object.keys(allDeps)) {
        if (!visited.has(depName) && !isForeignPlatformPkg(depName)) {
          queue.push({ name: depName, extraBases: nextExtra });
        }
      }
    } catch {}
  }

  return visited.size;
}

async function main() {
  console.log('1. Preparing runtime directory...');
  cleanDir(RUNTIME);
  fs.mkdirSync(path.join(RUNTIME, 'bin'), { recursive: true });
  fs.mkdirSync(path.join(RUNTIME, 'dist'), { recursive: true });
  fs.mkdirSync(path.join(RUNTIME, 'server'), { recursive: true });
  fs.mkdirSync(path.join(RUNTIME, 'prisma'), { recursive: true });
  fs.mkdirSync(path.join(RUNTIME, 'node_modules'), { recursive: true });

  // Copy bun executable (darwin arm64)
  const bunPath = execFileSync('which', ['bun'], { encoding: 'utf-8' }).trim();
  fs.copyFileSync(bunPath, path.join(RUNTIME, 'bin', 'bun'));
  fs.chmodSync(path.join(RUNTIME, 'bin', 'bun'), 0o755);

  // Copy embedded PostgreSQL runtime (thin arm64 binaries & dylibs)
  if (!fs.existsSync(path.join(PG_RAW, 'bin', 'postgres'))) {
    throw new Error(`Embedded PostgreSQL binary not found at ${PG_RAW}. Run scripts/macos/build-dmg.sh to download it first.`);
  }
  console.log('2. Copying embedded PostgreSQL runtime...');
  const pgDst = path.join(RUNTIME, 'postgres');
  fs.mkdirSync(path.join(pgDst, 'bin'), { recursive: true });
  fs.mkdirSync(path.join(pgDst, 'lib'), { recursive: true });
  for (const bin of ['initdb', 'pg_ctl', 'postgres']) {
    const srcBin = path.join(PG_RAW, 'bin', bin);
    const dstBin = path.join(pgDst, 'bin', bin);
    execFileSync('lipo', ['-thin', 'arm64', srcBin, '-output', dstBin]);
    fs.chmodSync(dstBin, 0o755);
  }
  copyRecursive(path.join(PG_RAW, 'share'), path.join(pgDst, 'share'));

  const libEntries = fs.readdirSync(path.join(PG_RAW, 'lib'), { withFileTypes: true });
  for (const entry of libEntries) {
    if (entry.name.endsWith('.a')) continue;
    const src = path.join(PG_RAW, 'lib', entry.name);
    const dst = path.join(pgDst, 'lib', entry.name);
    if (entry.isDirectory()) {
      copyRecursive(src, dst);
      continue;
    }
    if (entry.name.endsWith('.dylib')) {
      try {
        execFileSync('lipo', ['-thin', 'arm64', src, '-output', dst], { stdio: 'ignore' });
      } catch {
        fs.copyFileSync(src, dst);
      }
      fs.chmodSync(dst, 0o755);
    } else {
      fs.copyFileSync(src, dst);
    }
  }

  // Build bootstrap.js
  console.log('3. Bundling bootstrap launcher...');
  await esbuild.build({
    entryPoints: [path.join(SCRIPT_DIR, 'bootstrap.ts')],
    bundle: true,
    minify: true,
    platform: 'node',
    target: 'node18',
    format: 'cjs',
    outfile: path.join(RUNTIME, 'dist', 'bootstrap.js'),
    external: ['pg-native'],
  });

  // Copy server bundle + vditor + frontend public
  console.log('4. Copying server bundle & frontend public assets...');
  fs.copyFileSync(path.join(REPO_ROOT, 'dist', 'index.js'), path.join(RUNTIME, 'dist', 'index.js'));
  fs.copyFileSync(path.join(REPO_ROOT, 'server', 'lute.min.js'), path.join(RUNTIME, 'dist', 'lute.min.js'));
  copyRecursive(path.join(REPO_ROOT, 'server', 'vditor'), path.join(RUNTIME, 'dist', 'vditor'));
  copyRecursive(path.join(REPO_ROOT, 'dist', 'public'), path.join(RUNTIME, 'server', 'public'));

  // Copy prisma schema, migrations & seed script
  console.log('5. Copying Prisma migrations & seed...');
  fs.copyFileSync(path.join(REPO_ROOT, 'prisma', 'schema.prisma'), path.join(RUNTIME, 'prisma', 'schema.prisma'));
  fs.copyFileSync(path.join(REPO_ROOT, 'prisma', 'seed.ts'), path.join(RUNTIME, 'prisma', 'seed.ts'));
  fs.copyFileSync(path.join(REPO_ROOT, 'prisma', 'defaultFonts.ts'), path.join(RUNTIME, 'prisma', 'defaultFonts.ts'));
  if (fs.existsSync(path.join(REPO_ROOT, 'prisma', 'seedfiles'))) {
    copyRecursive(path.join(REPO_ROOT, 'prisma', 'seedfiles'), path.join(RUNTIME, 'prisma', 'seedfiles'));
  }
  copyRecursive(path.join(REPO_ROOT, 'prisma', 'migrations'), path.join(RUNTIME, 'prisma', 'migrations'));

  // Copy .prisma/client (darwin-arm64 only) + recursive external runtime modules
  console.log('6. Copying external runtime node_modules with transitive dependencies...');
  const nmSrc = path.join(REPO_ROOT, 'node_modules');
  const nmDst = path.join(RUNTIME, 'node_modules');

  const prismaClientSrc = path.join(nmSrc, '.prisma', 'client');
  const prismaClientDst = path.join(nmDst, '.prisma', 'client');
  fs.mkdirSync(prismaClientDst, { recursive: true });
  for (const f of fs.readdirSync(prismaClientSrc)) {
    if (f.includes('linux-')) continue;
    copyRecursive(path.join(prismaClientSrc, f), path.join(prismaClientDst, f));
  }
  fs.copyFileSync(
    path.join(prismaClientSrc, 'libquery_engine-darwin-arm64.dylib.node'),
    path.join(RUNTIME, 'dist', 'libquery_engine-darwin-arm64.dylib.node'),
  );

  const count = copyRuntimeModules(
    [
      '@prisma/client',
      'sharp',
      '@node-rs/crc32',
      '@libsql/client',
      '@langchain/community',
      '@langchain/core',
      'langchain',
      'd3-dsv',
      'mammoth',
      'word-extractor',
      'pdf-parse',
      'iconv-lite',
      'ws',
      'zod',
      'esbuild',
      'cheerio',
      'sqlite3',
      'lightningcss',
      'fsevents',
    ],
    nmDst,
  );
  console.log(`Copied ${count} runtime packages cleanly.`);

  fs.writeFileSync(
    path.join(RUNTIME, 'package.json'),
    JSON.stringify({ name: 'blinko-workbench-runtime', private: true }, null, 2),
  );

  console.log('Runtime prepared successfully!');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
