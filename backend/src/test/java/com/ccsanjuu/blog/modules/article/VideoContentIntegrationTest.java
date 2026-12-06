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
class VideoContentIntegrationTest {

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
    void savePreviewReadSearchAndUpdateShouldUseTheSameSafeVideoContent() throws Exception {
        String suffix = Long.toString(System.nanoTime(), 36);
        var admin = User.builder().username("video" + suffix).nickname("视频测试管理员")
                .email("video" + suffix + "@example.com").passwordHash("test-password")
                .role(UserRole.ADMIN).status(UserStatus.ACTIVE).tokenVersion(0L)
                .avatarUrl("").bio("").emailVerified(true).build();
        userMapper.insert(admin);
        var parent = Category.builder().name("视频 " + suffix).level(1)
                .status(CategoryStatus.ENABLED).sortNo(100).build();
        categoryMapper.insert(parent);
        var category = Category.builder().name("观看").parentId(parent.getId()).level(2)
                .status(CategoryStatus.ENABLED).sortNo(100).build();
        categoryMapper.insert(category);

        String markdown = "视频讲解测试正文\n\n"
                + "<iframe src=\"https://www.youtube.com/embed/dQw4w9WgXcQ?autoplay=1&amp;start=90\" onload=\"alert(1)\"></iframe>\n\n"
                + "<iframe src=\"https://player.bilibili.com/player.html?bvid=BV1B7411m7LV&amp;p=2\" srcdoc=\"bad\"></iframe>\n\n"
                + "<iframe src=\"https://evil.example/embed\"></iframe>\n\n**继续阅读**";
        var request = ArticleUpsertRequestDTO.builder().title("视频嵌入测试").summary("")
                .contentMd(markdown).categoryId(category.getId()).tagIds(List.of())
                .status(ArticleStatus.PUBLISHED).coverUrl("").isTop(false).allowComment(true).build();
        Long articleId = articleService.createArticle(admin.getId(), request).getId();
        var saved = articleMapper.selectById(articleId);

        assertEquals(markdown, saved.getContentMd());
        assertEquals(List.of("视频讲解测试正文", "继续阅读"),
                saved.getContentText().lines().filter(line -> !line.isBlank()).toList());
        assertFalse(saved.getContentText().contains("iframe"));
        assertFalse(saved.getContentText().contains("youtube"));
        assertFalse(saved.getContentText().contains("bvid"));
        var frames = Jsoup.parseBodyFragment(saved.getContentHtml()).select("iframe");
        assertEquals(2, frames.size());
        assertEquals("https://www.youtube.com/embed/dQw4w9WgXcQ?autoplay=0&start=90", frames.get(0).attr("src"));
        assertEquals("https://player.bilibili.com/player.html?bvid=BV1B7411m7LV&p=2&autoplay=0", frames.get(1).attr("src"));
        assertFalse(saved.getContentHtml().contains("srcdoc"));
        assertFalse(saved.getContentHtml().contains("onload"));
        assertFalse(saved.getContentHtml().contains("evil.example"));

        String preview = mockMvc.perform(post("/api/v1/admin/articles/preview")
                        .with(user("video-admin").roles("ADMIN"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("contentMd", markdown))))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        assertEquals(saved.getContentHtml(), objectMapper.readTree(preview).path("data").path("contentHtml").asText());
        String detail = mockMvc.perform(get("/api/v1/articles/{articleId}", articleId))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        assertEquals(saved.getContentHtml(), objectMapper.readTree(detail).path("data").path("contentHtml").asText());
        String search = mockMvc.perform(get("/api/v1/articles").param("keyword", "视频讲解测试正文"))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        assertTrue(StreamSupport.stream(objectMapper.readTree(search).path("data").path("records").spliterator(), false)
                .anyMatch(record -> record.path("id").asLong() == articleId));

        request.setContentMd("更新正文\n\n<iframe src=\"https://www.youtube.com/embed/dQw4w9WgXcQ\"></iframe>");
        articleService.updateArticle(articleId, admin.getId(), request);
        var updated = articleMapper.selectById(articleId);
        assertEquals("更新正文", updated.getContentText());
        assertEquals(1, Jsoup.parseBodyFragment(updated.getContentHtml()).select("iframe").size());
    }
}
