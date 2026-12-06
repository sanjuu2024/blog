<template>
	<ModalToolbar
		title="插入视频"
		modal-title="插入视频"
		:visible="visible"
		:disabled="disabled"
		width="min(36rem, calc(100vw - 2rem))"
		@onClick="open"
		@onClose="visible = false"
	>
		<template #trigger>
			<i-ant-design-youtube-outlined class="m-1" />
		</template>
		<el-form
			ref="formRef"
			:model="form"
			:rules="rules"
			label-position="top"
			class="editor-video-form"
			@submit.prevent="submit"
		>
			<el-form-item
				label="视频链接"
				prop="url"
			>
				<el-input
					ref="urlInput"
					v-model="form.url"
					placeholder="粘贴 YouTube 或哔哩哔哩完整视频链接"
					:disabled="disabled"
				/>
			</el-form-item>
			<p
				v-if="video"
				class="editor-video-platform"
			>
				已识别：{{ video.platform }}
			</p>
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
import { computed, nextTick, reactive, ref, watch } from 'vue';
import { ModalToolbar, type ExposeParam } from 'md-editor-v3';
import { ElMessage, type FormInstance, type FormRules, type InputInstance } from 'element-plus';
import { createEditorVideoHtml, parseEditorVideoUrl } from '../utils/editorVideo';

const props = defineProps<{ editor?: ExposeParam; disabled?: boolean }>();
const visible = defineModel<boolean>('visible', { default: false });
const form = reactive({ url: '' });
const formRef = ref<FormInstance>();
const urlInput = ref<InputInstance>();
const video = computed(() => parseEditorVideoUrl(form.url));
let insertVideo: (() => void) | undefined;
const rules: FormRules<typeof form> = {
	url: [
		{
			validator: (_rule, value: string, callback) => {
				if (parseEditorVideoUrl(value)) callback();
				else
					callback(
						new Error('请输入完整的 HTTPS YouTube 视频链接或哔哩哔哩 BV 视频链接'),
					);
			},
			trigger: 'blur',
		},
	],
};

async function open() {
	if (props.disabled || visible.value) return;
	const editor = props.editor;
	const view = editor?.getEditorView();
	if (!editor || !view) return;
	const selection = view.state.selection;
	const document = view.state.doc;
	form.url = view.state.sliceDoc(selection.main.from, selection.main.to);
	// 弹窗改变焦点后仍使用打开时的选区，外部正文变化时不覆盖新内容。
	insertVideo = () => {
		if (editor.getEditorView() !== view || view.state.doc !== document) {
			ElMessage.warning('正文已变化，请重新插入视频');
			return;
		}
		if (!video.value) return;
		view.dispatch({ selection });
		editor.insert(() => ({
			targetValue: `\n\n${createEditorVideoHtml(video.value!)}\n\n`,
			select: false,
		}));
	};
	visible.value = true;
	await nextTick();
	formRef.value?.clearValidate();
	urlInput.value?.focus();
}

async function submit() {
	if (!visible.value || props.disabled || !formRef.value || !insertVideo) return;
	const valid = await formRef.value.validate().catch(() => false);
	if (!valid || props.disabled || !visible.value) return;
	insertVideo();
	visible.value = false;
	await nextTick();
	props.editor?.focus();
}

watch(
	visible,
	(isVisible, _, onCleanup) => {
		const content = props.editor?.getEditorView()?.contentDOM;
		if (!isVisible || !content) return;
		// 只锁定编辑内容，关闭或卸载时恢复原值，保留弹窗取消操作。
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
.editor-video-form {
	padding: 1rem;
}

.editor-video-platform {
	margin-bottom: 1rem;
	color: var(--el-text-color-secondary);
}
</style>
