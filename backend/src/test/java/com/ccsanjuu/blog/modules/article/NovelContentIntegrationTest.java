package com.ccsanjuu.blog.modules.article;

import com.ccsanjuu.blog.modules.article.mapper.ArticleMapper;
import com.ccsanjuu.blog.modules.article.model.dto.ArticleUpsertRequestDTO;
import com.ccsanjuu.blog.modules.article.model.enums.ArticleStatus;
import com.ccsanjuu.blog.modules.article.service.ArticleService;
import com.ccsanjuu.blog.modules.category.mapper.CategoryMapper;
import com.ccsanjuu.blog.modules.category.model.entity.Category;
import com.ccsanjuu.blog.modules.category.model.enums.CategoryStatus;
import com.ccsanjuu.blog.modules.user.mapper.UserMapper;
import com.ccsanjuu.blog.modules.user.model.entity.User;
import com.ccsanjuu.blog.modules.user.model.enums.UserRole;
import com.ccsanjuu.blog.modules.user.model.enums.UserStatus;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.jsoup.Jsoup;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.Map;
import java.util.stream.StreamSupport;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@ActiveProfiles("test")
@SpringBootTest
@AutoConfigureMockMvc
@Transactional
class NovelContentIntegrationTest {

    @Autowired
    private ArticleService articleService;
    @Autowired
    private ArticleMapper articleMapper;
    @Autowired
    private UserMapper userMapper;
    @Autowired
    private CategoryMapper categoryMapper;
    @Autowired
    private MockMvc mockMvc;
    @Autowired
    private ObjectMapper objectMapper;

    @Test
    void savePreviewPublicReadSearchAndUpdateShouldAgreeOnNovelContent() throws Exception {
        String suffix = Long.toString(System.nanoTime(), 36);
        var admin = User.builder().username("novel" + suffix).nickname("小说测试管理员")
                .email("novel" + suffix + "@example.com").passwordHash("test-password")
                .role(UserRole.ADMIN).status(UserStatus.ACTIVE).tokenVersion(0L)
                .avatarUrl("").bio("").emailVerified(true).build();
        userMapper.insert(admin);
        var parent = Category.builder().name("小说 " + suffix).level(1)
                .status(CategoryStatus.ENABLED).sortNo(100).build();
        categoryMapper.insert(parent);
        var category = Category.builder().name("阅读").parentId(parent.getId()).level(2)
                .status(CategoryStatus.ENABLED).sortNo(100).build();
        categoryMapper.insert(category);

        String markdown = "<div style=\"max-width: 380px; width: 90%; margin: 16px auto; "
                + "background: #f5f5f5; padding: 20px; border-radius: 12px; font-size: 18px; "
                + "line-height: 1.7; color: #333; box-sizing: border-box; overflow-wrap: anywhere; "
                + "position: fixed; background-image: url(https://bad.example)\" onclick=\"alert(1)\">"
                + "山间清风轻轻吹过<br /><br />&lt;script&gt;只是小说文字&lt;/script&gt;</div>";
        var request = ArticleUpsertRequestDTO.builder().title("小说阅读测试").summary("")
                .contentMd(markdown).categoryId(category.getId()).tagIds(List.of())
                .status(ArticleStatus.PUBLISHED).coverUrl("").isTop(false).allowComment(true).build();
        Long articleId = articleService.createArticle(admin.getId(), request).getId();
        var saved = articleMapper.selectById(articleId);

        assertEquals(markdown, saved.getContentMd());
        assertEquals("山间清风轻轻吹过\n\n<script>只是小说文字</script>", saved.getContentText());
        var block = Jsoup.parseBodyFragment(saved.getContentHtml()).selectFirst("div");
        assertTrue(block.attr("style").contains("max-width: 380px;"));
        assertTrue(block.attr("style").contains("line-height: 1.7;"));
        assertEquals(2, block.select("br").size());
        assertFalse(saved.getContentHtml().contains("position:"));
        assertFalse(saved.getContentHtml().contains("bad.example"));
        assertFalse(saved.getContentHtml().contains("onclick"));
        assertTrue(block.select("script").isEmpty());

        String preview = mockMvc.perform(post("/api/v1/admin/articles/preview")
                        .with(user("novel-admin").roles("ADMIN"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("contentMd", markdown))))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        assertEquals(saved.getContentHtml(), objectMapper.readTree(preview).path("data").path("contentHtml").asText());
        String detail = mockMvc.perform(get("/api/v1/articles/{articleId}", articleId))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        assertEquals(saved.getContentHtml(), objectMapper.readTree(detail).path("data").path("contentHtml").asText());
        String search = mockMvc.perform(get("/api/v1/articles").param("keyword", "山间清风轻轻吹过"))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        assertTrue(StreamSupport.stream(objectMapper.readTree(search).path("data").path("records").spliterator(), false)
                .anyMatch(record -> record.path("id").asLong() == articleId));

        request.setContentMd("<div style=\"width: 90%; color: #333;\">下一章<br>继续阅读</div>");
        articleService.updateArticle(articleId, admin.getId(), request);
        var updated = articleMapper.selectById(articleId);
        assertEquals("下一章\n继续阅读", updated.getContentText());
        assertEquals("width: 90%; color: #333;", Jsoup.parseBodyFragment(updated.getContentHtml())
                .selectFirst("div").attr("style"));
    }
}
