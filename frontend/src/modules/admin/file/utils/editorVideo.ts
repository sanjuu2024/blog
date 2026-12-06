import { escape } from 'lodash';
import { ARTICLE_EDITOR_TOOLBARS } from './editorNovel';

export const VIDEO_EDITOR_TOOLBARS = ARTICLE_EDITOR_TOOLBARS.flatMap((toolbar) =>
	toolbar === 'image' ? [toolbar, 2] : [toolbar],
);

export type EditorVideoEmbed = { platform: 'YouTube' | '哔哩哔哩'; src: string };
const playerAllow =
	'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen';

function singleParameter(url: URL, name: string) {
	const values = url.searchParams.getAll(name);
	return values.length === 1 ? values[0] : undefined;
}

function integerParameter(value: string | undefined, minimum: number) {
	if (!value || !/^\d{1,10}$/.test(value)) return undefined;
	const number = Number(value);
	return number >= minimum && number <= 2147483647 ? number : undefined;
}

function youtubeStart(value: string | undefined) {
	const seconds = integerParameter(value, 0);
	if (seconds !== undefined) return seconds;
	const parts = value?.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/);
	if (!parts || !value) return undefined;
	const time = Number(parts[1] ?? 0) * 3600 + Number(parts[2] ?? 0) * 60 + Number(parts[3] ?? 0);
	return time <= 2147483647 ? time : undefined;
}

export function parseEditorVideoUrl(input: string): EditorVideoEmbed | undefined {
	try {
		const url = new URL(input.trim());
		const authority = input.trim().match(/^https:\/\/([^/?#]+)/i)?.[1];
		if (!authority || url.protocol !== 'https:' || authority.toLowerCase() !== url.hostname)
			return;
		const host = url.hostname;
		let youtubeId: string | undefined;
		if (['youtube.com', 'www.youtube.com', 'm.youtube.com'].includes(host)) {
			youtubeId =
				url.pathname === '/watch'
					? singleParameter(url, 'v')
					: url.pathname.match(/^\/(?:embed|shorts|live)\/([A-Za-z0-9_-]{11})\/?$/)?.[1];
		} else if (host === 'youtu.be') {
			youtubeId = url.pathname.match(/^\/([A-Za-z0-9_-]{11})\/?$/)?.[1];
		} else if (host === 'www.youtube-nocookie.com') {
			youtubeId = url.pathname.match(/^\/embed\/([A-Za-z0-9_-]{11})\/?$/)?.[1];
		}
		if (youtubeId && /^[A-Za-z0-9_-]{11}$/.test(youtubeId)) {
			const start =
				integerParameter(singleParameter(url, 'start'), 0) ??
				youtubeStart(singleParameter(url, 't'));
			return {
				platform: 'YouTube',
				src: `https://www.youtube.com/embed/${youtubeId}?autoplay=0${start === undefined ? '' : `&start=${start}`}`,
			};
		}
		let bvid: string | undefined;
		if (['bilibili.com', 'www.bilibili.com', 'm.bilibili.com'].includes(host)) {
			bvid = url.pathname.match(/^\/video\/(BV[A-Za-z0-9]{10})\/?$/)?.[1];
		} else if (host === 'player.bilibili.com' && url.pathname === '/player.html') {
			bvid = singleParameter(url, 'bvid');
		}
		if (bvid && /^BV[A-Za-z0-9]{10}$/.test(bvid)) {
			const page = integerParameter(singleParameter(url, 'p'), 1) ?? 1;
			const time = integerParameter(singleParameter(url, 't'), 0);
			return {
				platform: '哔哩哔哩',
				src: `https://player.bilibili.com/player.html?bvid=${bvid}&p=${page}&autoplay=0${time === undefined ? '' : `&t=${time}`}`,
			};
		}
	} catch {
		return;
	}
}

export function createEditorVideoHtml(video: EditorVideoEmbed) {
	const title = video.platform === 'YouTube' ? 'YouTube 视频播放器' : '哔哩哔哩视频播放器';
	return `<iframe src="${escape(video.src)}" title="${title}" loading="lazy" referrerpolicy="strict-origin-when-cross-origin" allow="${playerAllow}" allowfullscreen></iframe>`;
}
