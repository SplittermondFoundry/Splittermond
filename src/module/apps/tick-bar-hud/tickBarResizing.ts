import type { SplittermondApplication } from "../../data/SplittermondApplication";
import { foundryApi } from "../../api/foundryApi";

/**
 * Selectors for important Foundry UI elements that we require in this module
 * Only exported for testing purposes
 */
export const foundryUISelectors = {
    sidebar: "#sidebar",
    sidebarContent: "#sidebar-content",
    controlPanel: "#ui-left-column-1",
} as const;

export function initMaxWidthTransitionForTickBarHud(tickBarHud: SplittermondApplication) {
    let pendingFrame: number | undefined;
    function schedulePosition() {
        pendingFrame ??= requestAnimationFrame(() => {
            pendingFrame = undefined;
            positionTickBarHudBetweenElements(tickBarHud);
        });
    }

    schedulePosition();
    // Foundry may still be restoring the sidebar during startup.
    const startupTimers = [300, 800].map((delay) => window.setTimeout(schedulePosition, delay));
    const rendered = "splittermond.tickBarHudRendered";
    const hookId = foundryApi.hooks.on(rendered, positionTickBarHudBetweenElements);
    window.addEventListener("resize", schedulePosition);
    const stopObserving = observeSidebar(tickBarHud.element.ownerDocument, schedulePosition);

    tickBarHud.addEventListener(
        "close",
        () => {
            stopObserving?.();
            window.removeEventListener("resize", schedulePosition);
            foundryApi.hooks.off(rendered, hookId);
            startupTimers.forEach((timer) => window.clearTimeout(timer));
            if (pendingFrame !== undefined) cancelAnimationFrame(pendingFrame);
        },
        { once: true }
    );
}

/**
 * Positions the tick bar hud to fill the space between ui-left-column-1 and sidebar
 * Transition properties are given in the Less file
 */
function positionTickBarHudBetweenElements(tickBarHud: SplittermondApplication) {
    const paddingForTickBar = 30;
    const doc = tickBarHud.element.ownerDocument;
    const leftColumn = doc.querySelector(foundryUISelectors.controlPanel);
    const sidebar = doc.querySelector(foundryUISelectors.sidebar);
    const tickBarElement = tickBarHud.element.querySelector<HTMLElement>(".tick-bar-hud");

    if (!leftColumn || !sidebar || !tickBarElement) {
        console.warn("Splittermond | Could not find necessary Foundry UI elements to position Tick Bar HUD");
        return;
    }

    const leftEdge = leftColumn.getBoundingClientRect().right;
    const rightEdge = sidebar.getBoundingClientRect().left;
    tickBarElement.style.maxWidth = `${rightEdge - leftEdge - paddingForTickBar}px`;
}

function observeSidebar(doc: Document, schedulePosition: () => void) {
    const sidebar = doc.querySelector(foundryUISelectors.sidebar);
    if (!sidebar) return;

    // Foundry changes the outer sidebar's width while its content keeps the same width.
    let width = sidebar.getBoundingClientRect().width;
    const resizeObserver = new window.ResizeObserver(() => {
        const nextWidth = sidebar.getBoundingClientRect().width;
        if (nextWidth === width) return;
        width = nextWidth;
        schedulePosition();
    });
    resizeObserver.observe(sidebar, { box: "border-box" });

    const mutationObserver = new MutationObserver(schedulePosition);
    mutationObserver.observe(sidebar, { attributes: true, attributeFilter: ["class", "style"] });

    return () => {
        resizeObserver.disconnect();
        mutationObserver.disconnect();
    };
}
