// 점검 버전을 Cloudflare Pages(testlancegame.pages.dev)에 올린다.
// 사용: npm run deploy  (빌드 후 이 스크립트가 실행된다)
import { spawnSync } from 'node:child_process';

// Cloudflare 계정 ID와 인증은 환경변수로 준다(CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN 또는 wrangler 로그인).
const ACCOUNT_ID = process.env.CLOUDFLARE_ACCOUNT_ID;
if (!ACCOUNT_ID) { console.error('CLOUDFLARE_ACCOUNT_ID가 필요합니다.'); process.exit(1); }
const PROJECT = process.env.CF_PAGES_PROJECT ?? 'testlancegame';

const result = spawnSync(
  'npx',
  ['wrangler', 'pages', 'deploy', 'dist', '--project-name', PROJECT, '--branch', 'main', '--commit-dirty=true'],
  { stdio: 'inherit', shell: true, env: { ...process.env, CLOUDFLARE_ACCOUNT_ID: ACCOUNT_ID } },
);
process.exit(result.status ?? 1);
