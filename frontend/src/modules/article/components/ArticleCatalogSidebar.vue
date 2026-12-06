<template>
	<Teleport
		v-if="catalogList.length"
		:to="teleportTo"
	>
		<AppFixedButton
			class="article-catalog-sidebar-button"
			:class="{ 'article-catalog-sidebar-button-expanded': expanded }"
			placement="bottom-left"
			aria-label="打开/关闭文章目录侧栏"
			:aria-expanded="expanded"
			@click="expanded = !expanded"
		>
			<i-lucide-list class="text-xl" />
		</AppFixedButton>

		<aside
			ref="sidebarRef"
			class="article-catalog-sidebar app-scrollbar"
			:class="{ 'article-catalog-sidebar-expanded': expanded }"
			:style="
				topOffset === undefined ? undefined : { '--article-catalog-top': `${topOffset}px` }
			"
		>
			<p class="article-catalog-sidebar__title">目录</p>
			<div
				v-for="entry in visibleCatalog"
				:key="entry.item.id"
				class="article-catalog-sidebar__row"
				:class="{ 'is-active': entry.item.id === displayedActiveCatalogId }"
				:style="{ paddingLeft: `${entry.depth}rem` }"
			>
				<button
					v-if="entry.hasChildren"
					type="button"
					class="article-catalog-sidebar__arrow"
					:aria-label="`${collapsedCatalogIds.has(entry.item.id) ? '展开' : '收起'}${entry.item.text}的子目录`"
					:aria-expanded="!collapsedCatalogIds.has(entry.item.id)"
					@click.stop="toggleCatalogBranch(entry.item.id)"
				>
					<i-lucide-chevron-right
						class="transition-transform duration-100 ease-in-out"
						:class="{ 'rotate-90': !collapsedCatalogIds.has(entry.item.id) }"
					/>
				</button>
				<span
					v-else
					class="article-catalog-sidebar__arrow-placeholder"
					aria-hidden="true"
				></span>
				<button
					type="button"
					class="article-catalog-sidebar__item"
					:class="{ 'is-active': entry.item.id === displayedActiveCatalogId }"
					:data-catalog-id="entry.item.id"
					@click="selectCatalogItem(entry.item.id)"
				>
					{{ entry.item.text }}
				</button>
			</div>
		</aside>
	</Teleport>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import { useEventListener } from '@vueuse/core';
import AppFixedButton from '@/components/AppFixedButton.vue';
import type { ArticleCatalogItem } from '../composables/useArticleCatalog';

defineOptions({
	name: 'ArticleCatalogSidebar',
});

const expanded = defineModel<boolean>('expanded', {
	required: true,
});

const props = withDefaults(
	defineProps<{
		catalogList: ArticleCatalogItem[];
		activeCatalogId?: string;
		teleportTo?: string | HTMLElement;
		topOffset?: number;
	}>(),
	{ teleportTo: 'body' },
);

const emit = defineEmits<{
	select: [id: string];
}>();

const sidebarRef = ref<HTMLElement | null>(null);
const lockedCatalogId = ref('');
const collapsedCatalogIds = ref(new Set<string>());

interface CatalogEntry {
	item: ArticleCatalogItem;
	parentId?: string;
	depth: number;
	hasChildren: boolean;
}

// 按标题顺序寻找最近的较高层级父项，兼容 h2 直接跳到 h4 的正文。
const catalogEntries = computed(() => {
	const entries: CatalogEntry[] = [];
	const parents: CatalogEntry[] = [];
	for (const item of props.catalogList) {
		while (parents.length && parents[parents.length - 1].item.level >= item.level) {
			parents.pop();
		}
		const parent = parents[parents.length - 1];
		if (parent) parent.hasChildren = true;
		const entry = {
			item,
			parentId: parent?.item.id,
			depth: parents.length,
			hasChildren: false,
		};
		entries.push(entry);
		parents.push(entry);
	}
	return entries;
});

const catalogEntryMap = computed(
	() => new Map(catalogEntries.value.map((entry) => [entry.item.id, entry])),
);

const visibleCatalog = computed(() => {
	const visible: CatalogEntry[] = [];
	let collapsedLevel: number | undefined;
	for (const entry of catalogEntries.value) {
		if (collapsedLevel !== undefined && entry.item.level > collapsedLevel) continue;
		collapsedLevel = undefined;
		visible.push(entry);
		if (collapsedCatalogIds.value.has(entry.item.id)) collapsedLevel = entry.item.level;
	}
	return visible;
});

const displayedActiveCatalogId = computed(() => {
	let id = lockedCatalogId.value || props.activeCatalogId;
	let entry = id ? catalogEntryMap.value.get(id) : undefined;
	// 当前章节藏在折叠分支中时，高亮可见祖先，保留用户的折叠选择。
	while (entry?.parentId) {
		entry = catalogEntryMap.value.get(entry.parentId);
		if (entry && collapsedCatalogIds.value.has(entry.item.id)) id = entry.item.id;
	}
	return id;
});

function toggleCatalogBranch(id: string) {
	if (collapsedCatalogIds.value.has(id)) collapsedCatalogIds.value.delete(id);
	else collapsedCatalogIds.value.add(id);
}

