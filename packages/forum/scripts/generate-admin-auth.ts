/**
 * 生成 admin 口令的 PBKDF2 盐+哈希到 config/admin-auth.local.json（gitignored）。
 *
 * 用法：
 *   GM_ADMIN_PASSWORD='<你的口令>' yarn generate:admin-auth
 *
 * 明文口令只从环境变量读取，绝不写入仓库或构建产物。
 */
import { randomBytes, pbkdf2Sync } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { ADMIN_USERNAME } from '../src/constants';

const ITERATIONS = 210000;
const SALT_BYTES = 16;
const DERIVE_BYTES = 32;

const password = process.env.GM_ADMIN_PASSWORD;
if (!password) {
    console.error('[generate-admin-auth] 缺少环境变量 GM_ADMIN_PASSWORD');
    process.exit(1);
}

const salt = randomBytes(SALT_BYTES);
const hash = pbkdf2Sync(password, salt, ITERATIONS, DERIVE_BYTES, 'sha256');

const payload = {
    username: ADMIN_USERNAME,
    saltHex: salt.toString('hex'),
    hashHex: hash.toString('hex'),
    iterations: ITERATIONS,
};

const outPath = resolve(__dirname, '../config/admin-auth.local.json');
mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, JSON.stringify(payload, null, 2) + '\n', 'utf8');

console.log('[generate-admin-auth] wrote ' + outPath);
console.log('[generate-admin-auth] username=' + payload.username + ' iterations=' + payload.iterations);
