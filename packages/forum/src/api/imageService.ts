/**
 * 论坛图片服务层 — CloudBase 文件上传 + 图片元数据 CRUD
 */
import { ensureDB, getCurrentUID, getApp } from './cloudbase';
import type { ForumImage } from '../types';
import { COLLECTION_NAMES } from '../types';
import { withTimeout } from './forumService';

/* ==================== 图片 ==================== */

export async function createImageMeta(fileID: string, width: number, height: number, size: number, postId?: string): Promise<ForumImage> {
    const db = await ensureDB();
    const uid = await getCurrentUID();
    const now = Date.now();
    const image: ForumImage = {
        uploaderId: uid,
        postId: postId || '',
        fileID,
        width,
        height,
        size,
        createdAt: now,
    };
    const res = await withTimeout(db.collection(COLLECTION_NAMES.forum_images).add(image));
    return { ...image, _id: res.id };
}

export async function getImagesByPost(postId: string): Promise<ForumImage[]> {
    const db = await ensureDB();
    const res = await withTimeout(db.collection(COLLECTION_NAMES.forum_images)
        .where({ postId })
        .get());
    return res.data as ForumImage[];
}

/* ==================== 图片上传 ==================== */

/**
 * 上传图片到 CloudBase 文件存储，返回 fileID。
 * 同时写入 forum_images 集合记录元数据。
 */
export async function uploadImage(
    file: File,
    username: string,
    postId?: string,
): Promise<{ fileID: string; tempURL: string }> {
    const app = getApp();

    // 确保匿名认证已登录
    try {
        const loginState = await app.auth({ persistence: 'local' }).getLoginState();
        if (!loginState?.user?.uid) {
            throw new Error('CloudBase 匿名登录未完成');
        }
    } catch (e: any) {
        throw new Error('上传前认证检查失败：' + (e?.message || '未知错误'));
    }

    const timestamp = Date.now();
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const cloudPath = `gm-forum-images/${username}/${timestamp}_${safeName}`;

    let uploadRes: any;
    try {
        uploadRes = await app.uploadFile({
            cloudPath,
            filePath: file,
        });
    } catch (err: any) {
        // COS CORS 配置缺失时提供明确提示（前段无法绕过浏览器 CORS 限制）
        if (err?.message?.includes('CORS') || err?.code === 'NetworkError' || err?.name === 'NetworkError') {
            throw new Error(
                '图片上传失败：COS 存储桶未配置 CORS 跨域访问。\n' +
                '请登录 CloudBase 控制台 → 文件存储 → 存储桶配置 → CORS 规则，\n' +
                '添加允许的来源（Origin）：* 或您的域名，允许的方法：GET, PUT, POST。',
            );
        }
        throw new Error('图片上传失败：' + (err?.message || '未知网络错误'));
    }
    const fileID: string = uploadRes.fileID;

    // 获取图片实际宽高
    let width = 0;
    let height = 0;
    try {
        const bmp = await createImageBitmap(file);
        width = bmp.width;
        height = bmp.height;
        bmp.close();
    } catch (_e) {
        // 不支持 createImageBitmap 时忽略宽高
    }

    // 写入元数据
    await createImageMeta(fileID, width, height, file.size, postId);

    // 获取临时 URL 用于即时显示
    const urlRes: any = await app.getTempFileURL({ fileList: [fileID] });
    const tempURL: string = urlRes.fileList?.[0]?.tempFileURL || fileID;

    return { fileID, tempURL };
}

/**
 * 获取 CloudBase fileID 对应的临时访问 URL。
 */
export async function getTempImageURL(fileID: string): Promise<string> {
    const app = getApp();
    const urlRes: any = await app.getTempFileURL({ fileList: [fileID] });
    return urlRes.fileList?.[0]?.tempFileURL || fileID;
}
