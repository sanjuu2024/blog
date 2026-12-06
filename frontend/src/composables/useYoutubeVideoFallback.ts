import { onScopeDispose, watch, type Ref } from 'vue';
import { useIntersectionObserver, useMutationObserver } from '@vueuse/core';
import { useYoutubeIframeApi, type YoutubePlayer } from './useYoutubeIframeApi';

function readYoutubeEmbed(frame: HTMLIFrameElement) {
	try {
		const url = new URL(frame.src);
		if (
			url.protocol !== 'https:' ||
			url.username ||
			url.password ||
			url.port ||
			!['www.youtube.com', 'www.youtube-nocookie.com'].includes(url.hostname)
		)
			return;
		const videoId = url.pathname.match(/^\/embed\/([A-Za-z0-9_-]{11})$/)?.[1];
		if (!videoId) return;
		const original = new URL('https://www.youtube.com/watch');
		original.searchParams.set('v', videoId);
		const starts = url.searchParams.getAll('start');
		if (
			starts.length === 1 &&
			/^\d{1,10}$/.test(starts[0]!) &&
			Number(starts[0]) <= 2147483647
		) {
			original.searchParams.set('t', String(Number(starts[0])));
		}
		return { url, original };
	} catch {
		return;
	}
}

// 在浏览器中增强安全正文，不向编辑源或后端存储写入 API 参数和失败提示。
export function useYoutubeVideoFallback(container: Ref<HTMLElement | null>) {
	const api = useYoutubeIframeApi();
	const instances = new Map<HTMLIFrameElement, () => void>();
	let disposed = false;

	function observe(frame: HTMLIFrameElement) {
		const embed = readYoutubeEmbed(frame);
		if (!embed || instances.has(frame)) return;
		let cancelled = false;
		let started = false;
		let player: YoutubePlayer | undefined;
		let readyTimer: ReturnType<typeof setTimeout> | undefined;
		let bufferingTimer: ReturnType<typeof setTimeout> | undefined;
		let stopObserving = () => {};
		const active = () => !cancelled && !disposed && !!container.value?.contains(frame);
		const cleanup = () => {
			cancelled = true;
			stopObserving();
			clearTimeout(readyTimer);
			clearTimeout(bufferingTimer);
			player?.destroy();
		};
		const fail = () => {
			if (!active()) return;
			const fallback = document.createElement('div');
			fallback.className = 'youtube-video-fallback';
			fallback.setAttribute('role', 'status');
			const message = document.createElement('span');
			message.textContent = '视频加载失败';
			const link = document.createElement('a');
			link.href = embed.original.href;
			link.textContent = '在 YouTube 中观看';
			link.target = '_blank';
			link.rel = 'noopener noreferrer';
			fallback.append(message, link);
			frame.replaceWith(fallback);
			cleanup();
			instances.delete(frame);
		};
		const start = async () => {
			if (started || !active()) return;
			started = true;
			stopObserving();
			try {
				const youtube = await api.load();
				if (!active()) return;
				// iframe 的 load 不代表播放器可用，使用官方 ready/error/state 事件。
				embed.url.searchParams.set('enablejsapi', '1');
				embed.url.searchParams.set('origin', window.location.origin);
				frame.loading = 'eager';
				frame.src = embed.url.href;
				readyTimer = setTimeout(fail, 15000);
				player = new youtube.Player(frame, {
					events: {
						onReady: () => {
							if (active()) clearTimeout(readyTimer);
						},
						onError: fail,
						onStateChange: ({ data }) => {
							if (!active()) return;
							// 只有连续缓冲才计时；待播、播放、暂停和结束都取消该计时。
							if (data === 3) bufferingTimer ??= setTimeout(fail, 20000);
							else {
								clearTimeout(bufferingTimer);
								bufferingTimer = undefined;
							}
						},
					},
				});
			} catch {
				fail();
			}
		};
		instances.set(frame, cleanup);
		const visibility = useIntersectionObserver(
			frame,
			([entry]) => {
				if (entry?.isIntersecting) void start();
			},
			{ rootMargin: '200px' },
		);
		stopObserving = visibility.stop;
		if (!visibility.isSupported.value) void start();
	}

	function scan() {
		if (disposed) return;
		for (const [frame, cleanup] of instances) {
			if (!container.value?.contains(frame)) {
				cleanup();
				instances.delete(frame);
			}
		}
		container.value?.querySelectorAll<HTMLIFrameElement>('iframe[src]').forEach(observe);
	}

	useMutationObserver(container, scan, { childList: true, subtree: true });
	watch(container, scan, { immediate: true, flush: 'post' });
	onScopeDispose(() => {
		disposed = true;
		instances.forEach((cleanup) => cleanup());
		instances.clear();
	});
}
