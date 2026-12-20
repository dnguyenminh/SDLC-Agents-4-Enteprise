/**
 * SA4E-335/SEC-06 — shared bash command samples for the destructive-guard
 * tests (bash-approval-branch.test.ts + bash-command-patterns.test.ts).
 */

export const DESTRUCTIVE_SAMPLES = [
  'docker volume rm backend_postgres_data',
  'docker volume prune -f',
  'docker compose -f docker-compose.yml down -v',
  'docker compose down --volumes',
  'docker system prune -af',
  'docker rm -f sa4e-postgres',
  'rm -rf backend/backups',
  'rm -fr ./build',
  'rm ./documents',
  'unlink /etc/hosts',
  'mkfs.ext4 /dev/sdb1',
  'dd if=/dev/zero of=/dev/sda',
  'shred -u secrets.txt',
  ':(){ :|:& };:',
  'git push --force origin main',
  'git reset --hard HEAD~1',
  'git clean -fd',
  'git checkout -f .',
  'git checkout .',
  'DROP TABLE users;',
  'TRUNCATE TABLE sessions',
  'DELETE FROM knowledge_entries',
  'diskpart',
];

export const SAFE_SAMPLES = [
  'ls -la',
  'docker ps',
  'docker compose up -d',
  'docker compose config --format json',
  'docker run --rm nginx',
  'git status',
  'git diff --stat',
  'git log --oneline -5',
  'npm run build',
  'cat README.md',
  'grep -r "TODO" src/',
  'npx vitest run',
];
