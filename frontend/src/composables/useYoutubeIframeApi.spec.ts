import { effectScope } from 'vue';
import { flushPromises } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useYoutubeIframeApi } from './useYoutubeIframeApi';

const scripts = vi.hoisted(() => ({ load: vi.fn() }));
vi.mock('@vueuse/core', async (importOriginal) => ({
	...(await importOriginal<typeof import('@vueuse/core')>()),
	useScriptTag: () => ({ load: scripts.load }),
}));

const scopes: ReturnType<typeof effectScope>[] = [];
function createConsumer() {
	const scope = effectScope();
	scopes.push(scope);
	return { scope, api: scope.run(useYoutubeIframeApi)! };
}

beforeEach(() => {
	vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
	scripts.load.mockReset().mockResolvedValue(document.createElement('script'));
	delete window.YT;
	delete window.onYouTubeIframeAPIReady;
});

afterEach(() => {
	scopes.splice(0).forEach((scope) => scope.stop());
	delete window.YT;
	delete window.onYouTubeIframeAPIReady;
	vi.useRealTimers();
});

describe('shared YouTube IFrame API loader', () => {
	it('shares a single script request and preserves the existing global ready callback', async () => {
		const previousReady = vi.fn();
		window.onYouTubeIframeAPIReady = previousReady;
		const first = createConsumer();
		const second = createConsumer();
		const a = first.api.load();
		const b = second.api.load();
		expect(a).toBe(b);
		expect(scripts.load).toHaveBeenCalledTimes(1);
		window.YT = { Player: vi.fn() };
		window.onYouTubeIframeAPIReady!();
		await expect(a).resolves.toBe(window.YT);
		await expect(b).resolves.toBe(window.YT);
		expect(previousReady).toHaveBeenCalledOnce();
		expect(window.onYouTubeIframeAPIReady).toBe(previousReady);
		expect(vi.getTimerCount()).toBe(0);
	});

	it('uses an already loaded API without injecting a script', async () => {
		window.YT = { Player: vi.fn() };
		await expect(createConsumer().api.load()).resolves.toBe(window.YT);
		expect(scripts.load).not.toHaveBeenCalled();
	});

	it('rejects a blocked script and removes its pending ready handler and timer', async () => {
		scripts.load.mockRejectedValueOnce(new Error('blocked'));
		await expect(createConsumer().api.load()).rejects.toThrow('YouTube API unavailable');
		expect(window.onYouTubeIframeAPIReady).toBeUndefined();
		expect(vi.getTimerCount()).toBe(0);
	});

	it('waits for the API callback rather than treating script load as readiness', async () => {
		const loaded = createConsumer().api.load();
		const rejected = expect(loaded).rejects.toThrow('YouTube API unavailable');
		await flushPromises();
		await vi.advanceTimersByTimeAsync(15000);
		await rejected;
		expect(window.onYouTubeIframeAPIReady).toBeUndefined();
	});

	it('cancels the pending load only after the last consumer leaves', async () => {
		const first = createConsumer();
		const second = createConsumer();
		const rejected = expect(first.api.load()).rejects.toThrow('YouTube API unavailable');
		first.scope.stop();
		expect(window.onYouTubeIframeAPIReady).toBeTypeOf('function');
		second.scope.stop();
		await rejected;
		expect(window.onYouTubeIframeAPIReady).toBeUndefined();
		expect(vi.getTimerCount()).toBe(0);
	});
});
