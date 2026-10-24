/**
 * 返回顶部处理器
 * 管理返回顶部按钮和滚动监听
 */

import {
	BANNER_HEIGHT,
	BANNER_HEIGHT_HOME,
	SCROLL_CONFIG,
	SWUP_SELECTORS,
} from "../core/swup-config";
import { ScrollHandler } from "./scroll-handler";

/**
 * 返回顶部处理器类
 * 负责返回顶部按钮的显示/隐藏和滚动位置监听
 */
export class BackToTopHandler {
	private backToTopBtn: HTMLElement | null = null;
	private toc: HTMLElement | null = null;
	private navbar: HTMLElement | null = null;
	private bannerEnabled: boolean;
	private scrollHandler: () => void;
	private resizeHandler: () => void;
	private rafId: number | null = null;
	private isInitialized = false;
	private backToTopVisible = false;
	// 内容容器的文档坐标缓存：滚动期间只做数值比较，不再逐帧读取几何尺寸
	private cachedContentTop: number | null = null;
	private thresholdRefreshId: number | null = null;
	private layoutChangeHandler: () => void;

	constructor(bannerEnabled: boolean) {
		this.bannerEnabled = bannerEnabled;
		this.scrollHandler = ScrollHandler.throttle(
			this.handleScroll.bind(this),
			SCROLL_CONFIG.throttleInterval,
		);
		this.resizeHandler = this.handleResize.bind(this);
		this.layoutChangeHandler = this.invalidateThreshold.bind(this);
	}

	/**
	 * 初始化返回顶部处理器
	 */
	init(): void {
		this.cacheElements();
		// 切页后内容容器已更换，旧缓存坐标随即失效
		this.cachedContentTop = null;

		if (this.isInitialized) {
			this.handleResize();
			this.handleScroll();
			return;
		}

		this.bindEvents();
		this.isInitialized = true;
		this.handleResize();
		this.handleScroll();
	}

	/**
	 * 缓存 DOM 元素
	 */
	private cacheElements(): void {
		this.backToTopBtn = document.getElementById(
			SWUP_SELECTORS.backToTopBtn.slice(1),
		);
		this.toc = document.getElementById(SWUP_SELECTORS.tocWrapper.slice(1));
		this.navbar = document.getElementById(
			SWUP_SELECTORS.navbarWrapper.slice(1),
		);
		this.backToTopVisible = Boolean(
			this.backToTopBtn && !this.backToTopBtn.classList.contains("hide"),
		);
	}

	/**
	 * 绑定事件监听
	 */
	private bindEvents(): void {
		// 使用 passive 事件监听器提升滚动性能
		window.addEventListener("scroll", this.scrollHandler, {
			passive: true,
		});
		window.addEventListener("resize", this.resizeHandler, {
			passive: true,
		});
		// 切页与壁纸模式切换会改变内容容器的文档坐标，仅在此类低频时机刷新缓存
		document.addEventListener("swup:page:view", this.layoutChangeHandler);
		window.addEventListener(
			"wallpaper-mode-change",
			this.layoutChangeHandler,
		);
	}

	/**
	 * 处理滚动事件
	 *
	 * 一帧内先完成所有读取、再统一写入：几何坐标只在缓存失效时读取一次，
	 * 常规滚动只做数值比较，避免“上一帧写 DOM → 下一帧读 rect”的强制同步布局。
	 */
	private handleScroll(): void {
		if (this.rafId !== null) {
			return;
		}

		this.rafId = requestAnimationFrame(() => {
			this.rafId = null;

			// 读取阶段
			if (this.cachedContentTop === null) {
				this.cacheContentThreshold();
			}
			const scrollTop = window.scrollY;
			const bannerHeight = window.innerHeight * (BANNER_HEIGHT / 100);
			const showBackToTopThreshold = this.calculateShowThreshold();

			// 写入阶段
			this.updateBackToTopButton(scrollTop, showBackToTopThreshold);
			this.updateTOCVisibility(scrollTop, bannerHeight);
			this.updateNavbarVisibility(scrollTop);
			this.updatePageOverlayScroll(scrollTop);
		});
	}

	/**
	 * 缓存内容容器的文档坐标（仅在缓存失效时调用）
	 */
	private cacheContentThreshold(): void {
		const contentWrapper = document.getElementById(
			SWUP_SELECTORS.contentWrapper.slice(1),
		);
		if (!contentWrapper) {
			this.cachedContentTop = null;
			return;
		}
		this.cachedContentTop =
			contentWrapper.getBoundingClientRect().top + window.scrollY;
	}

	/**
	 * 布局变化后失效缓存，并在下一帧（DOM 写入完成后）重建
	 */
	private invalidateThreshold(): void {
		this.cachedContentTop = null;
		if (this.thresholdRefreshId !== null) {
			cancelAnimationFrame(this.thresholdRefreshId);
		}
		this.thresholdRefreshId = requestAnimationFrame(() => {
			this.thresholdRefreshId = null;
			this.cacheContentThreshold();
			this.handleScroll();
		});
	}

