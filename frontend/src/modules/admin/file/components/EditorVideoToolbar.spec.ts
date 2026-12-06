import { createRequire } from 'node:module';
import { flushPromises, mount } from '@vue/test-utils';
import { defineComponent, ref } from 'vue';
import { MdEditor, type ExposeParam } from 'md-editor-v3';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ElMessage } from 'element-plus';
import EditorVideoToolbar from './EditorVideoToolbar.vue';
import { VIDEO_EDITOR_TOOLBARS } from '../utils/editorVideo';

const dependencyRequire = createRequire(createRequire(import.meta.url).resolve('md-editor-v3'));
const { undo, redo } = dependencyRequire('@codemirror/commands');
const original = '前文https://youtu.be/dQw4w9WgXcQ后文';

const Editor = defineComponent({
	components: { MdEditor, EditorVideoToolbar },
	props: { disabled: Boolean, preview: Boolean },
	setup() {
		return {
			content: ref(original),
			editor: ref<ExposeParam>(),
			visible: ref(false),
			toolbars: VIDEO_EDITOR_TOOLBARS,
		};
	},
	template: `<MdEditor ref="editor" v-model="content" :toolbars="toolbars"
		:disabled="disabled" :preview="preview"
		no-katex no-mermaid no-highlight no-prettier no-upload-img>
		<template #defToolbars><span /><span /><EditorVideoToolbar v-model:visible="visible" :editor="editor" :disabled="disabled" /></template>
	</MdEditor>`,
});

let wrapper: ReturnType<typeof mount<typeof Editor>>;

beforeEach(() => {
	const createRange = document.createRange.bind(document);
	vi.spyOn(document, 'createRange').mockImplementation(() => {
		const range = createRange();
		range.getClientRects = () => [] as unknown as DOMRectList;
		range.getBoundingClientRect = () => new DOMRect();
		return range;
	});
});

afterEach(() => {
	wrapper?.unmount();
	ElMessage.closeAll();
	vi.restoreAllMocks();
});

async function open(preview = false) {
	wrapper = mount(Editor, { attachTo: document.body, props: { preview } });
	await flushPromises();
	const view = wrapper.vm.editor!.getEditorView()!;
	view.dispatch({ selection: { anchor: 2, head: original.length - 2 } });
	await wrapper.get('button[title="插入视频"]').trigger('click');
	await flushPromises();
	return view;
}

async function fill(url: string) {
	const input = document.querySelector<HTMLInputElement>('.editor-video-form input')!;
	input.value = url;
	input.dispatchEvent(new Event('input', { bubbles: true }));
	await flushPromises();
}

async function submit() {
	document
		.querySelector<HTMLFormElement>('.editor-video-form')!
		.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
	await flushPromises();
}

describe('EditorVideoToolbar', () => {
	it('prefills a selected link and inserts a YouTube player at its original range with undo/redo', async () => {
		const view = await open(true);
		expect(document.querySelector<HTMLInputElement>('.editor-video-form input')!.value).toBe(
			'https://youtu.be/dQw4w9WgXcQ',
		);
		expect(document.querySelector('.editor-video-platform')?.textContent).toContain('YouTube');
		expect(view.contentDOM.inert).toBe(true);
		view.dispatch({ selection: { anchor: 0 } });
		await submit();
		await vi.waitFor(() =>
			expect(view.state.doc.toString()).toContain('www.youtube.com/embed/dQw4w9WgXcQ'),
		);
		const result = view.state.doc.toString();
		expect(result).toMatch(/^前文\n\n<iframe /);
		expect(result).toMatch(/<\/iframe>\n\n后文$/);
		expect(view.contentDOM.inert).not.toBe(true);
		expect(wrapper.vm.visible).toBe(false);
		expect(undo(view)).toBe(true);
		expect(view.state.doc.toString()).toBe(original);
		expect(redo(view)).toBe(true);
		expect(view.state.doc.toString()).toBe(result);
		await vi.waitFor(() =>
			expect(wrapper.find('.md-editor-preview iframe').exists()).toBe(true),
		);
	});

	it('recognizes Bilibili and inserts its official player without autoplay or tracking parameters', async () => {
		const view = await open();
		await fill('https://www.bilibili.com/video/BV1B7411m7LV/?p=2&spm_id_from=tracking');
		expect(document.querySelector('.editor-video-platform')?.textContent).toContain('哔哩哔哩');
		await submit();
		await vi.waitFor(() =>
			expect(view.state.doc.toString()).toContain('bvid=BV1B7411m7LV&amp;p=2&amp;autoplay=0'),
		);
		expect(view.state.doc.toString()).not.toContain('tracking');
	});

	it('requires a supported link and cancels without changing the document', async () => {
		const view = await open();
		await fill('https://evil.example/video');
		await submit();
		expect(wrapper.vm.visible).toBe(true);
		expect(view.state.doc.toString()).toBe(original);
		await vi.waitFor(() =>
			expect(
				document.querySelector('.editor-video-form .el-form-item__error'),
			).not.toBeNull(),
		);
		const cancel = Array.from(
			document.querySelectorAll<HTMLButtonElement>('.editor-video-form button'),
		).find((button) => button.textContent?.trim() === '取消')!;
		cancel.click();
		await flushPromises();
		expect(wrapper.vm.visible).toBe(false);
		expect(view.contentDOM.inert).not.toBe(true);
		expect(view.state.doc.toString()).toBe(original);
	});

	it('disables insertion and closes the dialog during image uploads', async () => {
		const view = await open();
		await wrapper.setProps({ disabled: true });
		expect(wrapper.vm.visible).toBe(false);
		expect(wrapper.get('button[title="插入视频"]').attributes('disabled')).toBeDefined();
		expect(view.state.doc.toString()).toBe(original);
	});

	it('rejects a stale range after external document changes', async () => {
		const view = await open();
		view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: '新正文' } });
		await submit();
		expect(view.state.doc.toString()).toBe('新正文');
		expect(document.querySelector('.el-message')?.textContent).toContain('正文已变化');
	});
});
