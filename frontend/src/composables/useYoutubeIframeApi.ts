import { onScopeDispose } from 'vue';
import { createSharedComposable, useScriptTag } from '@vueuse/core';

export type YoutubePlayer = { destroy: () => void };
export type YoutubePlayerEvents = {
	onReady: () => void;
	onError: (event: { data: number }) => void;
	onStateChange: (event: { data: number }) => void;
};
type YoutubeIframeApi = {
	Player: new (
		frame: HTMLIFrameElement,
		options: { events: YoutubePlayerEvents },
	) => YoutubePlayer;
};

declare global {
	interface Window {
		YT?: YoutubeIframeApi;
		onYouTubeIframeAPIReady?: () => void;
	}
}

// 同一页面的正文和预览共享官方脚本，最后一个使用者卸载时清理加载任务。
export const useYoutubeIframeApi = createSharedComposable(() => {
	const { load: loadScript } = useScriptTag('https://www.youtube.com/iframe_api', undefined, {
		manual: true,
	});
	let loading: Promise<YoutubeIframeApi> | undefined;
	let cancelPending: (() => void) | undefined;

	function load() {
		if (window.YT?.Player) return Promise.resolve(window.YT);
		loading ??= new Promise<YoutubeIframeApi>((resolve, reject) => {
			const previousReady = window.onYouTubeIframeAPIReady;
			const clear = () => {
				clearTimeout(timeout);
				if (window.onYouTubeIframeAPIReady === ready) {
					window.onYouTubeIframeAPIReady = previousReady;
				}
				cancelPending = undefined;
			};
			const fail = () => {
				clear();
				reject(new Error('YouTube API unavailable'));
			};
			const ready = () => {
				try {
					previousReady?.();
				} finally {
					if (window.YT?.Player) {
						clear();
						resolve(window.YT);
					} else fail();
				}
			};
			const timeout = setTimeout(fail, 15000);
			cancelPending = fail;
			window.onYouTubeIframeAPIReady = ready;
			void loadScript().catch(fail);
		});
		return loading;
	}

	onScopeDispose(() => cancelPending?.());
	return { load };
});