	/**
	 * 计算返回顶部按钮显示阈值（纯数值运算，不读取布局）
	 */
	private calculateShowThreshold(): number {
		if (this.cachedContentTop === null) {
			return (
				window.innerHeight * (BANNER_HEIGHT / 100) +
				SCROLL_CONFIG.backToTopOffset
			);
		}
		return this.cachedContentTop + window.innerHeight / 4;
	}

	/**
	 * 更新返回顶部按钮可见性
	 */
	private updateBackToTopButton(scrollTop: number, threshold: number): void {
		if (!this.backToTopBtn) {
			return;
		}

		const shouldBeVisible = scrollTop > threshold;
		if (shouldBeVisible === this.backToTopVisible) {
			return;
		}

		this.backToTopVisible = shouldBeVisible;
		this.backToTopBtn.classList.toggle("hide", !shouldBeVisible);
	}

	/**
	 * 更新 TOC 可见性
	 */
	private updateTOCVisibility(scrollTop: number, bannerHeight: number): void {
		if (!this.bannerEnabled || !this.toc) {
			return;
		}

		const isBannerMode = document.body.classList.contains("enable-banner");

		if (isBannerMode) {
			if (scrollTop > bannerHeight) {
				this.toc.classList.remove("toc-hide");
			} else {
				this.toc.classList.add("toc-hide");
			}
		} else {
			// Fullscreen 或 None 模式下始终显示 TOC
			this.toc.classList.remove("toc-hide");
		}
	}

	/**
	 * 更新 Navbar 可见性
	 */
	private updateNavbarVisibility(scrollTop: number): void {
		if (!this.bannerEnabled || !this.navbar) {
			return;
		}

		if (document.body.classList.contains("fullscreen-banner")) {
			this.navbar.classList.remove("navbar-hidden");
			return;
		}

		const currentBannerHeight = BANNER_HEIGHT_HOME;

		const threshold =
			window.innerHeight * (currentBannerHeight / 100) -
			SCROLL_CONFIG.navbarHideOffset;

		if (scrollTop >= threshold) {
			this.navbar.classList.add("navbar-hidden");
		} else {
			this.navbar.classList.remove("navbar-hidden");
		}
	}

	private updatePageOverlayScroll(scrollTop: number): void {
		const overlay = document.getElementById("banner-page-overlay");
		if (!overlay || !overlay.style.opacity) {
			return;
		}

		const isFullscreen = document.body.classList.contains(
			"fullscreen-banner",
		);
		const bannerHeight = isFullscreen
			? window.innerHeight
			: window.innerHeight * (BANNER_HEIGHT_HOME / 100);
		const progress = Math.min(scrollTop / bannerHeight, 1);

		overlay.style.opacity = String(1 - progress);
		overlay.style.transform = `translateY(${-progress * 30}px) scale(${1 - progress * 0.05})`;
	}

	/**
	 * 处理窗口大小变化
	 */
	private handleResize(): void {
		// 计算 --banner-height-extend
		// 需要是 4 的倍数以避免模糊文本
		let offset = Math.floor(
			window.innerHeight * (30 / 100), // BANNER_HEIGHT_EXTEND
		);
		offset = offset - (offset % 4);
		document.documentElement.style.setProperty(
			"--banner-height-extend",
			`${offset}px`,
		);
		// 视口尺寸变化会改变内容容器的文档坐标，失效缓存并在下一帧重建
		this.invalidateThreshold();
	}

	/**
	 * 销毁处理器
	 */
	destroy(): void {
		if (this.isInitialized) {
			window.removeEventListener("scroll", this.scrollHandler);
			window.removeEventListener("resize", this.resizeHandler);
			document.removeEventListener(
				"swup:page:view",
				this.layoutChangeHandler,
			);
			window.removeEventListener(
				"wallpaper-mode-change",
				this.layoutChangeHandler,
			);
		}

		if (this.rafId !== null) {
			cancelAnimationFrame(this.rafId);
			this.rafId = null;
		}
		if (this.thresholdRefreshId !== null) {
			cancelAnimationFrame(this.thresholdRefreshId);
			this.thresholdRefreshId = null;
		}

		this.backToTopBtn = null;
		this.toc = null;
		this.navbar = null;
		this.cachedContentTop = null;
		this.isInitialized = false;
		this.backToTopVisible = false;
	}

	/**
	 * 更新 Banner 启用状态
	 */
	setBannerEnabled(enabled: boolean): void {
		this.bannerEnabled = enabled;
	}
}

// 创建全局实例
let globalBackToTopHandler: BackToTopHandler | null = null;

/**
 * 获取全局返回顶部处理器实例
 */
export function getBackToTopHandler(bannerEnabled: boolean): BackToTopHandler {
	if (!globalBackToTopHandler) {
		globalBackToTopHandler = new BackToTopHandler(bannerEnabled);
	}
	return globalBackToTopHandler;
}

/**
 * 初始化返回顶部处理器（便捷函数）
 */
export function initBackToTopHandler(bannerEnabled: boolean): void {
	const handler = getBackToTopHandler(bannerEnabled);
	handler.init();
}
