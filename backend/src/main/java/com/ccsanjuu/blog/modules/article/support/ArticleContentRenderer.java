package com.ccsanjuu.blog.modules.article.support;

import com.vladsch.flexmark.ext.gfm.strikethrough.StrikethroughExtension;
import com.vladsch.flexmark.ext.gfm.tasklist.TaskListExtension;
import com.vladsch.flexmark.ext.tables.TablesExtension;
import com.vladsch.flexmark.html.HtmlRenderer;
import com.vladsch.flexmark.parser.Parser;
import com.vladsch.flexmark.util.ast.Node;
import com.vladsch.flexmark.util.ast.TextCollectingVisitor;
import com.vladsch.flexmark.util.data.MutableDataSet;
import org.jsoup.Jsoup;
import org.jsoup.nodes.Attribute;
import org.jsoup.nodes.Document;
import org.jsoup.nodes.Element;
import org.jsoup.safety.Safelist;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;

import java.net.URI;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Pattern;

@Component
public class ArticleContentRenderer {

    private final Parser parser;
    private final HtmlRenderer htmlRenderer;

    private static final String CSS_LENGTH = "(?:0|[0-9]+(?:\\.[0-9]+)?(?:px|rem|em|%))";
    private static final String CSS_COLOR = "#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})";
    private static final Map<String, Pattern> DIV_STYLE_PATTERNS = Map.ofEntries(
            Map.entry("width", Pattern.compile(CSS_LENGTH)),
            Map.entry("max-width", Pattern.compile(CSS_LENGTH)),
            Map.entry("margin", Pattern.compile("(?:" + CSS_LENGTH + "|auto)(?: (?:" + CSS_LENGTH + "|auto)){0,3}")),
            Map.entry("padding", Pattern.compile(CSS_LENGTH + "(?: " + CSS_LENGTH + "){0,3}")),
            Map.entry("border-radius", Pattern.compile(CSS_LENGTH + "(?: " + CSS_LENGTH + "){0,3}")),
            Map.entry("font-size", Pattern.compile(CSS_LENGTH)),
            Map.entry("line-height", Pattern.compile("(?:[0-9]+(?:\\.[0-9]+)?|" + CSS_LENGTH + ")")),
            Map.entry("background", Pattern.compile(CSS_COLOR)),
            Map.entry("background-color", Pattern.compile(CSS_COLOR)),
            Map.entry("color", Pattern.compile(CSS_COLOR)),
            Map.entry("box-sizing", Pattern.compile("(?:border-box|content-box)")),
            Map.entry("overflow-wrap", Pattern.compile("(?:normal|break-word|anywhere)"))
    );

    // 清洗白名单列表
    private static final Safelist ARTICLE_HTML_SAFELIST = new Safelist(Safelist.relaxed()
            // 保留安全的语义格式标签，属性仍按白名单清洗
            .addTags("del", "big", "mark")
            .addTags("font")
            .addAttributes("font", "color")
            // 原生假名标注只保留标签，不开放额外属性。
            .addTags("ruby", "rt", "rp")
            // 播放器地址和权限先由 VideoEmbedSanitizer 校验并重建。
            .addTags("iframe")
            .addAttributes("iframe", "src", "title", "loading", "referrerpolicy", "allow", "allowfullscreen")
            .addProtocols("iframe", "src", "https")
            // Markdown 表格 / 手写安全表格
            .addTags(
                    "table", "thead", "tbody", "tfoot", "tr", "th", "td",
                    "caption", "colgroup", "col"
            )
            .addAttributes("table", "class")
            .addAttributes("thead", "class")
            .addAttributes("tbody", "class")
            .addAttributes("tfoot", "class")
            .addAttributes("tr", "class")
            .addAttributes("th", "class", "colspan", "rowspan", "scope")
            .addAttributes("td", "class", "colspan", "rowspan")
            .addAttributes("caption", "class")

            // 链接
            .addAttributes("a", "href", "title", "target", "rel", "class")
            .addProtocols("a", "href", "http", "https", "mailto")

            // 图片，不建议放开 data:，尤其是 SVG data URI
            .addAttributes("img", "src", "alt", "title", "width", "height", "class")
            .addProtocols("img", "src", "http", "https")

            // 代码高亮常用 class，例如 language-java
            .addAttributes("pre", "class")
            .addAttributes("code", "class")

            // 允许你做一些预设文章样式，比如 tip / warning / note
            .addAttributes("p", "class")
            .addAttributes("span", "class")
            .addAttributes("div", "class")
            .addAttributes("div", "style")
            .addAttributes("blockquote", "class")
            .addAttributes("ul", "class")
            .addAttributes("ol", "class")
            .addAttributes("li", "class")
            .addAttributes("h1", "class")
            .addAttributes("h2", "class")
            .addAttributes("h3", "class")
            .addAttributes("h4", "class")
            .addAttributes("h5", "class")
            .addAttributes("h6", "class")

            // 如果 a 标签带 target=_blank，强制加 rel，避免 window.opener 风险
            .addEnforcedAttribute("a", "rel", "noopener noreferrer")
            .preserveRelativeLinks(true)) {
        @Override
        public boolean isSafeAttribute(String tagName, Element element, Attribute attribute) {
            if ("div".equals(tagName) && "style".equals(attribute.getKey())) {
                String style = sanitizeDivStyle(attribute.getValue());
                if (style.isEmpty()) return false;
                attribute.setValue(style);
            }
            if ("a".equals(tagName) && "href".equals(attribute.getKey())) {
                try {
                    URI uri = URI.create(attribute.getValue());
                    if (!uri.isAbsolute()) {
                        return uri.getRawAuthority() == null
                                && !attribute.getValue().startsWith("//")
                                && !attribute.getValue().contains("\\")
                                && (uri.getRawPath() == null || !uri.getRawPath().contains("\\"));
                    }
                } catch (IllegalArgumentException exception) {
                    return false;
                }
            }
            return super.isSafeAttribute(tagName, element, attribute);
        }
    };

