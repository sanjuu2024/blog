import { createRequire } from 'node:module';
import { flushPromises, mount } from '@vue/test-utils';
import { defineComponent, ref } from 'vue';
import { MdEditor, type ExposeParam } from 'md-editor-v3';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ElMessage } from 'element-plus';
import EditorNovelToolbar from './EditorNovelToolbar.vue';
import { ARTICLE_EDITOR_TOOLBARS } from '../utils/editorNovel';

const dependencyRequire = createRequire(createRequire(import.meta.url).resolve('md-editor-v3'));
const { undo, redo } = dependencyRequire('@codemirror/commands');

const Editor = defineComponent({
	components: { MdEditor, EditorNovelToolbar },
	props: { disabled: Boolean },
	setup() {
		return {
			content: ref('前文小说後文'),
			editor: ref<ExposeParam>(),
			visible: ref(false),
			toolbars: ARTICLE_EDITOR_TOOLBARS,
		};
	},
	template: `<MdEditor ref="editor" v-model="content" :toolbars="toolbars"
		:disabled="disabled" :preview="false"
		no-katex no-mermaid no-highlight no-prettier no-upload-img>
		<template #defToolbars><span /><EditorNovelToolbar v-model:visible="visible" :editor="editor" :disabled="disabled" /></template>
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

async function open() {
	wrapper = mount(Editor, { attachTo: document.body });
	await flushPromises();
	const view = wrapper.vm.editor!.getEditorView()!;
	view.dispatch({ selection: { anchor: 2, head: 4 } });
	await wrapper.get('button[title="小说正文"]').trigger('click');
	await flushPromises();
	return view;
}

async function fill(text: string) {
	const input = document.querySelector<HTMLTextAreaElement>('.editor-novel-form textarea')!;
	input.value = text;
	input.dispatchEvent(new Event('input', { bubbles: true }));
	await flushPromises();
}

async function submit() {
	document
		.querySelector<HTMLFormElement>('.editor-novel-form')!
		.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
	await flushPromises();
}

describe('EditorNovelToolbar', () => {
	it('prefills the selection, inserts a block at the original range and supports undo/redo', async () => {
		const view = await open();
		expect(
			document.querySelector<HTMLTextAreaElement>('.editor-novel-form textarea')!.value,
		).toBe('小说');
		expect(view.contentDOM.inert).toBe(true);
		view.dispatch({ selection: { anchor: 0 } });
		await fill('第一行\n\n第二行');
		await submit();
		await vi.waitFor(() =>
			expect(view.state.doc.toString()).toContain('第一行<br /><br />第二行'),
		);
		const result = view.state.doc.toString();
		expect(result).toMatch(/^前文\n\n<div style=/);
		expect(result).toMatch(/<\/div>\n\n後文$/);
		expect(wrapper.vm.visible).toBe(false);
		expect(view.contentDOM.inert).not.toBe(true);
		expect(undo(view)).toBe(true);
		expect(view.state.doc.toString()).toBe('前文小说後文');
		expect(redo(view)).toBe(true);
		expect(view.state.doc.toString()).toBe(result);
	});

	it('rejects blank content and cancels without changing the document', async () => {
		const view = await open();
		await fill(' \n ');
		await submit();
		expect(wrapper.vm.visible).toBe(true);
		expect(view.state.doc.toString()).toBe('前文小说後文');
		const cancel = Array.from(
			document.querySelectorAll<HTMLButtonElement>('.editor-novel-form button'),
		).find((button) => button.textContent?.trim() === '取消')!;
		cancel.click();
		await flushPromises();
		expect(wrapper.vm.visible).toBe(false);
		expect(view.contentDOM.inert).not.toBe(true);
		expect(view.state.doc.toString()).toBe('前文小说後文');
	});

	it('closes and disables the entry when uploads disable editing', async () => {
		const view = await open();
		await fill('待插入内容');
		await wrapper.setProps({ disabled: true });
		expect(wrapper.vm.visible).toBe(false);
		expect(wrapper.get('button[title="小说正文"]').attributes('disabled')).toBeDefined();
		expect(view.state.doc.toString()).toBe('前文小说後文');
	});

	it('does not overwrite an externally replaced document using a stale selection', async () => {
		const view = await open();
		await fill('待插入内容');
		view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: '外部更新' } });
		await submit();
		expect(view.state.doc.toString()).toBe('外部更新');
		expect(document.querySelector('.el-message')?.textContent).toContain('正文已变化');
	});
});
