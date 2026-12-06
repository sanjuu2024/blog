import { describe, expect, it } from 'vitest';
import { createEditorVideoHtml, parseEditorVideoUrl, VIDEO_EDITOR_TOOLBARS } from './editorVideo';

describe('editor video URLs', () => {
	it.each([
		'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
		'https://youtube.com/watch?v=dQw4w9WgXcQ&si=tracking',
		'https://m.youtube.com/watch?v=dQw4w9WgXcQ',
		'https://youtu.be/dQw4w9WgXcQ',
		'https://www.youtube.com/shorts/dQw4w9WgXcQ',
		'https://www.youtube.com/live/dQw4w9WgXcQ',
		'https://www.youtube.com/embed/dQw4w9WgXcQ?autoplay=1',
		'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ',
	])('normalizes a YouTube link: %s', (url) => {
		expect(parseEditorVideoUrl(url)).toEqual({
			platform: 'YouTube',
			src: 'https://www.youtube.com/embed/dQw4w9WgXcQ?autoplay=0',
		});
	});

	it('keeps valid YouTube start times and discards ambiguous or invalid parameters', () => {
		expect(parseEditorVideoUrl('https://youtu.be/dQw4w9WgXcQ?t=1h2m3s')?.src).toContain(
			'&start=3723',
		);
		expect(parseEditorVideoUrl('https://youtu.be/dQw4w9WgXcQ?start=30&t=90')?.src).toContain(
			'&start=30',
		);
		expect(parseEditorVideoUrl('https://youtu.be/dQw4w9WgXcQ?start=-1&t=90')?.src).toContain(
			'&start=90',
		);
		for (const query of ['t=-1', 't=NaN', 't=2147483648', 't=1&t=2', 'start=2&%73tart=3']) {
			expect(parseEditorVideoUrl(`https://youtu.be/dQw4w9WgXcQ?${query}`)?.src).not.toContain(
				'&start=',
			);
		}
	});

	it.each([
		'https://www.bilibili.com/video/BV1B7411m7LV/?p=2&t=90&spm_id_from=tracking',
		'https://bilibili.com/video/BV1B7411m7LV?p=2&t=90',
		'https://m.bilibili.com/video/BV1B7411m7LV?p=2&t=90',
		'https://player.bilibili.com/player.html?bvid=BV1B7411m7LV&p=2&t=90&autoplay=1',
	])('normalizes Bilibili BV links and keeps page/time: %s', (url) => {
		expect(parseEditorVideoUrl(url)).toEqual({
			platform: '哔哩哔哩',
			src: 'https://player.bilibili.com/player.html?bvid=BV1B7411m7LV&p=2&autoplay=0&t=90',
		});
	});

	it('uses page one for invalid or repeated Bilibili page values', () => {
		for (const query of ['p=0', 'p=-1', 'p=2147483648', 'p=1&p=2']) {
			expect(
				parseEditorVideoUrl(`https://www.bilibili.com/video/BV1B7411m7LV?${query}`)?.src,
			).toBe('https://player.bilibili.com/player.html?bvid=BV1B7411m7LV&p=1&autoplay=0');
		}
	});

	it.each([
		'',
		'javascript:alert(1)',
		'http://youtu.be/dQw4w9WgXcQ',
		'//youtu.be/dQw4w9WgXcQ',
		'https://youtu.be:443/dQw4w9WgXcQ',
		'https://user@youtu.be/dQw4w9WgXcQ',
		'https://www.youtube.com.evil.test/watch?v=dQw4w9WgXcQ',
		'https://www.youtube.com/watch?v=dQw4w9WgXcQ&v=aaaaaaaaaaa',
		'https://www.youtube.com/watch?v=invalid',
		'https://www.youtube.com/redirect?q=video',
		'https://b23.tv/short',
		'https://www.bilibili.com/video/av1234',
		'https://www.bilibili.com/bangumi/play/ep1234',
		'https://player.bilibili.com/player.html?bvid=BV1B7411m7LV&bvid=BV1B7411m7LV',
		'https://player.bilibili.com/player.html?bvid=BVinvalid',
	])('rejects unsupported or misleading URLs: %s', (url) => {
		expect(parseEditorVideoUrl(url)).toBeUndefined();
	});

	it('inserts a single escaped official iframe and places one custom toolbar after images', () => {
		const video = parseEditorVideoUrl('https://www.bilibili.com/video/BV1B7411m7LV?p=2')!;
		const html = createEditorVideoHtml(video);
		expect(html).toContain('&amp;p=2&amp;autoplay=0');
		const container = document.createElement('div');
		container.innerHTML = html;
		const frame = container.querySelector('iframe')!;
		expect(frame.src).toBe(video.src);
		expect(frame.title).toBe('哔哩哔哩视频播放器');
		expect(frame.getAttribute('referrerpolicy')).toBe('strict-origin-when-cross-origin');
		expect(frame.hasAttribute('allowfullscreen')).toBe(true);
		expect(VIDEO_EDITOR_TOOLBARS.filter((toolbar) => toolbar === 2)).toHaveLength(1);
		expect(VIDEO_EDITOR_TOOLBARS[VIDEO_EDITOR_TOOLBARS.indexOf('image') + 1]).toBe(2);
	});
});