    public ArticleContentRenderer() {
        // 创建配置集
        MutableDataSet options = new MutableDataSet();
        // 按标点方向识别强调边界，允许 HTML 闭合标签后的粗体紧接中文正文。
        options.set(Parser.INLINE_DELIMITER_DIRECTIONAL_PUNCTUATIONS, true);

        // 添加插件支持
        options.set(Parser.EXTENSIONS, List.of(
                TablesExtension.create(),
                TaskListExtension.create(),
                StrikethroughExtension.create(),
                new HighlightExtension(),
                new LatexSourceExtension()
        ));

        // 创建解析器和渲染器
        this.parser = Parser.builder(options).build();
        this.htmlRenderer = HtmlRenderer.builder(options).build();
    }

    /**
     * markdown 转 html
     * @param markdown
     * @return
     */
    public String convertMarkdownToHtml(String markdown) {
        if (!StringUtils.hasText(markdown)){
            return "";
        }

        // 解析 Markdown 文本
        Node document = parser.parse(markdown);

        // 渲染为 HTML
        String rawHtml = VideoEmbedSanitizer.sanitize(htmlRenderer.render(document));

        return Jsoup.clean(rawHtml, ARTICLE_HTML_SAFELIST);
    }

    /**
     * markdown 转 纯文本
     * @param markdown
     * @return
     */
    public String convertToText(String markdown) {
        if (!StringUtils.hasText(markdown)){
            return "";
        }

        Node document = parser.parse(markdown);
        String lowerMarkdown = markdown.toLowerCase(Locale.ROOT);
        if (lowerMarkdown.contains("<ruby") || lowerMarkdown.contains("<div") || lowerMarkdown.contains("<iframe")) {
            var html = Jsoup.parseBodyFragment(Jsoup.clean(VideoEmbedSanitizer.sanitize(htmlRenderer.render(document)), "",
                    ARTICLE_HTML_SAFELIST, new Document.OutputSettings().prettyPrint(false)));
            if (!html.select("ruby, div").isEmpty() || lowerMarkdown.contains("<iframe")) {
                // 只移除实际注音节点，代码中已转义的标签示例仍作为正文保留。
                html.select("ruby rt, ruby rp").remove();
                html.select("iframe").remove();
                return html.body().wholeText().strip();
            }
        }
        return new TextCollectingVisitor().collectAndGetText(document);
    }

    /**
     * 逐项保留阅读块使用的简单排版声明，不接收函数、URL 或 CSS 转义。
     *
     * @param style 原始行内样式
     * @return 规范化后的安全声明，全部无效时为空
     */
    private static String sanitizeDivStyle(String style) {
        StringBuilder result = new StringBuilder();
        for (String declaration : style.split(";")) {
            String[] parts = declaration.split(":", 2);
            if (parts.length != 2) continue;
            String property = parts[0].strip().toLowerCase(Locale.ROOT);
            String value = parts[1].strip().toLowerCase(Locale.ROOT).replaceAll("\\s+", " ");
            Pattern pattern = DIV_STYLE_PATTERNS.get(property);
            if (pattern == null || !pattern.matcher(value).matches()) continue;
            if (!result.isEmpty()) result.append(' ');
            result.append(property).append(": ").append(value).append(';');
        }
        return result.toString();
    }
}
