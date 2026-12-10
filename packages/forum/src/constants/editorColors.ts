export const EDITOR_COLOR_PALETTE: string[] = [
    '#f5222d',
    '#fa8c16',
    '#fadb14',
    '#52c41a',
    '#13c2c2',
    '#1677ff',
    '#722ed1',
    '#8c8c8c',
];

export function createEditorQuillModules() {
    return {
        toolbar: [
            [{ header: [1, 2, 3, false] }],
            ['bold', 'italic', 'underline', 'strike'],
            [{ color: EDITOR_COLOR_PALETTE }],
            [{ list: 'ordered' }, { list: 'bullet' }],
            ['link', 'image'],
            ['clean'],
        ],
    };
}
