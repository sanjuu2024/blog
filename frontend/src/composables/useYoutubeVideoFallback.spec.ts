import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { defineComponent, ref } from 'vue';
import { MdEditor } from 'md-editor-v3';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ArticleBody from '@/modules/article/components/ArticleBody.vue';
import { useYoutubeVideoFallback } from './useYoutubeVideoFallback';
import type { YoutubePlayerEvents } from './useYoutubeIframeApi';

const api = vi.hoisted(() => ({ load: vi.fn() }));
const visibility = vi.hoisted(() => ({
	observers: [] as Array<{
		frame: HTMLIFrameElement;
		callback: (entries: Array<{ isIntersecting: boolean }>) => void;
		stop: ReturnType<typeof vi.fn>;
	}>,
}));
vi.mock('./useYoutubeIframeApi', () => ({ useYoutubeIframeApi: () => api }));
vi.mock('@/utils/shiki', () => ({ highlightCodeUnder: vi.fn() }));
vi.mock('@vueuse/core', async (importOriginal) => ({
	...(await importOriginal<typeof import('@vueuse/core')>()),
	useIntersectionObserver: (
		frame: HTMLIFrameElement,
		callback: (entries: Array<{ isIntersecting: boolean }>) => void,
	) => {
		const observer = { frame, callback, stop: vi.fn() };
		visibility.observers.push(observer);
		return { stop: observer.stop, isSupported: { value: true } };
	},
}));

const youtube =
	'<iframe src="https://www.youtube.com/embed/dQw4w9WgXcQ?autoplay=0&amp;start=90" title="YouTube 视频播放器" loading="lazy"></iframe>';
let wrapper: VueWrapper;
let players: Array<{
	frame: HTMLIFrameElement;
	events: YoutubePlayerEvents;
	destroy: ReturnType<typeof vi.fn>;
}>;
let Player: ReturnType<typeof vi.fn>;

async function showVideo(index = 0) {
	visibility.observers[index]!.callback([{ isIntersecting: true }]);
	await flushPromises();
}

beforeEach(() => {
	vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
	visibility.observers.length = 0;
	players = [];
	Player = vi.fn(function (frame: HTMLIFrameElement, options: { events: YoutubePlayerEvents }) {
		const instance = { frame, events: options.events, destroy: vi.fn() };
		players.push(instance);
		return instance;
	});
	api.load.mockReset().mockResolvedValue({ Player });
});

afterEach(() => {
	wrapper?.unmount();
	vi.useRealTimers();
	vi.restoreAllMocks();
});

