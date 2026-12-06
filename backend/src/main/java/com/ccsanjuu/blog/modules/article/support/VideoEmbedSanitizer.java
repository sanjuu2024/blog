package com.ccsanjuu.blog.modules.article.support;

import org.jsoup.Jsoup;
import org.springframework.web.util.UriComponentsBuilder;

import java.net.URI;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.regex.Pattern;

/**
 * 仅保留两个官方平台的播放器，统一重建地址和嵌入权限。
 */
final class VideoEmbedSanitizer {

    private static final Pattern YOUTUBE_PATH = Pattern.compile("/embed/[A-Za-z0-9_-]{11}");
    private static final Pattern BILIBILI_ID = Pattern.compile("BV[A-Za-z0-9]{10}");
    private static final String PLAYER_ALLOW = "accelerometer; autoplay; clipboard-write; encrypted-media; "
            + "gyroscope; picture-in-picture; web-share; fullscreen";

    private VideoEmbedSanitizer() {
    }

    /**
     * 清除不可信 iframe，并为合法播放器设置固定属性。
     *
     * @param html Markdown 转译后的 HTML
     * @return 仅包含可信播放器的 HTML
     */
    static String sanitize(String html) {
        if (!html.toLowerCase(Locale.ROOT).contains("<iframe")) return html;
        var document = Jsoup.parseBodyFragment(html);
        document.outputSettings().prettyPrint(false);
        for (var frame : document.select("iframe")) {
            String source = normalizeSource(frame.attr("src"));
            if (source == null) {
                frame.remove();
                continue;
            }
            // 不继承正文传入的 srcdoc、事件、权限或样式，即使来源合法也重新构建。
            frame.clearAttributes();
            frame.empty();
            frame.attr("src", source)
                    .attr("title", source.startsWith("https://www.youtube.com/")
                            ? "YouTube 视频播放器" : "哔哩哔哩视频播放器")
                    .attr("loading", "lazy")
                    .attr("referrerpolicy", "strict-origin-when-cross-origin")
                    .attr("allow", PLAYER_ALLOW)
                    .attr("allowfullscreen", "");
        }
        return document.body().html();
    }

    /**
     * 校验可选整数参数，重复、负值或超过有符号整数范围时忽略。
     *
     * @param value 参数值
     * @param minimum 允许的最小值
     * @return 规范十进制参数，非法时为空
     */
    private static String integerParameter(String value, int minimum) {
        if (value == null || !value.matches("[0-9]{1,10}")) return null;
        try {
            int number = Integer.parseInt(value);
            return number >= minimum ? Integer.toString(number) : null;
        } catch (NumberFormatException exception) {
            return null;
        }
    }

    /**
     * 解码唯一参数；不采用重复或非法编码的值，避免地址语义歧义。
     *
     * @param uri 播放器地址
     * @param name 参数名
     * @return 唯一参数，缺失或非法时为空
     */
    private static String singleParameter(URI uri, String name) {
        List<String> values = new ArrayList<>();
        UriComponentsBuilder.fromUri(uri).build().getQueryParams().forEach((key, items) -> {
            if (name.equals(URLDecoder.decode(key, StandardCharsets.UTF_8))) values.addAll(items);
        });
        if (values.size() != 1 || values.getFirst() == null) return null;
        return URLDecoder.decode(values.getFirst(), StandardCharsets.UTF_8);
    }

    /**
     * 按平台重建地址，只保留视频标识、起始时间和分 P，始终关闭自动播放。
     *
     * @param source 原始 iframe 地址
     * @return 安全播放器地址，其他来源为空
     */
    private static String normalizeSource(String source) {
        try {
            URI uri = URI.create(source);
            if (!"https".equalsIgnoreCase(uri.getScheme()) || uri.getHost() == null
                    || !uri.getRawAuthority().equalsIgnoreCase(uri.getHost())) return null;
            String host = uri.getHost().toLowerCase(Locale.ROOT);
            if (("www.youtube.com".equals(host) || "www.youtube-nocookie.com".equals(host))
                    && YOUTUBE_PATH.matcher(uri.getRawPath()).matches()) {
                String start = integerParameter(singleParameter(uri, "start"), 0);
                return "https://www.youtube.com" + uri.getRawPath() + "?autoplay=0"
                        + (start == null ? "" : "&start=" + start);
            }
            if ("player.bilibili.com".equals(host) && "/player.html".equals(uri.getRawPath())) {
                String bvid = singleParameter(uri, "bvid");
                if (bvid == null || !BILIBILI_ID.matcher(bvid).matches()) return null;
                String page = integerParameter(singleParameter(uri, "p"), 1);
                String time = integerParameter(singleParameter(uri, "t"), 0);
                return "https://player.bilibili.com/player.html?bvid=" + bvid
                        + "&p=" + (page == null ? "1" : page) + "&autoplay=0"
                        + (time == null ? "" : "&t=" + time);
            }
        } catch (IllegalArgumentException exception) {
            return null;
        }
        return null;
    }
}
