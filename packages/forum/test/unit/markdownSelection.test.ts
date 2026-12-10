import { wrapSelection } from '../../src/utils/markdownSelection';

describe('wrapSelection 边界分支', () => {
    it('负数起点被夹取到 0', () => {
        expect(wrapSelection('abc', -5, 2, '**', '**')).toEqual({
            content: '**ab**c',
            selectionStart: 2,
            selectionEnd: 4,
        });
    });

    it('越界终点被夹取到内容长度', () => {
        expect(wrapSelection('abc', 1, 99, '**', '**')).toEqual({
            content: 'a**bc**',
            selectionStart: 3,
            selectionEnd: 5,
        });
    });

    it('负数终点与起点交换后包裹', () => {
        expect(wrapSelection('abc', 1, -3, '**', '**')).toEqual({
            content: '**a**bc',
            selectionStart: 2,
            selectionEnd: 3,
        });
    });

    it('start > end 时交换后包裹', () => {
        expect(wrapSelection('abc', 3, 1, '**', '**')).toEqual({
            content: 'a**bc**',
            selectionStart: 3,
            selectionEnd: 5,
        });
    });

    it('空内容在 0 处插入成对标记', () => {
        expect(wrapSelection('', 0, 0, '**', '**')).toEqual({
            content: '****',
            selectionStart: 2,
            selectionEnd: 2,
        });
    });
});
