package com.ccsanjuu.blog.modules.article.support;

import org.jsoup.Jsoup;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class VideoContentRendererTest {

    private final ArticleContentRenderer renderer = new ArticleContentRenderer();

    @Test
    void officialPlayersShouldBeNormalizedAndOnlyReceiveFixedAttributes() {
        String markdown = """
                <iframe src="https://www.youtube.com/embed/dQw4w9WgXcQ?start=90&amp;autoplay=1&amp;tracking=secret"
                srcdoc="&lt;script&gt;alert(1)&lt;/script&gt;" onload="alert(1)" style="position:fixed"
                width="1" height="1" allow="camera; microphone" title="随意标题">备用内容</iframe>

                <iframe src="https://player.bilibili.com/player.html?bvid=BV1B7411m7LV&amp;p=2&amp;t=30&amp;autoplay=1"></iframe>
                """;
        var frames = Jsoup.parseBodyFragment(renderer.convertMarkdownToHtml(markdown)).select("iframe");

        assertEquals(2, frames.size());
        assertEquals("https://www.youtube.com/embed/dQw4w9WgXcQ?autoplay=0&start=90", frames.get(0).attr("src"));
        assertEquals("https://player.bilibili.com/player.html?bvid=BV1B7411m7LV&p=2&autoplay=0&t=30", frames.get(1).attr("src"));
        assertEquals("YouTube 视频播放器", frames.get(0).attr("title"));
        assertEquals("哔哩哔哩视频播放器", frames.get(1).attr("title"));
        frames.forEach(frame -> {
            assertEquals(6, frame.attributes().size());
            assertEquals("lazy", frame.attr("loading"));
            assertEquals("strict-origin-when-cross-origin", frame.attr("referrerpolicy"));
            assertTrue(frame.hasAttr("allowfullscreen"));
            assertFalse(frame.attr("allow").contains("camera"));
            assertTrue(frame.html().isEmpty());
        });
    }

    @ParameterizedTest
    @ValueSource(strings = {
            "https://evil.example/embed/dQw4w9WgXcQ", "//www.youtube.com/embed/dQw4w9WgXcQ",
            "http://www.youtube.com/embed/dQw4w9WgXcQ", "javascript:alert(1)",
            "data:text/html,test", "https://www.youtube.com.evil.example/embed/dQw4w9WgXcQ",
            "https://user:pass@www.youtube.com/embed/dQw4w9WgXcQ",
            "https://www.youtube.com:443/embed/dQw4w9WgXcQ",
            "https://www.youtube.com:/embed/dQw4w9WgXcQ",
            "https://www.youtube.com/embed/dQw4w9WgXcQ/extra", "https://www.youtube.com/embed/invalid",
            "https://www.youtube.com/redirect", "/embed/dQw4w9WgXcQ",
            "https://player.bilibili.com/other?bvid=BV1B7411m7LV",
            "https://player.bilibili.com/player.html?aid=1234",
            "https://player.bilibili.com/player.html?bvid=BVinvalid",
            "https://player.bilibili.com/player.html?bvid=BV1B7411m7LV&%62vid=BV1B7411m7LV"
    })
    void unsafeOrUnsupportedIframesShouldBeRemoved(String source) {
        String markdown = "前文\n\n<iframe src=\"" + source.replace("&", "&amp;")
                + "\" srcdoc=\"bad\">备用内容</iframe>\n\n后文";
        var body = Jsoup.parseBodyFragment(renderer.convertMarkdownToHtml(markdown)).body();
        assertTrue(body.select("iframe").isEmpty(), source);
        String text = renderer.convertToText(markdown);
        assertTrue(text.contains("前文"));
        assertTrue(text.contains("后文"));
        assertFalse(text.contains("备用内容"));
        assertFalse(text.contains(source));
    }

    @Test
    void optionalParametersShouldIgnoreInvalidDuplicateAndUnknownValues() {
        String html = renderer.convertMarkdownToHtml("""
                <iframe src="https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?start=1&amp;%73tart=2"></iframe>
                <iframe src="https://player.bilibili.com/player.html?bvid=BV1B7411m7LV&amp;p=-1&amp;t=2147483648&amp;autoplay=1"></iframe>
                """);
        var frames = Jsoup.parseBodyFragment(html).select("iframe");
        assertEquals("https://www.youtube.com/embed/dQw4w9WgXcQ?autoplay=0", frames.get(0).attr("src"));
        assertEquals("https://player.bilibili.com/player.html?bvid=BV1B7411m7LV&p=1&autoplay=0", frames.get(1).attr("src"));
    }

    @Test
    void videoHtmlShouldNotLeakIntoSearchTextAndCodeExamplesShouldRemainLiteral() {
        String frame = "<iframe src=\"https://www.youtube.com/embed/dQw4w9WgXcQ\"></iframe>";
        String markdown = "前文\n\n" + frame + "\n\n**后文**";
        assertTrue(renderer.convertToText(markdown).matches("前文\\s+后文"));
        var body = Jsoup.parseBodyFragment(renderer.convertMarkdownToHtml(markdown)).body();
        assertEquals("后文", body.selectFirst("strong").text());
        String code = "```html\n" + frame + "\n```";
        var codeBody = Jsoup.parseBodyFragment(renderer.convertMarkdownToHtml(code)).body();
        assertTrue(codeBody.select("iframe").isEmpty());
        assertEquals(frame, codeBody.selectFirst("code").text());
        assertTrue(renderer.convertToText(code).contains(frame));
    }
}
