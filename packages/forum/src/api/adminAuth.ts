/**
 * Admin 口令校验（D2=B / D7）。
 *
 * 口令不明文入库/入仓/入产物：构建期由 webpack DefinePlugin 注入 PBKDF2 的
 * 盐 + 哈希 + 迭代数（来自 gitignored 的 config/admin-auth.local.json）。
 * 登录时用 Web Crypto 重新派生并与注入哈希做常数时间比较。
 *
 * 🔴 残留风险：盐 + 哈希随 bundle 分发，可离线暴力破解；这是「UI 门禁」而非服务端鉴权，
 * 真正写权限边界仍是 CloudBase 集合安全规则。
 */
import { ADMIN_USERNAME } from '../constants';

declare const __GM_ADMIN_SALT__: string | undefined;
declare const __GM_ADMIN_HASH__: string | undefined;
declare const __GM_ADMIN_ITER__: string | undefined;

export const DEFAULT_ADMIN_ITERATIONS = 210000;

export interface InjectedAdminAuth {
    saltHex: string;
    hashHex: string;
    iterations: number;
}

/**
 * 读取构建期注入值。webpack DefinePlugin 会把标识符替换成字面量；
 * jest/ts-node 下标识符未定义，回退到 globalThis（测试可注入固定值）。
 */
export function getInjectedAdminAuth(): InjectedAdminAuth {
    const g = globalThis as typeof globalThis & {
        __GM_ADMIN_SALT__?: string;
        __GM_ADMIN_HASH__?: string;
        __GM_ADMIN_ITER__?: string | number;
    };
    const saltHex = (typeof __GM_ADMIN_SALT__ !== 'undefined' ? __GM_ADMIN_SALT__ : g.__GM_ADMIN_SALT__) || '';
    const hashHex = (typeof __GM_ADMIN_HASH__ !== 'undefined' ? __GM_ADMIN_HASH__ : g.__GM_ADMIN_HASH__) || '';
    const iterRaw = typeof __GM_ADMIN_ITER__ !== 'undefined' ? __GM_ADMIN_ITER__ : g.__GM_ADMIN_ITER__;
    const iterations = Number(iterRaw) || DEFAULT_ADMIN_ITERATIONS;
    return { saltHex, hashHex, iterations };
}

function hexToBytes(hex: string): Uint8Array<ArrayBuffer> {
    const clean = hex.length % 2 === 0 ? hex : '0' + hex;
    const buffer = new ArrayBuffer(clean.length / 2);
    const out = new Uint8Array(buffer);
    for (let i = 0; i < out.length; i += 1) {
        out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
    }
    return out;
}

function bytesToHex(bytes: Uint8Array): string {
    let out = '';
    for (let i = 0; i < bytes.length; i += 1) {
        out += bytes[i].toString(16).padStart(2, '0');
    }
    return out;
}

/** 定长常数时间比较（逐字节 XOR 累加），防时序侧信道。 */
export function constantTimeEqualHex(a: string, b: string): boolean {
    const left = a.toLowerCase();
    const right = b.toLowerCase();
    const len = Math.max(left.length, right.length);
    let diff = left.length ^ right.length;
    for (let i = 0; i < len; i += 1) {
        diff |= (left.charCodeAt(i) || 0) ^ (right.charCodeAt(i) || 0);
    }
    return diff === 0;
}

async function deriveHashHex(password: string, saltHex: string, iterations: number): Promise<string> {
    const cryptoObj: Crypto | undefined = (globalThis as { crypto?: Crypto }).crypto;
    const subtle = cryptoObj && cryptoObj.subtle;
    if (!subtle) {
        throw new Error('Web Crypto API 不可用，无法校验管理员口令');
    }
    const key = await subtle.importKey(
        'raw',
        new TextEncoder().encode(password),
        { name: 'PBKDF2' },
        false,
        ['deriveBits'],
    );
    const bits = await subtle.deriveBits(
        { name: 'PBKDF2', salt: hexToBytes(saltHex), iterations, hash: 'SHA-256' },
        key,
        256,
    );
    return bytesToHex(new Uint8Array(bits));
}

/**
 * 校验 admin 口令。非 admin 用户名一律拒绝；注入缺失一律拒绝（fail-closed）。
 */
export async function verifyAdminPassword(username: string, password: string): Promise<boolean> {
    if (username !== ADMIN_USERNAME) return false;
    const { saltHex, hashHex, iterations } = getInjectedAdminAuth();
    if (!saltHex || !hashHex) return false;
    const derived = await deriveHashHex(password, saltHex, iterations);
    return constantTimeEqualHex(derived, hashHex);
}
