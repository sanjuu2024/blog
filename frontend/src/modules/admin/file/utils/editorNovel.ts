import { escape } from 'lodash';
import { RUBY_EDITOR_TOOLBARS } from './editorRuby';

export const ARTICLE_EDITOR_TOOLBARS = RUBY_EDITOR_TOOLBARS.flatMap((toolbar) =>
	toolbar === 0 ? [toolbar, 1] : [toolbar],
);

export function createEditorNovelHtml(text: string) {
	// 每个换行显式生成 br，空行也不会提前结束 Markdown 中的原始 HTML 块。
	const content = escape(text.replace(/\r\n?/g, '\n').trim()).replace(/\n/g, '<br />');
	return `<div style="max-width: 500px; width: 90%; margin: 16px auto; background: #f5f5f5; padding: 20px; border-radius: 12px; font-size: 18px; line-height: 1.7; color: #333; box-sizing: border-box; overflow-wrap: anywhere;">${content}</div>`;
}
