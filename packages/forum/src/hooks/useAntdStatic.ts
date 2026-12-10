/**
 * antd v5 静态方法 hook
 *
 * react 18 + antd 5 中，message/notification/Modal 等静态函数调用
 * （如 message.success('xxx')）会触发 deprecated 警告。
 * 应使用 App.useApp() 返回的方法实例。
 *
 * 用法：
 *   import { useMessage } from '../../hooks/useAntdStatic';
 *   const message = useMessage();
 *   message.success('成功');
 */
import { App } from 'antd';
import type { MessageInstance } from 'antd/es/message/interface';
import type { NotificationInstance } from 'antd/es/notification/interface';
import type { ModalStaticFunctions } from 'antd/es/modal/confirm';

type ModalInstance = Omit<ModalStaticFunctions, 'warn'>;

export function useMessage(): MessageInstance {
    return App.useApp().message;
}

export function useNotification(): NotificationInstance {
    return App.useApp().notification;
}

export function useModal(): ModalInstance {
    return App.useApp().modal;
}

export function useAppStatic() {
    const { message, notification, modal } = App.useApp();
    return { message, notification, modal };
}
