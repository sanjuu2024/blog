<template>
	<ModalToolbar
		title="小说正文"
		modal-title="添加小说正文"
		:visible="visible"
		:disabled="disabled"
		width="min(36rem, calc(100vw - 2rem))"
		@onClick="open"
		@onClose="visible = false"
	>
		<template #trigger>
			<i-lucide-book-open class="m-1" />
		</template>
		<el-form
			ref="formRef"
			:model="form"
			:rules="rules"
			label-position="top"
			class="editor-novel-form"
			@submit.prevent="submit"
		>
			<el-form-item
				label="小说正文"
				prop="text"
			>
				<el-input
					ref="textInput"
					v-model="form.text"
					type="textarea"
					:rows="10"
					placeholder="请输入要展示的小说正文，保留换行和空行"
					:disabled="disabled"
				/>
			</el-form-item>
			<div class="flex justify-end gap-2">
				<el-button @click="visible = false">取消</el-button>
				<el-button
					type="primary"
					native-type="submit"
					:disabled="disabled"
					>插入</el-button
				>
			</div>
		</el-form>
	</ModalToolbar>
</template>

<script setup lang="ts">
import { nextTick, reactive, ref, watch } from 'vue';
import { ModalToolbar, type ExposeParam } from 'md-editor-v3';
import { ElMessage, type FormInstance, type FormRules, type InputInstance } from 'element-plus';
import { createEditorNovelHtml } from '../utils/editorNovel';

const props = defineProps<{ editor?: ExposeParam; disabled?: boolean }>();
const visible = defineModel<boolean>('visible', { default: false });
const form = reactive({ text: '' });
const formRef = ref<FormInstance>();
const textInput = ref<InputInstance>();
let insertNovel: (() => void) | undefined;
const rules: FormRules<typeof form> = {
	text: [{ required: true, whitespace: true, message: '请输入小说正文', trigger: 'blur' }],
};

async function open() {
	if (props.disabled || visible.value) return;
	const editor = props.editor;
	const view = editor?.getEditorView();
	if (!editor || !view) return;
	const selection = view.state.selection;
	const document = view.state.doc;
	form.text = view.state.sliceDoc(selection.main.from, selection.main.to);
	// 弹窗改变焦点后仍插入原选区，正文被外部替换时不再使用旧位置。
	insertNovel = () => {
		if (editor.getEditorView() !== view || view.state.doc !== document) {
			ElMessage.warning('正文已变化，请重新添加小说正文');
			return;
		}
		view.dispatch({ selection });
		editor.insert(() => ({
			targetValue: `\n\n${createEditorNovelHtml(form.text)}\n\n`,
			select: false,
		}));
	};
	visible.value = true;
	await nextTick();
	formRef.value?.clearValidate();
	textInput.value?.focus();
}

async function submit() {
	if (!visible.value || props.disabled || !formRef.value || !insertNovel) return;
	const valid = await formRef.value.validate().catch(() => false);
	if (!valid || props.disabled || !visible.value) return;
	insertNovel();
	visible.value = false;
	await nextTick();
	props.editor?.focus();
}

watch(
	visible,
	(isVisible, _, onCleanup) => {
		const content = props.editor?.getEditorView()?.contentDOM;
		if (!isVisible || !content) return;
		// 锁定编辑内容，保留弹窗操作；关闭或卸载时恢复原值。
		const originalInert = content.inert;
		content.inert = true;
		onCleanup(() => {
			content.inert = originalInert;
		});
	},
	{ flush: 'sync' },
);

watch(
	() => props.disabled,
	(disabled) => {
		if (disabled) visible.value = false;
	},
);
</script>

<style scoped lang="scss">
.editor-novel-form {
	padding: 1rem;
}
</style>
