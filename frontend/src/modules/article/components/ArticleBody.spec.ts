import { Blob } from 'node:buffer';
import { compile } from 'sass';
import { flushPromises, mount } from '@vue/test-utils';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import ArticleBody from './ArticleBody.vue';
import { useTheme, setTheme } from '@/composables/useTheme';

const stylesheet = document.createElement('style');
stylesheet.textContent = compile('src/assets/styles/markdown.scss').css;

// jsdom 的 Blob 缺少 stream，WASM 解压使用 Node 的完整 Blob 实现。
beforeAll(() => {
	vi.stubGlobal('Blob', Blob);
	document.head.append(stylesheet);
});
afterAll(() => {
	vi.unstubAllGlobals();
	stylesheet.remove();
});

describe('ArticleBody with Shiki', () => {
	it('switches native theme colors through CSS without rebuilding tokens or resetting code controls', async () => {
		const previousTheme = useTheme().currentTheme.value;
		setTheme('light');
		const source = '// comment\nconst run = () => true;\n';
		const wrapper = mount(ArticleBody, {
			attachTo: document.body,
			props: {
				html: `<pre><code class="language-js">${source.replace('>', '&gt;')}</code></pre>`,
			},
		});
		try {
			await vi.dynamicImportSettled();
			await flushPromises();
			await vi.waitFor(() =>
				expect(wrapper.find('code .line > span[style]').exists()).toBe(true),
			);
			const shell = wrapper.get<HTMLElement>('.code-toolbar').element;
			const pre = wrapper.get<HTMLElement>('pre').element;
			const code = wrapper.get('code').element;
			const comment = wrapper.get<HTMLElement>('code .line > span[style]').element;
			expect(shell.style.getPropertyValue('--shiki-light-bg')).toBe('#FAFAFA');
			expect(shell.style.getPropertyValue('--shiki-light')).toBe('#000000');
			expect(shell.style.getPropertyValue('--shiki-dark-bg')).toBe('#1E1E1E');
			expect(shell.style.getPropertyValue('--shiki-dark')).toBe('#D4D4D4');
			// jsdom 不计算 CSS 变量的颜色值，验证实际样式表选中相应主题的变量。
			expect(getComputedStyle(comment).color).toBe('var(--shiki-light)');
			expect(comment.style.getPropertyValue('--shiki-light')).toBe('#008000');
			const keyword = wrapper
				.findAll<HTMLElement>('code .line > span[style]')
				.find((token) => token.text() === 'const')!;
			expect(keyword.element.style.getPropertyValue('--shiki-light')).toBe('#0000FF');
			await wrapper.get('.app-code-collapse-button').trigger('click');
			pre.scrollLeft = 84;
			setTheme('dark');
			await flushPromises();
			expect(getComputedStyle(comment).color).toBe('var(--shiki-dark)');
			expect(getComputedStyle(shell).getPropertyValue('--app-code-bg')).toContain(
				'--shiki-dark-bg',
			);
			expect(wrapper.get('code').element).toBe(code);
			expect(wrapper.get('code .line > span[style]').element).toBe(comment);
			expect(wrapper.get('.app-code-collapse-button').attributes('aria-expanded')).toBe(
				'false',
			);
			expect(pre.scrollLeft).toBe(84);
			setTheme('light');
			await flushPromises();
			expect(getComputedStyle(comment).color).toBe('var(--shiki-light)');
			expect(wrapper.get('code').element.textContent).toBe(source);
			expect(wrapper.findAll('.code-toolbar')).toHaveLength(1);
		} finally {
			wrapper.unmount();
			setTheme(previousTheme);
		}
	});

	it('preserves official players and neighboring content when rendering the actual article body', async () => {
		const html =
			'<p>前文</p><iframe src="https://www.youtube.com/embed/dQw4w9WgXcQ?autoplay=0" title="YouTube 视频播放器" allowfullscreen></iframe><p>后文</p>';
		const wrapper = mount(ArticleBody, { props: { html } });
		try {
			await flushPromises();
			expect(wrapper.get('iframe').attributes('title')).toBe('YouTube 视频播放器');
			expect(wrapper.get('iframe').attributes('allowfullscreen')).toBeDefined();
			expect(wrapper.text()).toBe('前文后文');
		} finally {
			wrapper.unmount();
		}
	});

	it('renders syntax alongside formulas, captions and headings without changing surrounding HTML', async () => {
		const wrapper = mount(ArticleBody, {
			props: {
				html: '<h2>章节</h2><p>公式 \\(x^2\\)</p><p><img src="/image.png" title="图注"></p><pre><code class="language-cpp">bool test() { return true; }\n</code></pre>',
			},
		});
		try {
			await vi.dynamicImportSettled();
			await flushPromises();
			expect(wrapper.get('h2').text()).toBe('章节');
			expect(wrapper.find('.katex').exists()).toBe(true);
			expect(wrapper.get('.article-image__caption').text()).toBe('图注');
			expect(wrapper.get('code').element.textContent).toBe('bool test() { return true; }\n');
			await vi.waitFor(() =>
				expect(wrapper.find('code .line > span[style]').exists()).toBe(true),
			);
			expect(wrapper.findAll('.code-toolbar')).toHaveLength(1);
		} finally {
			wrapper.unmount();
		}
	});

	it('replaces code and cancels previous rendering when the body changes', async () => {
		const wrapper = mount(ArticleBody, {
			props: { html: '<pre><code class="language-js">const old = 1;</code></pre>' },
		});
		try {
			await wrapper.setProps({
				html: '<h2>新章节</h2><pre><code class="language-py">print("new")</code></pre>',
			});
			await vi.dynamicImportSettled();
			await flushPromises();
			expect(wrapper.findAll('.code-toolbar')).toHaveLength(1);
			expect(wrapper.get('code').text()).toBe('print("new")');
			expect(wrapper.get('.app-code-language').text()).toBe('python');
			expect(wrapper.text()).not.toContain('const old');
		} finally {
			wrapper.unmount();
		}
	});
});