watch(
	() => props.catalogList,
	() => {
		collapsedCatalogIds.value.clear();
		lockedCatalogId.value = '';
	},
);

function selectCatalogItem(id: string) {
	// 点击目录时，先让目录侧栏自己立刻定位到目标项。
	// 后续文章正文会平滑滚动，但侧栏不再跟着中间经过的标题慢慢滑动。
	lockedCatalogId.value = id;
	scrollActiveCatalogItemIntoMiddle(id, 'auto');
	emit('select', id);
}

// 当前高亮目录项变化时，让侧栏内部也自动滚动。
// 目标不是把目录项滚到最顶端，而是尽量放到侧栏中间，
// 这样文章滚到很后面时，用户不用手动滚目录才能看到当前项。
function scrollActiveCatalogItemIntoMiddle(
	activeCatalogId: string,
	behavior: 'auto' | 'smooth' = 'smooth',
) {
	const sidebarElement = sidebarRef.value;

	if (!sidebarElement) return;

	const catalogItemElement = Array.from(
		sidebarElement.querySelectorAll<HTMLElement>('.article-catalog-sidebar__item'),
	).find((element) => element.dataset.catalogId === activeCatalogId);

	if (!catalogItemElement) return;

	const nextScrollTop =
		catalogItemElement.offsetTop -
		sidebarElement.clientHeight / 2 +
		catalogItemElement.offsetHeight / 2;

	sidebarElement.scrollTo({
		top: Math.max(0, nextScrollTop),
		behavior,
	});
}

watch(
	() => [props.activeCatalogId, expanded.value, displayedActiveCatalogId.value] as const,
	async ([activeCatalogId, isExpanded]) => {
		if (!activeCatalogId || !isExpanded) return;

		// 点击目录后的文章平滑滚动过程中，activeCatalogId 会经过多个中间标题。
		// 此时先锁定用户点击的目标项，避免侧栏跟着中间标题慢慢滚动。
		if (lockedCatalogId.value && activeCatalogId !== lockedCatalogId.value) {
			return;
		}

		if (activeCatalogId === lockedCatalogId.value) {
			lockedCatalogId.value = '';
		}

		await nextTick();
		if (expanded.value && displayedActiveCatalogId.value) {
			scrollActiveCatalogItemIntoMiddle(displayedActiveCatalogId.value);
		}
	},
);

// 监听 esc 键，关闭目录侧栏
useEventListener(document, 'keydown', (event: KeyboardEvent) => {
	if (event.key !== 'Escape' || !expanded.value) {
		return;
	}

	// 关闭侧边栏
	expanded.value = false;
});
</script>

<style lang="scss" scoped>
// 侧栏
.article-catalog-sidebar {
	position: fixed;
	top: var(--article-catalog-top, var(--app-header-height));
	left: calc(-1 * var(--app-article-catalog-sidebar-width));
	width: var(--app-article-catalog-sidebar-width);
	height: calc(100dvh - var(--article-catalog-top, var(--app-header-height)));
	overflow: auto;

	// 目录触顶或触底后，不将继续滚动传给正文或预览弹窗。
	overscroll-behavior-y: contain;
	padding: 1rem;
	background-color: var(--app-surface);
	box-shadow: 2px 2px 2px rgb(0 0 0 / 10%);
	transition:
		transform 0.2s ease,
		background-color 0.1s ease;
	z-index: 999;
}

.article-catalog-sidebar-expanded {
	transform: translateX(var(--app-article-catalog-sidebar-width));
}

// 侧栏拉开/关上的按钮
.article-catalog-sidebar-button-expanded {
	transform: translateX(calc(var(--app-article-catalog-sidebar-width) - 16px));
}

// 目录侧栏中的顶部标题
.article-catalog-sidebar__title {
	margin-bottom: 0.75rem;
	font-size: large;
	font-weight: bold;
	text-align: center;
}

// 目录项
.article-catalog-sidebar__row {
	display: flex;
	align-items: flex-start;
	border-left: 3px solid transparent;
	color: var(--app-text-muted);
}

.article-catalog-sidebar__row.is-active {
	border-left-color: var(--app-main);
	color: var(--el-color-primary);
}

.article-catalog-sidebar__arrow,
.article-catalog-sidebar__arrow-placeholder {
	flex: 0 0 1.25rem;
}

.article-catalog-sidebar__arrow {
	display: flex;
	align-items: center;
	justify-content: center;
	min-height: 1.95rem;
	padding: 0.3rem 0;
	border: 0;
	background: transparent;
	color: inherit;
	cursor: pointer;
}

.article-catalog-sidebar__item {
	flex: 1;
	min-width: 0;
	padding-block: 0.3rem;
	border: 0;
	background: transparent;
	font-size: 0.9rem;
	line-height: 1.5;
	color: var(--app-text-muted);
	text-align: left;
	cursor: pointer;
	overflow-wrap: anywhere;
}

.article-catalog-sidebar__item:hover,
.article-catalog-sidebar__item.is-active {
	color: var(--el-color-primary);
	font-weight: bold;
}

.article-catalog-sidebar__arrow:focus-visible,
.article-catalog-sidebar__item:focus-visible {
	outline: 2px solid var(--app-main);
	outline-offset: -2px;
}
</style>