describe('YouTube video fallback', () => {
	it('starts near the viewport, preserves start time and does not fail a ready but unplayed video', async () => {
		wrapper = mount(ArticleBody, { props: { html: `<p>前文</p>${youtube}<p>后文</p>` } });
		await flushPromises();
		await vi.advanceTimersByTimeAsync(60000);
		expect(api.load).not.toHaveBeenCalled();
		await showVideo();
		const source = new URL(wrapper.get('iframe').attributes('src')!);
		expect(source.searchParams.get('enablejsapi')).toBe('1');
		expect(source.searchParams.get('origin')).toBe(window.location.origin);
		expect(source.searchParams.get('start')).toBe('90');
		players[0]!.events.onReady();
		await vi.advanceTimersByTimeAsync(60000);
		expect(wrapper.find('.youtube-video-fallback').exists()).toBe(false);
		expect(wrapper.text()).toBe('前文后文');
		// API 对 DOM 的修改触发观察器后也不能重复创建播放器。
		wrapper.element.append(document.createElement('span'));
		await flushPromises();
		expect(Player).toHaveBeenCalledOnce();
	});

	it('shows only a failure message and original video link when the API script fails', async () => {
		api.load.mockRejectedValueOnce(new Error('network blocked'));
		wrapper = mount(ArticleBody, { props: { html: youtube } });
		await flushPromises();
		await showVideo();
		expect(wrapper.get('[role="status"]').text()).toContain('视频加载失败');
		const link = wrapper.get('.youtube-video-fallback a');
		expect(link.attributes('href')).toBe('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=90');
		expect(link.attributes('target')).toBe('_blank');
		expect(link.attributes('rel')).toBe('noopener noreferrer');
		expect(wrapper.find('iframe, button').exists()).toBe(false);
		expect(wrapper.text()).not.toContain('network blocked');
	});

	it('replaces the player after an official playback error and ignores later callbacks', async () => {
		wrapper = mount(ArticleBody, { props: { html: youtube } });
		await flushPromises();
		await showVideo();
		players[0]!.events.onReady();
		players[0]!.events.onError({ data: 150 });
		players[0]!.events.onError({ data: 153 });
		players[0]!.events.onStateChange({ data: 3 });
		await flushPromises();
		expect(wrapper.findAll('.youtube-video-fallback')).toHaveLength(1);
		expect(players[0]!.destroy).toHaveBeenCalledOnce();
		expect(vi.getTimerCount()).toBe(0);
	});

	it('falls back if the API loads but the player does not become ready in fifteen seconds', async () => {
		wrapper = mount(ArticleBody, { props: { html: youtube } });
		await flushPromises();
		await showVideo();
		await vi.advanceTimersByTimeAsync(15000);
		expect(wrapper.get('.youtube-video-fallback').text()).toContain('视频加载失败');
		expect(players[0]!.destroy).toHaveBeenCalledOnce();
	});

	it('times out continuous buffering without resetting its timer on repeated events', async () => {
		wrapper = mount(ArticleBody, { props: { html: youtube } });
		await flushPromises();
		await showVideo();
		players[0]!.events.onReady();
		players[0]!.events.onStateChange({ data: 3 });
		await vi.advanceTimersByTimeAsync(19000);
		players[0]!.events.onStateChange({ data: 3 });
		expect(wrapper.find('iframe').exists()).toBe(true);
		await vi.advanceTimersByTimeAsync(1000);
		expect(wrapper.find('.youtube-video-fallback').exists()).toBe(true);
	});

	it.each([1, 2, 0, 5, -1])('cancels buffering timeout on playback state %s', async (data) => {
		wrapper = mount(ArticleBody, { props: { html: youtube } });
		await flushPromises();
		await showVideo();
		players[0]!.events.onReady();
		players[0]!.events.onStateChange({ data: 3 });
		await vi.advanceTimersByTimeAsync(19000);
		players[0]!.events.onStateChange({ data });
		await vi.advanceTimersByTimeAsync(60000);
		expect(wrapper.find('iframe').exists()).toBe(true);
	});

	it('destroys old players on content replacement and cancels timers on unmount', async () => {
		wrapper = mount(ArticleBody, { props: { html: youtube } });
		await flushPromises();
		await showVideo();
		await wrapper.setProps({ html: '<p>新正文</p>' });
		await flushPromises();
		expect(players[0]!.destroy).toHaveBeenCalledOnce();
		players[0]!.events.onError({ data: 100 });
		await vi.advanceTimersByTimeAsync(60000);
		expect(wrapper.text()).toBe('新正文');
		await wrapper.setProps({ html: youtube });
		await flushPromises();
		await showVideo(1);
		wrapper.unmount();
		expect(players[1]!.destroy).toHaveBeenCalledOnce();
		expect(vi.getTimerCount()).toBe(0);
	});

	it('does not attach late API results to replaced content', async () => {
		let resolveApi!: (value: { Player: typeof Player }) => void;
		api.load.mockReturnValueOnce(
			new Promise((resolve) => {
				resolveApi = resolve;
			}),
		);
		wrapper = mount(ArticleBody, { props: { html: youtube } });
		await flushPromises();
		visibility.observers[0]!.callback([{ isIntersecting: true }]);
		await wrapper.setProps({ html: '<p>新正文</p>' });
		await flushPromises();
		resolveApi({ Player });
		await flushPromises();
		expect(Player).not.toHaveBeenCalled();
		expect(wrapper.text()).toBe('新正文');
	});

	it('handles legacy privacy-enhanced links and leaves Bilibili and other iframe sources alone', async () => {
		wrapper = mount(ArticleBody, {
			props: {
				html:
					youtube.replace('www.youtube.com', 'www.youtube-nocookie.com') +
					'<iframe src="https://player.bilibili.com/player.html?bvid=BV1B7411m7LV"></iframe>' +
					'<iframe src="https://evil.example/embed/dQw4w9WgXcQ"></iframe>',
			},
		});
		await flushPromises();
		expect(visibility.observers).toHaveLength(1);
		await showVideo();
		players[0]!.events.onError({ data: 100 });
		await flushPromises();
		expect(wrapper.get('.youtube-video-fallback a').attributes('href')).toContain(
			'www.youtube.com/watch?',
		);
		expect(wrapper.findAll('iframe')).toHaveLength(2);
	});

	it('observes the editor immediate preview without changing its Markdown source', async () => {
		const Editor = defineComponent({
			components: { MdEditor },
			setup() {
				const content = ref(youtube);
				const container = ref<HTMLElement | null>(null);
				useYoutubeVideoFallback(container);
				return { content, container };
			},
			template:
				'<div ref="container"><MdEditor v-model="content" no-katex no-mermaid no-highlight no-prettier no-upload-img /></div>',
		});
		api.load.mockRejectedValueOnce(new Error('blocked'));
		wrapper = mount(Editor);
		await vi.dynamicImportSettled();
		await flushPromises();
		await vi.waitFor(() => expect(visibility.observers).toHaveLength(1));
		await showVideo();
		expect(wrapper.get('.md-editor-preview .youtube-video-fallback').text()).toContain(
			'视频加载失败',
		);
		expect((wrapper.vm as unknown as { content: string }).content).toBe(youtube);
	});
});
